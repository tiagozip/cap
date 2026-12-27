import { db } from "#db";
import { later } from "#platform";
import {
  listCustomSignals,
  saveCustomSignals,
} from "../account/custom-signals.js";
import { scopeOf, storeOf } from "../account/scope.js";
import {
  copyIdOf,
  copyList,
  DISPOSABLE_LIST_ID,
  isOperatorList,
  listLists,
  swapListIds,
  usesListId,
} from "./lists.js";
import { editRules, rawRules } from "./rules.js";

const RETRY_MS = 30_000;

export async function readViews(siteKey) {
  const raw = await db.hget(`key:${siteKey}`, "views");
  try {
    const views = JSON.parse(raw || "[]");
    return Array.isArray(views) ? views : [];
  } catch {
    return [];
  }
}

export async function swapViewLists(siteKey, ids) {
  const views = await readViews(siteKey);
  if ([...ids.keys()].some((id) => usesListId(views, id)))
    await db.hmset(`key:${siteKey}`, [
      "views",
      JSON.stringify(swapListIds(views, ids)),
    ]);
}

async function projectsByAge() {
  const siteKeys = await db.smembers("keys");
  const keys = await Promise.all(
    siteKeys.map(async (siteKey) => ({
      siteKey,
      project: await scopeOf(siteKey),
      created: Number(await db.hget(`key:${siteKey}`, "created")) || 0,
    })),
  );
  const projects = new Map();
  for (const { siteKey, project, created } of keys) {
    const p = projects.get(project) ?? { id: project, created, keys: [] };
    p.created = Math.min(p.created, created);
    p.keys.push(siteKey);
    projects.set(project, p);
  }
  for (const p of projects.values()) {
    const store = await storeOf(p.id);
    if (!p.keys.includes(store)) p.keys.push(store);
  }
  for (const id of await db.smembers("projects:empty"))
    projects.set(id, {
      id,
      created: Number(await db.hget(`project:${id}`, "created")) || 0,
      keys: [],
    });
  return [...projects.values()].sort(
    (a, b) => a.created - b.created || (a.id < b.id ? -1 : 1),
  );
}

export async function migrateSharedLists() {
  const lists = (await listLists())
    .filter(
      (l) => isOperatorList(l) && l.id !== DISPOSABLE_LIST_ID && !l.project,
    )
    .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  if (!lists.length) return;
  const projects = await projectsByAge();
  if (!projects.length) return;
  for (const p of projects)
    p.stored = [
      await listCustomSignals(p.id),
      ...(await Promise.all(
        p.keys.flatMap((sk) => [rawRules(sk), readViews(sk)]),
      )),
    ];
  const failed = [];
  for (const { id, name } of lists) {
    const users = projects.filter((p) => usesListId(p.stored, id));
    const [owner = projects[0], ...others] = users;
    try {
      for (const p of others) {
        const ids = new Map([
          [id, await copyList(id, p.id, copyIdOf(id, p.id))],
        ]);
        for (const sk of p.keys) {
          await editRules(sk, (rules) => swapListIds(rules, ids));
          await swapViewLists(sk, ids);
        }
        const signals = await listCustomSignals(p.id);
        if (usesListId(signals, id))
          await saveCustomSignals(p.id, swapListIds(signals, ids));
      }
      if (!Number(await db.send("HSETNX", [`list:${id}`, "project", owner.id])))
        continue;
    } catch (e) {
      failed.push(`"${name}" (${id}): ${e.message}`);
      continue;
    }
    console.log(
      `[cap] list "${name}" (${id}) now belongs to project ${owner.id}${
        others.length
          ? `, and ${others.map((p) => p.id).join(", ")} got a copy`
          : users.length
            ? ""
            : `, the ${projects.length > 1 ? "oldest" : "only"} project, because nothing uses it`
      }`,
    );
  }
  if (failed.length) throw new Error(`couldn't move ${failed.join(", ")}`);
}

export async function startListMigration() {
  try {
    await migrateSharedLists();
  } catch (e) {
    console.warn("[cap] list migration, trying again in 30 s:", e.message);
    later(startListMigration, RETRY_MS);
  }
}
