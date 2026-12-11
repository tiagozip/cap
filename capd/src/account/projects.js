import { randomBytes } from "node:crypto";
import { db } from "#db";
import { invalidateKeyCache } from "../cap.js";
import { getFeeds, saveFeeds } from "../policy/feeds.js";
import {
  deleteList,
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  keyFraudListId,
} from "../policy/lists.js";
import {
  ensureBlocklistRule,
  invalidateRules,
  isAccountRule,
  rawRules,
  saveRules,
} from "../policy/rules.js";
import { eraseSiteAccounts } from "./privacy.js";
import { bustScope, keysOf, scopeOf } from "./scope.js";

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
  const rules = await rawRules(sk);
  const kept = rules.filter(
    (r) =>
      !(account && isAccountRule(r)) &&
      !r.conditions?.some((c) => lists.includes(c.value)),
  );
  if (kept.length !== rules.length) await saveRules(sk, kept);
}

async function holdsAccounts(sk) {
  const marked = await db.send("EXISTS", [
    `review:${sk}`,
    `reviewlog:${sk}`,
    `csig:${sk}`,
    `sigw:${sk}`,
    `conn:${sk}`,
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
    db.del(`metrics:${sk}`),
    db.del(`csig:${sk}`),
    db.del(`sigw:${sk}`),
    db.del(`conn:${sk}`),
    db.del(`connst:${sk}`),
    ...feeds.flatMap((f) =>
      ["owned", "status", "lock"].map((k) => db.del(`feed:${sk}:${f.id}:${k}`)),
    ),
    saveFeeds(sk, []),
    dropAccountConfig(sk),
  ]);
  await stripRules(sk, keyLists(sk), true);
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
  await Promise.all([
    db.del(`project:${pid}`),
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
  await Promise.all([
    db.send("SREM", ["projects:empty", pid]),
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
  const ordered = [pid, ...keys.filter((k) => k !== pid)].filter(
    (k) => !allowed || allowed.includes(k),
  );
  const names = await Promise.all(ordered.map(keyName));
  return {
    id: pid,
    name: (await db.hget(`project:${pid}`, "name")) || names[0],
    keys: ordered.map((siteKey, i) => ({ siteKey, name: names[i] })),
  };
}

export async function listProjects(allowed) {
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
  const empty = allowed ? [] : await emptyProjects();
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
    .concat(empty)
    .sort((a, b) => b.created - a.created)
    .map(({ created, ...p }) => p);
}

async function ensureProject(pid, name) {
  const now = String(Date.now());
  await db.send("HSETNX", [`project:${pid}`, "created", now]);
  if (name) await db.hmset(`project:${pid}`, ["name", name]);
  else await db.send("HSETNX", [`project:${pid}`, "name", await keyName(pid)]);
  await Promise.all([
    db.sadd(`project:${pid}:keys`, pid),
    db.sadd("projects", pid),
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
  const config = await readConfig(pid);
  if (!account) return;
  const current = config.account ?? {};
  config.account = {
    ...current,
    ...account,
    ...((current.email || account.email) && {
      email: { ...current.email, ...account.email },
    }),
  };
  await db.hmset(`key:${pid}`, ["config", JSON.stringify(config)]);
  settled(await keysOf(pid));
}

export async function moveKey(
  pid,
  siteKey,
  { discard: confirmed, fresh } = {},
) {
  if (!(await projectExists(pid))) return refuse(404, "Project not found");
  if (!(await keyExists(siteKey))) return refuse(404, "Key not found");
  if (siteKey === pid) return refuse(400, "This key is already in the project");
  const current = await scopeOf(siteKey);
  if (current === pid) return { project: await describeProject(pid) };
  if (current === siteKey) {
    if ((await keysOf(siteKey)).length > 1)
      return refuse(
        409,
        "Other keys share this key's accounts, so move them out first",
      );
    const holds = !fresh && (await holdsAccounts(siteKey));
    if (holds && !confirmed)
      return refuse(
        409,
        "This key has its own account data. Send discard: true to delete it and move the key",
      );
    if (holds) await discard(siteKey);
    else if (!fresh) {
      await dropAccountConfig(siteKey);
      await stripRules(siteKey, keyLists(siteKey), true);
    }
    await Promise.all([
      db.del(`project:${siteKey}`),
      db.del(`project:${siteKey}:keys`),
      db.send("SREM", ["projects", siteKey]),
    ]);
  } else {
    await db.send("SREM", [`project:${current}:keys`, siteKey]);
    await stripRules(siteKey, keyLists(current), true);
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

export async function removeKey(pid, siteKey) {
  if (!(await keyExists(siteKey))) return refuse(404, "Key not found");
  if ((await scopeOf(siteKey)) !== pid)
    return refuse(404, "This key isn't in this project");
  if (siteKey === pid)
    return refuse(
      409,
      "The project keeps its accounts under this key, so move the other keys out instead",
    );
  await Promise.all([
    db.hdel(`key:${siteKey}`, "project"),
    db.send("SREM", [`project:${pid}:keys`, siteKey]),
    dropAccountConfig(siteKey),
  ]);
  await stripRules(siteKey, keyLists(pid), true);
  settled([siteKey, pid]);
  return { project: await describeProject(pid) };
}

export async function leaveOnDelete(siteKey, { keepProject = false } = {}) {
  const pid = await scopeOf(siteKey);
  if (pid === siteKey) {
    if ((await keysOf(siteKey)).length > 1)
      return refuse(
        409,
        "Other keys in this project keep their accounts under this key. Move them out first",
      );
    const name = keepProject
      ? await db.hget(`project:${siteKey}`, "name")
      : null;
    await discard(siteKey);
    await Promise.all([
      db.del(`project:${siteKey}`),
      db.del(`project:${siteKey}:keys`),
      db.send("SREM", ["projects", siteKey]),
    ]);
    if (name) {
      const { project } = await createEmptyProject(name);
      settled([siteKey]);
      return { emptyProject: project.id };
    }
  } else await db.send("SREM", [`project:${pid}:keys`, siteKey]);
  settled([siteKey, pid]);
  return null;
}
