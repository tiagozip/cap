import { randomBytes } from "node:crypto";
import { db } from "#db";
import { carryLogs, keyLog, projectLog } from "../audit.js";
import { invalidateKeyCache } from "../cap.js";
import { moveAccess } from "../people/store.js";
import { getFeeds, saveFeeds } from "../policy/feeds.js";
import { readViews, swapViewLists } from "../policy/list-migration.js";
import {
  copyIdOf,
  copyList,
  customLists,
  deleteList,
  deleteLists,
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  keyFraudListId,
  moveLists,
  swapListIds,
  usesListId,
} from "../policy/lists.js";
import { copyRevisions, deleteRevisions } from "../policy/revisions.js";
import {
  editRules,
  ensureBlocklistRule,
  invalidateRules,
  isAccountRule,
  rawRules,
  rulesIn,
} from "../policy/rules.js";
import { forgetHooks, handHooksTo, splitHooks } from "../policy/webhooks.js";
import { eraseSiteAccounts } from "./privacy.js";
import { deleteReviewAgent } from "./review-agent.js";
import {
  bustScope,
  keysOf,
  ownStore,
  projectAccount,
  scopeOf,
  storeOf,
} from "./scope.js";

const keyLists = (sk) => [
  keyBlocklistId(sk),
  keyChallengeListId(sk),
  keyAllowListId(sk),
  keyFraudListId(sk),
];

const refuse = (status, error) => ({ status, error });

const keyExists = async (sk) =>
  typeof sk === "string" && !!(await db.exists(`key:${sk}`));

const settled = (keys) => {
  bustScope();
  invalidateRules();
  forgetHooks();
  for (const k of keys) invalidateKeyCache(k);
};

async function readConfig(sk) {
  try {
    return JSON.parse((await db.hget(`key:${sk}`, "config")) || "{}");
  } catch {
    return {};
  }
}

async function dropAccountConfig(sk) {
  const config = await readConfig(sk);
  if (!("account" in config)) return;
  delete config.account;
  await db.hmset(`key:${sk}`, ["config", JSON.stringify(config)]);
}

async function stripRules(sk, lists, account) {
  const onList = (r) => r.conditions?.some((c) => lists.includes(c.value));
  await editRules(sk, (rules) =>
    rules
      .filter((r) => !(account && isAccountRule(r)) && !onList(r))
      .map((r) =>
        r.unless?.some(onList)
          ? { ...r, unless: r.unless.filter((group) => !onList(group)) }
          : r,
      ),
  );
}

async function takeLists(sk, from, to) {
  const stored = [await rawRules(sk), await readViews(sk)];
  const copies = new Map();
  for (const { id } of await customLists(from)) {
    if (!usesListId(stored, id)) continue;
    const wanted = copyIdOf(id, to);
    const taken = await db.exists(`list:${wanted}`);
    copies.set(id, await copyList(id, to, taken ? undefined : wanted));
  }
  if (!copies.size) return;
  await editRules(sk, (rules) => swapListIds(rules, copies));
  await swapViewLists(sk, copies);
}

async function holdsAccounts(sk) {
  const marked = await db.send("EXISTS", [
    `review:${sk}`,
    `reviewlog:${sk}`,
    `csig:${sk}`,
    `sigw:${sk}`,
    `conn:${sk}`,
    `panels:${sk}`,
    `ragent:${sk}`,
  ]);
  if (Number(marked) > 0 || (await getFeeds(sk)).length) return true;
  for (const id of keyLists(sk))
    if (Number(await db.send("HLEN", [`list:${id}:items`])) > 0) return true;
  let cursor = "0";
  do {
    const [next, found] = await db.send("SCAN", [
      cursor,
      "MATCH",
      `ac*:${sk}:*`,
      "COUNT",
      "1000",
    ]);
    if (found.length) return true;
    cursor = String(next);
  } while (cursor !== "0");
  return false;
}

export async function discard(sk) {
  const feeds = await getFeeds(sk);
  await Promise.all([
    eraseSiteAccounts(sk),
    ...keyLists(sk).map((id) => deleteList(id)),
    deleteLists(sk),
    db.del(`metrics:${sk}`),
    db.del(`csig:${sk}`),
    db.del(`sigw:${sk}`),
    db.del(`conn:${sk}`),
    db.del(`connst:${sk}`),
    db.del(`panels:${sk}`),
    deleteReviewAgent(sk),
    ...feeds.flatMap((f) =>
      ["owned", "status", "lock"].map((k) => db.del(`feed:${sk}:${f.id}:${k}`)),
    ),
    saveFeeds(sk, []),
    dropAccountRules(sk),
  ]);
}

async function dropAccountRules(pid) {
  const store = await storeOf(pid);
  if (store === pid) await dropAccountConfig(pid);
  else await db.hdel(`project:${pid}`, "account");
  await stripRules(store, keyLists(pid), true);
}

async function giveStore(pid) {
  if ((await storeOf(pid)) !== pid) return;
  const store = ownStore(pid);
  await ensureProject(pid);
  const [account, rules] = [
    await projectAccount(pid),
    rulesIn(await rawRules(pid), "project"),
  ];
  await Promise.all([
    db.set(`rules:${store}`, JSON.stringify(rules)),
    copyRevisions(pid, store),
    splitHooks(pid, store),
  ]);
  await db.hmset(`project:${pid}`, [
    "account",
    JSON.stringify(account ?? {}),
    "store",
    store,
  ]);
  bustScope();
}

async function dissolve(pid) {
  await moveAccess(pid, null);
  const store = await storeOf(pid);
  await Promise.all([
    db.del(`project:${pid}`),
    db.del(`project:${pid}:keys`),
    db.send("SREM", ["projects", pid]),
    ...(store === pid
      ? []
      : [
          db.del(`rules:${store}`),
          db.del(`webhooks:${store}`),
          deleteRevisions(store),
        ]),
  ]);
  bustScope();
}

export async function countAccounts(pid) {
  let count = 0;
  let cursor = "0";
  do {
    const [next, found] = await db.send("SCAN", [
      cursor,
      "MATCH",
      `acct:${pid}:*`,
      "COUNT",
      "1000",
    ]);
    count += found.length;
    cursor = String(next);
  } while (cursor !== "0");
  return count;
}

const keyName = async (sk) => (await db.hget(`key:${sk}`, "name")) || sk;

export const isEmptyProject = async (pid) =>
  typeof pid === "string" &&
  pid.startsWith("p_") &&
  Number(await db.send("SISMEMBER", ["projects:empty", pid])) === 1;

export async function createEmptyProject(name) {
  const id = `p_${randomBytes(6).toString("hex")}`;
  await db.hmset(`project:${id}`, [
    "name",
    name,
    "created",
    String(Date.now()),
  ]);
  await db.sadd("projects:empty", id);
  return { project: { id, name, keys: [] } };
}

async function emptyProjects() {
  const ids = await db.smembers("projects:empty");
  return Promise.all(
    ids.map(async (id) => {
      const [name, created] = await db.hmget(`project:${id}`, [
        "name",
        "created",
      ]);
      return {
        id,
        name: name || "Project",
        keys: [],
        created: Number(created) || 0,
      };
    }),
  );
}

export async function dropEmptyProject(pid) {
  await moveAccess(pid, null);
  await Promise.all([
    deleteLists(pid),
    db.del(`project:${pid}`),
    db.del(projectLog(pid)),
    db.send("SREM", ["projects:empty", pid]),
  ]);
}

export const filledInto = (pid) =>
  pid?.startsWith("p_") ? db.hget(`project:${pid}`, "to") : null;

export async function fillEmptyProject(pid, siteKey) {
  const won = Number(
    await db.send("HSETNX", [`project:${pid}`, "to", siteKey]),
  );
  if (!won) {
    const to = await db.hget(`project:${pid}`, "to");
    await moveKey(to, siteKey, { fresh: true });
    return to;
  }
  const name = (await db.hget(`project:${pid}`, "name")) || undefined;
  await ensureProject(siteKey, name);
  await moveLists(pid, siteKey);
  await carryLogs([projectLog(pid)], siteKey);
  await moveAccess(pid, siteKey);
  await Promise.all([
    db.send("SREM", ["projects:empty", pid]),
    db.del(projectLog(pid)),
    db.send("EXPIRE", [`project:${pid}`, "600"]),
  ]);
  settled([siteKey]);
  return siteKey;
}

export async function describeProject(pid, allowed) {
  if (await isEmptyProject(pid))
    return {
      id: pid,
      name: (await db.hget(`project:${pid}`, "name")) || "Project",
      keys: [],
    };
  const keys = await keysOf(pid);
  const ordered = [
    ...keys.filter((k) => k === pid),
    ...keys.filter((k) => k !== pid),
  ].filter((k) => !allowed || allowed.includes(k));
  const names = await Promise.all(ordered.map(keyName));
  return {
    id: pid,
    name: (await db.hget(`project:${pid}`, "name")) || names[0],
    keys: ordered.map((siteKey, i) => ({ siteKey, name: names[i] })),
  };
}

export async function listProjects(allowed, projectAccess) {
  const siteKeys = await db.smembers("keys");
  const rows = await Promise.all(
    siteKeys.map(async (siteKey) => {
      const [name, project, created] = await db.hmget(`key:${siteKey}`, [
        "name",
        "project",
        "created",
      ]);
      return {
        siteKey,
        name: name || siteKey,
        pid: project || siteKey,
        created: Number(created) || 0,
      };
    }),
  );
  const groups = new Map();
  for (const r of rows) {
    if (allowed && !allowed.includes(r.siteKey)) continue;
    if (!groups.has(r.pid)) groups.set(r.pid, []);
    groups.get(r.pid).push(r);
  }
  const named = await Promise.all(
    [...groups.keys()].map((pid) => db.hget(`project:${pid}`, "name")),
  );
  const empty = allowed && !projectAccess ? [] : await emptyProjects();
  const shown = projectAccess
    ? await Promise.all(
        empty.map(async (p) =>
          Object.values(await projectAccess(p.id)).some(Boolean),
        ),
      )
    : null;
  return [...groups.entries()]
    .map(([pid, keys], i) => {
      keys.sort(
        (a, b) =>
          (b.siteKey === pid) - (a.siteKey === pid) || a.created - b.created,
      );
      return {
        id: pid,
        name:
          named[i] || keys.find((k) => k.siteKey === pid)?.name || keys[0].name,
        keys: keys.map(({ siteKey, name }) => ({ siteKey, name })),
        created: Math.max(...keys.map((k) => k.created)),
      };
    })
    .concat(empty.filter((_, i) => !shown || shown[i]))
    .sort((a, b) => b.created - a.created)
    .map(({ created, ...p }) => p);
}

async function ensureProject(pid, name) {
  const now = String(Date.now());
  await db.send("HSETNX", [`project:${pid}`, "created", now]);
  if (name) await db.hmset(`project:${pid}`, ["name", name]);
  else await db.send("HSETNX", [`project:${pid}`, "name", await keyName(pid)]);
  await db.sadd("projects", pid);
  if ((await storeOf(pid)) !== pid) return;
  await Promise.all([
    db.sadd(`project:${pid}:keys`, pid),
    db.hmset(`key:${pid}`, ["project", pid]),
  ]);
}

export async function createProject(siteKey, name) {
  if (!(await keyExists(siteKey))) return refuse(404, "Key not found");
  if ((await scopeOf(siteKey)) !== siteKey)
    return refuse(409, "This key is already in another project");
  await ensureProject(siteKey, name);
  settled([siteKey]);
  return { project: await describeProject(siteKey) };
}

export async function projectExists(pid) {
  if (typeof pid !== "string") return false;
  if ((await storeOf(pid)) !== pid) return true;
  return (await keyExists(pid)) && (await scopeOf(pid)) === pid;
}

export async function renameProject(pid, name) {
  if (await isEmptyProject(pid)) {
    await db.hmset(`project:${pid}`, ["name", name]);
    return;
  }
  await ensureProject(pid, name);
  settled([pid]);
}

export async function setProjectAccount(pid, account) {
  if (!account) return;
  const current = (await projectAccount(pid)) ?? {};
  const next = {
    ...current,
    ...account,
    ...((current.email || account.email) && {
      email: { ...current.email, ...account.email },
    }),
  };
  if ((await storeOf(pid)) === pid)
    await db.hmset(`key:${pid}`, [
      "config",
      JSON.stringify({ ...(await readConfig(pid)), account: next }),
    ]);
  else await db.hmset(`project:${pid}`, ["account", JSON.stringify(next)]);
  settled(await keysOf(pid));
}

export async function moveKey(
  pid,
  siteKey,
  { discard: confirmed, fresh } = {},
) {
  if (!(await projectExists(pid))) return refuse(404, "Project not found");
  if (!(await keyExists(siteKey))) return refuse(404, "Key not found");
  const current = await scopeOf(siteKey);
  if (current === pid)
    return siteKey === pid
      ? refuse(400, "This key is already in the project")
      : { project: await describeProject(pid) };
  if ((await keysOf(current)).length > 1) {
    await leave(siteKey, current);
    await takeLists(siteKey, current, pid);
  } else {
    const holds = !fresh && (await holdsAccounts(current));
    if (holds && !confirmed)
      return refuse(
        409,
        "This is the project's only key and the project has account data. Send discard: true to delete that data and move the key",
      );
    await moveLists(current, pid);
    if (holds) await discard(current);
    else if (!fresh) await dropAccountRules(current);
    const store = await storeOf(current);
    if (store !== current) {
      await handHooksTo(siteKey, store);
      await stripRules(siteKey, keyLists(current), true);
    }
    await dissolve(current);
  }
  await ensureProject(pid);
  await Promise.all([
    db.hmset(`key:${siteKey}`, ["project", pid]),
    db.sadd(`project:${pid}:keys`, siteKey),
  ]);
  settled([siteKey, pid]);
  if (await db.exists(`list:${keyBlocklistId(pid)}`))
    await ensureBlocklistRule(siteKey, keyBlocklistId(pid));
  return { project: await describeProject(pid) };
}

async function leave(siteKey, pid) {
  if (siteKey === pid) await giveStore(pid);
  await Promise.all([
    db.send("SREM", [`project:${pid}:keys`, siteKey]),
    dropAccountConfig(siteKey),
  ]);
  await stripRules(siteKey, keyLists(pid), true);
}

export async function removeKey(pid, siteKey) {
  if (!(await keyExists(siteKey))) return refuse(404, "Key not found");
  if ((await scopeOf(siteKey)) !== pid)
    return refuse(404, "This key isn't in this project");
  if ((await keysOf(pid)).length < 2)
    return refuse(409, "This is the project's only key");
  await leave(siteKey, pid);
  const taken = (await storeOf(siteKey)) !== siteKey;
  const to = taken ? `p_${randomBytes(6).toString("hex")}` : siteKey;
  await takeLists(siteKey, pid, to);
  if (taken) {
    await db.hmset(`project:${to}`, [
      "name",
      await keyName(siteKey),
      "created",
      String(Date.now()),
      "store",
      ownStore(to),
    ]);
    await Promise.all([
      db.sadd("projects", to),
      db.sadd(`project:${to}:keys`, siteKey),
      db.hmset(`key:${siteKey}`, ["project", to]),
    ]);
  } else await db.hdel(`key:${siteKey}`, "project");
  settled([siteKey, pid]);
  return { project: await describeProject(pid) };
}

export async function leaveOnDelete(siteKey, { keepProject = false } = {}) {
  const pid = await scopeOf(siteKey);
  if ((await keysOf(pid)).length > 1) {
    await leave(siteKey, pid);
    settled([siteKey, pid]);
    return null;
  }
  const name = keepProject ? await db.hget(`project:${pid}`, "name") : null;
  const { project } = name ? await createEmptyProject(name) : {};
  if (project) {
    await moveAccess(pid, project.id);
    await moveLists(pid, project.id);
    await carryLogs([projectLog(pid), keyLog(siteKey)], project.id);
  }
  await discard(pid);
  await Promise.all([dissolve(pid), db.del(projectLog(pid))]);
  settled([siteKey]);
  return project ? { emptyProject: project.id } : null;
}
