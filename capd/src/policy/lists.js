import { randomBytes } from "node:crypto";
import { db, hgetall } from "#db";
import { every, later, runtime } from "#platform";
import { unmapIpv4 } from "./address.js";
import {
  canonicalCidr,
  canonicalIp,
  ipInCidr,
  parseCidr,
  parseIp,
} from "./ip.js";

export const ENTRY_KINDS = [
  "ip",
  "cidr",
  "asn",
  "org",
  "country",
  "ua",
  "visitor",
  "account",
  "email_domain",
];

const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const MAX_ITEMS = 100_000;
export const LIST_KINDS = ["user", "device", "ip"];
const CACHE_TTL = 5_000;
const cache = new Map();
const listeners = new Set();

export function onListChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emitChange(id, action, entries) {
  if (!entries.length) return;
  for (const fn of listeners) {
    try {
      fn({ id, action, items: entries.map(splitEntry) });
    } catch {}
  }
}

export function normalizeEntry(kind, rawValue) {
  const value = String(rawValue ?? "").trim();
  if (!value || value.length > 256) return null;
  if (kind === "ip") {
    const ip = canonicalIp(unmapIpv4(value));
    return ip ? `ip:${ip}` : null;
  }
  if (kind === "cidr") {
    const cidr = canonicalCidr(value);
    return cidr ? `cidr:${cidr}` : null;
  }
  if (kind === "asn") {
    const n = Number(value.replace(/^AS/i, ""));
    return Number.isInteger(n) && n > 0 ? `asn:${n}` : null;
  }
  if (kind === "org") return `org:${value.toLowerCase()}`;
  if (kind === "country")
    return /^[A-Za-z]{2}$/.test(value)
      ? `country:${value.toUpperCase()}`
      : null;
  if (kind === "ua") return `ua:${value}`;
  if (kind === "visitor")
    return /^[0-9a-f]{16}$/.test(value) ? `visitor:${value}` : null;
  if (kind === "account") {
    const v = value.toLowerCase();
    return /^[0-9a-f]{16}$/.test(v) ? `account:${v}` : null;
  }
  if (kind === "email_domain") {
    const v = value.toLowerCase().replace(/^.*@/, "").replace(/\.$/, "");
    return DOMAIN.test(v) ? `email_domain:${v}` : null;
  }
  return null;
}

export function splitEntry(entry) {
  const i = entry.indexOf(":");
  return { kind: entry.slice(0, i), value: entry.slice(i + 1) };
}

export const parseMeta = (raw) => {
  if (raw === "0") return { e: 0 };
  if (/^\d+$/.test(raw)) return { e: Number(raw) };
  try {
    return JSON.parse(raw);
  } catch {
    return { e: 0 };
  }
};

export async function listLists() {
  const ids = await db.smembers("lists");
  const lists = await Promise.all(
    ids.map(async (id) => {
      const [meta, count] = await Promise.all([
        hgetall(`list:${id}`),
        db.send("HLEN", [`list:${id}:items`]),
      ]);
      if (!meta?.name) return null;
      return {
        id,
        name: meta.name,
        description: meta.description || "",
        created: Number(meta.created) || 0,
        count: Number(count) || 0,
        ...(LIST_KINDS.includes(meta.kind) && { kind: meta.kind }),
        ...(meta.source && {
          source: meta.source,
          refreshed: Number(meta.refreshed) || 0,
        }),
      };
    }),
  );
  return lists.filter(Boolean).sort((a, b) => b.created - a.created);
}

export async function getList(id) {
  const meta = await hgetall(`list:${id}`);
  if (!meta?.name) return null;
  const raw = await hgetall(`list:${id}:items`);
  const now = Date.now();
  const items = [];
  const expired = [];
  for (const [entry, value] of Object.entries(raw)) {
    const m = parseMeta(value);
    if (m.e && m.e <= now) {
      expired.push(entry);
      continue;
    }
    items.push({
      ...splitEntry(entry),
      expires: m.e || null,
      note: m.n || "",
      added: m.a || null,
      ...(m.b && { by: m.b }),
    });
  }
  if (expired.length)
    db.send("HDEL", [`list:${id}:items`, ...expired]).catch(() => {});
  items.sort((a, b) => (b.added ?? 0) - (a.added ?? 0));
  return {
    id,
    name: meta.name,
    description: meta.description || "",
    created: Number(meta.created) || 0,
    ...(LIST_KINDS.includes(meta.kind) && { kind: meta.kind }),
    ...(meta.source && {
      source: meta.source,
      refreshed: Number(meta.refreshed) || 0,
    }),
    items,
  };
}

const sameName = async (name, except) => {
  const wanted = String(name ?? "")
    .trim()
    .toLowerCase();
  return (await listLists()).some(
    (l) =>
      l.id !== except &&
      !isKeyList(l.id) &&
      l.name.trim().toLowerCase() === wanted,
  );
};

export async function createList({ name, description = "", id: wanted, kind }) {
  if (!wanted && (await sameName(name))) return null;
  const id = wanted || `l_${randomBytes(5).toString("hex")}`;
  await db.hmset(`list:${id}`, [
    "name",
    name,
    "description",
    description,
    "created",
    String(Date.now()),
    ...(LIST_KINDS.includes(kind) ? ["kind", kind] : []),
  ]);
  await db.sadd("lists", id);
  return id;
}

export async function updateList(id, { name, description }) {
  if (!(await db.exists(`list:${id}`))) return false;
  if (name != null && !isKeyList(id) && (await sameName(name, id)))
    return "duplicate";
  const fields = [];
  if (name != null) fields.push("name", name);
  if (description != null) fields.push("description", description);
  if (fields.length) await db.hmset(`list:${id}`, fields);
  return true;
}

export async function deleteList(id) {
  await Promise.all([
    db.del(`list:${id}`),
    db.del(`list:${id}:items`),
    db.srem("lists", id),
  ]);
  cache.delete(id);
}

export async function addItems(id, items, by) {
  if (!(await db.exists(`list:${id}`)))
    return { success: false, error: "List not found" };
  const size = Number(await db.send("HLEN", [`list:${id}:items`])) || 0;
  const args = [];
  const rejected = [];
  for (const item of items) {
    const entry = normalizeEntry(item.kind, item.value);
    if (!entry) {
      rejected.push(item.value);
      continue;
    }
    const e = item.ttl ? Date.now() + item.ttl * 1000 : 0;
    args.push(
      entry,
      JSON.stringify({
        e,
        a: Date.now(),
        ...(item.note && { n: String(item.note).slice(0, 200) }),
        ...(by && { b: String(by).slice(0, 80) }),
      }),
    );
  }
  const entries = [...new Set(args.filter((_, i) => i % 2 === 0))];
  const existing = entries.length
    ? ((await db.send("HMGET", [`list:${id}:items`, ...entries])) ?? [])
    : [];
  const fresh = entries.filter((_, i) => existing[i] == null);
  if (size + fresh.length > MAX_ITEMS) {
    return { success: false, error: `Lists hold at most ${MAX_ITEMS} entries` };
  }
  if (args.length) await db.send("HSET", [`list:${id}:items`, ...args]);
  cache.delete(id);
  emitChange(id, "created", fresh);
  return { success: true, added: args.length / 2, rejected };
}

export async function removeItems(id, items) {
  const entries = items
    .flatMap((i) => {
      const entry = normalizeEntry(i.kind, i.value);
      const typed = `${i.kind}:${String(i.value ?? "")
        .trim()
        .toLowerCase()}`;
      return entry && ["ip", "cidr"].includes(i.kind) && typed !== entry
        ? [entry, typed]
        : [entry];
    })
    .filter(Boolean);
  const unique = [...new Set(entries)];
  const values = unique.length
    ? ((await db.send("HMGET", [`list:${id}:items`, ...unique])) ?? [])
    : [];
  const present = unique.filter((_, i) => values[i] != null);
  const removed = present.length
    ? Number(await db.send("HDEL", [`list:${id}:items`, ...present])) || 0
    : 0;
  cache.delete(id);
  if (removed) emitChange(id, "removed", present);
  return { success: true, removed };
}

async function compile(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.m;
  const raw = await hgetall(`list:${id}:items`);
  const m = {
    ips: new Map(),
    cidrs: [],
    asns: new Map(),
    orgs: new Map(),
    countries: new Map(),
    uas: [],
    visitors: new Map(),
    accounts: new Map(),
    domains: new Map(),
  };
  for (const [entry, value] of Object.entries(raw)) {
    const { e } = parseMeta(value);
    const { kind, value: v } = splitEntry(entry);
    if (kind === "ip") m.ips.set(canonicalIp(v) ?? v, e);
    else if (kind === "cidr") m.cidrs.push([parseCidr(v), e, v]);
    else if (kind === "asn") m.asns.set(Number(v), e);
    else if (kind === "org") m.orgs.set(v, e);
    else if (kind === "country") m.countries.set(v, e);
    else if (kind === "ua") m.uas.push([v.toLowerCase(), e, v]);
    else if (kind === "visitor") m.visitors.set(v, e);
    else if (kind === "account") m.accounts.set(v, e);
    else if (kind === "email_domain") m.domains.set(v, e);
  }
  cache.set(id, { m, ts: Date.now() });
  return m;
}

export async function matchList(id, ctx) {
  const m = await compile(id);
  const now = Date.now();
  const live = (e) => !e || e > now;
  const unmapped = ctx.ip ? unmapIpv4(ctx.ip) : null;
  const ip = unmapped
    ? (canonicalIp(unmapped) ?? unmapped.toLowerCase())
    : null;
  if (ip && m.ips.has(ip) && live(m.ips.get(ip))) return `ip:${ip}`;
  const addr = ip && m.cidrs.length ? parseIp(ip) : null;
  if (addr)
    for (const [parsed, e, raw] of m.cidrs)
      if (live(e) && ipInCidr(addr, parsed)) return `cidr:${raw}`;
  if (ctx.asn && m.asns.has(ctx.asn) && live(m.asns.get(ctx.asn)))
    return `asn:${ctx.asn}`;
  const org = ctx.asn_org?.toLowerCase();
  if (org && m.orgs.has(org) && live(m.orgs.get(org))) return `org:${org}`;
  if (
    ctx.country &&
    m.countries.has(ctx.country) &&
    live(m.countries.get(ctx.country))
  ) {
    return `country:${ctx.country}`;
  }
  if (ctx.ua && m.uas.length) {
    const ua = ctx.ua.toLowerCase();
    for (const [needle, e, raw] of m.uas)
      if (live(e) && ua.includes(needle)) return `ua:${raw}`;
  }
  if (ctx.fp && m.visitors.has(ctx.fp) && live(m.visitors.get(ctx.fp)))
    return `visitor:${ctx.fp}`;
  const account = ctx.account?.slice(0, 16);
  if (account && m.accounts.has(account) && live(m.accounts.get(account)))
    return `account:${account}`;
  if (ctx.email_domain && m.domains.size) {
    const parts = ctx.email_domain.toLowerCase().split(".");
    for (let i = 0; i < parts.length - 1; i++) {
      const d = parts.slice(i).join(".");
      if (m.domains.has(d) && live(m.domains.get(d)))
        return `email_domain:${d}`;
    }
  }
  return null;
}

export const DISPOSABLE_LIST_ID = "l_disposable";
const DISPOSABLE_URL =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf";

export async function refreshDisposableList() {
  const res = await fetch(DISPOSABLE_URL, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok)
    return { success: false, error: `GitHub answered ${res.status}` };
  const text = await res.text();
  if (text.length > 2_000_000)
    return { success: false, error: "The domain list is too large" };
  const args = [];
  const now = Date.now();
  const meta = JSON.stringify({ e: 0, a: now });
  for (const line of text.split("\n")) {
    const entry = normalizeEntry("email_domain", line.trim());
    if (entry && !line.startsWith("#")) args.push(entry, meta);
  }
  if (args.length < 1000)
    return { success: false, error: "The domain list looks truncated" };
  const id = DISPOSABLE_LIST_ID;
  if (!(await db.exists(`list:${id}`)))
    await createList({
      id,
      name: "Disposable email domains",
      description:
        "Throwaway email providers from the disposable-email-domains project",
    });
  const items = `list:${id}:items`;
  const fresh = new Set(args.filter((_, i) => i % 2 === 0));
  const stale = Object.keys((await hgetall(items)) ?? {}).filter(
    (entry) => !fresh.has(entry),
  );
  for (let i = 0; i < args.length; i += 2000)
    await db.send("HSET", [items, ...args.slice(i, i + 2000)]);
  for (let i = 0; i < stale.length; i += 2000)
    await db.send("HDEL", [items, ...stale.slice(i, i + 2000)]);
  await db.hmset(`list:${id}`, [
    "source",
    "disposable",
    "refreshed",
    String(now),
  ]);
  cache.delete(id);
  return { success: true, id, count: args.length / 2 };
}

const DISPOSABLE_MAX_AGE = 7 * 86_400_000;
const DISPOSABLE_LOCK = "lock:disposable_refresh";

export async function freshenDisposableList(now = Date.now()) {
  const refreshed = Number(
    await db.hget(`list:${DISPOSABLE_LIST_ID}`, "refreshed"),
  );
  if (refreshed && now - refreshed < DISPOSABLE_MAX_AGE) return null;
  const locked = await db.send("SET", [
    DISPOSABLE_LOCK,
    "1",
    "EX",
    "3600",
    "NX",
  ]);
  if (!locked) return null;
  const res = await refreshDisposableList().catch((e) => ({
    success: false,
    error: e.message,
  }));
  if (!res.success)
    console.warn("[cap] disposable email list refresh:", res.error);
  return res;
}

export function startDisposableRefresh() {
  if (runtime !== "bun" || process.env.NODE_ENV === "test") return;
  later(() => freshenDisposableList().catch(() => {}), 15_000);
  every(() => freshenDisposableList().catch(() => {}), 6 * 3_600_000);
}

export const keyBlocklistId = (siteKey) => `blk_${siteKey}`;

export async function ensureKeyBlocklist(siteKey) {
  const id = keyBlocklistId(siteKey);
  if (await db.exists(`list:${id}`)) return id;
  const name =
    (await db.hget(`project:${siteKey}`, "name")) ||
    (await db.hget(`key:${siteKey}`, "name")) ||
    siteKey;
  await createList({
    id,
    name: `Blocked on ${name}`,
    description: "Created from this key's IP blocking rules",
  });
  return id;
}

export const keyChallengeListId = (siteKey) => `chl_${siteKey}`;

export const keyAllowListId = (siteKey) => `alw_${siteKey}`;

export const keyFraudListId = (siteKey) => `frd_${siteKey}`;

export const isKeyList = (id) =>
  id.startsWith("blk_") ||
  id.startsWith("chl_") ||
  id.startsWith("alw_") ||
  id.startsWith("frd_");

export const projectLists = async (pid) =>
  (await listLists()).filter((l) => !isKeyList(l.id) || l.id.slice(4) === pid);

export async function ensureKeyFraudList(siteKey) {
  const id = keyFraudListId(siteKey);
  if (await db.exists(`list:${id}`)) return id;
  await createList({
    id,
    name: "Fraudulent email domains",
    description:
      "Domains Cap saw mostly bad signups from on this project, plus any you add",
  });
  return id;
}

export async function ensureKeyChallengeList(siteKey) {
  const id = keyChallengeListId(siteKey);
  if (await db.exists(`list:${id}`)) return id;
  const name =
    (await db.hget(`project:${siteKey}`, "name")) ||
    (await db.hget(`key:${siteKey}`, "name")) ||
    siteKey;
  await createList({
    id,
    name: `Challenged on ${name}`,
    description: "Users, devices and IPs this key asks for a code",
  });
  return id;
}

export async function ensureKeyAllowList(siteKey) {
  const id = keyAllowListId(siteKey);
  if (await db.exists(`list:${id}`)) return id;
  const name =
    (await db.hget(`project:${siteKey}`, "name")) ||
    (await db.hget(`key:${siteKey}`, "name")) ||
    siteKey;
  await createList({
    id,
    name: `Marked safe on ${name}`,
    description: "Accounts you reviewed and let through every account rule",
  });
  return id;
}

export function legacyEntry(type, value) {
  if (type === "asn" && !/^(AS)?\d+$/i.test(value)) return ["org", value];
  return [type || "ip", value];
}

const ENTITY_ENTRY_KINDS = { account: "user", visitor: "device", ip: "ip" };

export const isOperatorList = (l) => !l.source && !isKeyList(l.id);

export async function liveEntries(id) {
  const raw = await hgetall(`list:${id}:items`);
  const now = Date.now();
  return Object.entries(raw ?? {})
    .filter(([, value]) => {
      const { e } = parseMeta(value);
      return !e || e > now;
    })
    .map(([entry]) => entry);
}

export async function entityListCounts() {
  const lists = (await listLists()).filter(isOperatorList);
  const counted = await Promise.all(
    lists.map(async (l) => {
      const counts = { user: 0, device: 0, ip: 0 };
      for (const entry of await liveEntries(l.id)) {
        const kind = ENTITY_ENTRY_KINDS[entry.slice(0, entry.indexOf(":"))];
        if (kind) counts[kind]++;
      }
      const total = counts.user + counts.device + counts.ip;
      if (l.count && !total) return null;
      const kind = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
      return {
        id: l.id,
        name: l.name,
        kind: l.kind ?? (total ? kind : "user"),
        count: total,
        counts,
      };
    }),
  );
  return counted.filter(Boolean);
}

export async function updateItems(id, items) {
  if (!(await db.exists(`list:${id}`)))
    return { success: false, error: "List not found" };
  const entries = items.map((i) => normalizeEntry(i.kind, i.value));
  const found = entries.filter(Boolean);
  const raw = found.length
    ? await db.send("HMGET", [`list:${id}:items`, ...found])
    : [];
  const now = Date.now();
  const args = [];
  const missing = [];
  items.forEach((item, i) => {
    const entry = entries[i];
    const at = entry ? found.indexOf(entry) : -1;
    const current = at >= 0 ? raw?.[at] : null;
    const meta = current == null ? null : parseMeta(current);
    if (!meta || (meta.e && meta.e <= now)) {
      missing.push(item.value);
      return;
    }
    const next = { ...meta };
    if (item.ttl !== undefined) next.e = item.ttl ? now + item.ttl * 1000 : 0;
    if (item.expires !== undefined) next.e = item.expires || 0;
    if (item.note !== undefined) {
      const note = String(item.note ?? "")
        .trim()
        .slice(0, 200);
      if (note) next.n = note;
      else delete next.n;
    }
    args.push(entry, JSON.stringify(next));
  });
  if (args.length) await db.send("HSET", [`list:${id}:items`, ...args]);
  cache.delete(id);
  return { success: true, updated: args.length / 2, missing };
}
