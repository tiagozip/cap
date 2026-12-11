import { db } from "#db";
import { ACCOUNTS_OFF, accountConfig } from "./policy.js";

const TTL = 5_000;
const MAX = 5_000;
const scopes = new Map();
const members = new Map();

const remember = (map, key, v) => {
  if (map.size >= MAX) map.clear();
  map.set(key, { v, ts: Date.now() });
  return v;
};

const cached = (map, key) => {
  const hit = map.get(key);
  return hit && Date.now() - hit.ts < TTL ? hit : null;
};

export async function scopeOf(siteKey) {
  const hit = cached(scopes, siteKey);
  if (hit) return hit.v;
  const pid = (await db.hget(`key:${siteKey}`, "project")) || siteKey;
  return remember(scopes, siteKey, pid);
}

export async function keysOf(pid) {
  const hit = cached(members, pid);
  if (hit) return hit.v;
  const keys = await db.smembers(`project:${pid}:keys`);
  return remember(members, pid, keys.length ? keys.sort() : [pid]);
}

export async function readableKeys(scope, siteKey) {
  const keys = await keysOf(await scopeOf(siteKey));
  return scope?.siteKeys
    ? keys.filter((k) => scope.siteKeys.includes(k))
    : keys;
}

export function bustScope() {
  scopes.clear();
  members.clear();
}

export async function projectConfig(siteKey, keyConfig) {
  const pid = await scopeOf(siteKey);
  if (pid === siteKey) return keyConfig;
  let account;
  try {
    account = JSON.parse(
      (await db.hget(`key:${pid}`, "config")) || "{}",
    ).account;
  } catch {}
  return { ...keyConfig, account };
}

export async function projectSettings(pid) {
  try {
    return accountConfig(
      JSON.parse((await db.hget(`key:${pid}`, "config")) || "{}"),
    );
  } catch {
    return accountConfig();
  }
}

async function projectKeys(pid) {
  const keys = await keysOf(pid);
  if (keys.length === 1 && keys[0] === pid && (await scopeOf(pid)) !== pid)
    return [];
  return keys;
}

export async function resolveAccess(scope, narrow) {
  let keys = scope.siteKeys ?? null;
  if (scope.projects) {
    const inProjects = await Promise.all(scope.projects.map(projectKeys));
    keys = [...new Set([...(keys ?? []), ...inProjects.flat()])];
  }
  if (narrow) {
    const inside = await projectKeys(narrow);
    keys = keys ? keys.filter((k) => inside.includes(k)) : inside;
  }
  return { ...scope, siteKeys: keys };
}

export async function accountsOff(siteKey) {
  if (!siteKey) return false;
  return !(await projectSettings(await scopeOf(String(siteKey)))).enabled;
}

const ACCOUNT_ROUTE =
  /^\/server\/keys\/:siteKey\/(review|clusters|connectors|custom-signals|signal-weights|signals|blocks|accounts|users|devices|entities|entity-lists)(\/|$)/;

export async function accountsGate({ params, route, request, set }) {
  if (!params?.siteKey || !ACCOUNT_ROUTE.test(route ?? "")) return;
  if (request.method === "DELETE" && route === "/server/keys/:siteKey/accounts")
    return;
  if (!(await db.exists(`key:${params.siteKey}`))) return;
  if (!(await accountsOff(params.siteKey))) return;
  set.status = 403;
  return { success: false, error: ACCOUNTS_OFF };
}
