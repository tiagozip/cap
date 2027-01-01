import { createHash, randomBytes } from "node:crypto";
import { db, hgetall } from "#db";
import { every, later, runtime } from "#platform";
import { getServerSettings } from "../server-settings.js";
import { unmapIpv4 } from "./address.js";
import {
  canonicalCidr,
  canonicalIp,
  cidrIndex,
  ipv4Index,
  narrowRange,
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
  "origin",
  "lang",
];

const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const MAX_ITEMS = 100_000;
const HOUR = 3_600_000;
const DEFAULT_HOURS = 24;
export const LIST_KINDS = [
  "user",
  "device",
  "ip",
  "asn",
  "country",
  "ua",
  "email_domain",
  "origin",
  "lang",
  "mixed",
];
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LANG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

const hostOf = (value) => {
  const raw = value.toLowerCase();
  try {
    return new URL(
      raw.includes("://") ? raw : `http://${raw}`,
    ).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
};

const firstLive = (map, keys, live) =>
  keys.find((k) => map.has(k) && live(map.get(k)));

const langsOf = (tag) => {
  const parts = tag.toLowerCase().replaceAll("_", "-").split("-");
  return parts.map((_, i) => parts.slice(0, parts.length - i).join("-"));
};

export const entriesMatching = (kind, value) =>
  kind === "origin"
    ? parentsOf(hostOf(value), 1)
    : kind === "lang"
      ? langsOf(value)
      : [value.toLowerCase()];

const parentsOf = (host, least) => {
  const parts = host.split(".");
  return parts
    .slice(0, Math.max(1, parts.length - least + 1))
    .map((_, i) => parts.slice(i).join("."));
};
const CACHE_TTL = 5_000;
const RELOAD_AFTER = 600_000;
const BUILD_CHUNK = 2_000;
const cache = new Map();
const loading = new Map();
const writing = new Map();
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
  if (kind === "origin") {
    const host = hostOf(value.replace(/^\*\./, ""));
    return DOMAIN.test(host) || HOST_LABEL.test(host) || parseIp(host)
      ? `origin:${host}`
      : null;
  }
  if (kind === "lang") {
    const v = value.toLowerCase().replaceAll("_", "-");
    return v.length <= 16 && LANG.test(v) ? `lang:${v}` : null;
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

const projectOfList = (id, meta) =>
  isKeyList(id) ? id.slice(4) : meta?.project || null;

export const listProject = async (id) =>
  projectOfList(id, { project: await db.hget(`list:${id}`, "project") });

export const sourceOf = ({ source, url, hours, refreshed, problem }) => ({
  ...((source || url) && { refreshed: Number(refreshed) || 0 }),
  ...(source && { source }),
  ...(url && {
    url,
    hours: Number(hours) || DEFAULT_HOURS,
    ...(problem && { problem }),
  }),
});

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
        project: projectOfList(id, meta),
        ...(LIST_KINDS.includes(meta.kind) && { kind: meta.kind }),
        ...sourceOf(meta),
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
      ...(m.u && { downloaded: true }),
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
    project: projectOfList(id, meta),
    ...(LIST_KINDS.includes(meta.kind) && { kind: meta.kind }),
    ...sourceOf(meta),
    items,
  };
}

const nameKey = (name) =>
  String(name ?? "")
    .trim()
    .toLowerCase();

export const customLists = async (project) =>
  (await listLists()).filter((l) => isOperatorList(l) && l.project === project);

const sameName = async (name, project, except) =>
  (await customLists(project)).some(
    (l) => l.id !== except && nameKey(l.name) === nameKey(name),
  );

const newListId = () => `l_${randomBytes(5).toString("hex")}`;

export async function createList({
  name,
  description = "",
  id: wanted,
  kind,
  project = null,
}) {
  if (!wanted && (await sameName(name, project))) return null;
  const id = wanted || newListId();
  await db.hmset(`list:${id}`, [
    "name",
    name,
    "description",
    description,
    "created",
    String(Date.now()),
    ...(LIST_KINDS.includes(kind) ? ["kind", kind] : []),
    ...(project ? ["project", project] : []),
  ]);
  await db.sadd("lists", id);
  return id;
}

export async function updateList(id, { name, description }) {
  if (!(await db.exists(`list:${id}`))) return false;
  if (
    name != null &&
    !isKeyList(id) &&
    (await sameName(name, await listProject(id), id))
  )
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
  await changed(id);
}

async function freeName(name, project, except) {
  const taken = new Set(
    (await customLists(project))
      .filter((l) => l.id !== except)
      .map((l) => nameKey(l.name)),
  );
  let free = name;
  for (let n = 2; taken.has(nameKey(free)); n++)
    free = `${name.slice(0, 75)} ${n}`;
  return free;
}

export const copyIdOf = (id, project) =>
  `l_${createHash("sha256").update(`${id}:${project}`).digest("hex").slice(0, 10)}`;

const originsOf = (meta) => meta?.copiedFrom?.split(" ") ?? [];

export async function copiesIn(project, ids) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  const lists = (
    await Promise.all(
      (
        await customLists(project)
      ).map(async ({ id }) => ({
        id,
        meta: await hgetall(`list:${id}`),
      })),
    )
  ).sort((a, b) => (Number(b.meta.copied) || 0) - (Number(a.meta.copied) || 0));
  return new Map(
    wanted
      .map((id) => [
        id,
        lists.find((l) => originsOf(l.meta).includes(id))?.id ??
          lists.find((l) => l.id === copyIdOf(id, project))?.id,
      ])
      .filter(([, copy]) => copy),
  );
}

export async function copyList(id, project, to = newListId()) {
  if (!(await db.exists(`list:${to}`))) {
    const meta = await hgetall(`list:${id}`);
    const items = (await hgetall(`list:${id}:items`)) ?? {};
    const copied = (await hgetall(`list:${to}:items`)) ?? {};
    const missing = Object.entries(items).filter(([k, v]) => copied[k] !== v);
    const stale = Object.keys(copied).filter((k) => !(k in items));
    for (let i = 0; i < missing.length; i += 1000)
      await db.send("HSET", [
        `list:${to}:items`,
        ...missing.slice(i, i + 1000).flat(),
      ]);
    for (let i = 0; i < stale.length; i += 1000)
      await db.send("HDEL", [`list:${to}:items`, ...stale.slice(i, i + 1000)]);
    const name = await freeName(meta.name, project, to);
    if (!(await db.exists(`list:${to}`)))
      await db.hmset(
        `list:${to}`,
        Object.entries({
          ...meta,
          name,
          project,
          copiedFrom: [...originsOf(meta), id].slice(-20).join(" "),
          copied: String(Date.now()),
        }).flat(),
      );
  }
  await db.sadd("lists", to);
  await changed(to);
  return to;
}

export async function moveLists(from, project) {
  for (const { id, name } of await customLists(from))
    await db.hmset(`list:${id}`, [
      "name",
      await freeName(name, project),
      "project",
      project,
    ]);
}

export async function deleteLists(project) {
  for (const { id } of await customLists(project)) await deleteList(id);
}

export const swapListIds = (value, ids) =>
  JSON.parse(
    [...ids].reduce(
      (raw, [from, to]) => raw.replaceAll(`"${from}"`, `"${to}"`),
      JSON.stringify(value),
    ),
  );

export const usesListId = (value, id) =>
  JSON.stringify(value ?? null).includes(`"${id}"`);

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
  if (args.length) await write(id, "HSET", args, args);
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
    ? Number(
        await write(
          id,
          "HDEL",
          present,
          present.flatMap((entry) => [entry, null]),
        ),
      ) || 0
    : 0;
  if (removed) emitChange(id, "removed", present);
  return { success: true, removed };
}

const revKey = (id) => `listrev:${id}`;

async function changed(id) {
  forget(id);
  await db.send("SET", [revKey(id), crypto.randomUUID(), "EX", "86400"]);
  forget(id);
}

const forget = (id) => {
  cache.delete(id);
  loading.delete(id);
};

const usable = (hit, rev) =>
  hit?.rev === rev && Date.now() - hit.loaded < RELOAD_AFTER;

async function write(id, command, args, changes) {
  const turn = {};
  const alone = !writing.has(id);
  writing.set(id, turn);
  try {
    const result = await db.send(command, [`list:${id}:items`, ...args]);
    if (runtime !== "bun") {
      await changed(id);
      return result;
    }
    const rev = crypto.randomUUID();
    const before = await db.send("SET", [
      revKey(id),
      rev,
      "EX",
      "86400",
      "GET",
    ]);
    const hit = cache.get(id);
    if (
      alone &&
      writing.get(id) === turn &&
      usable(hit, before) &&
      patch(hit.m, changes)
    ) {
      hit.rev = rev;
      loading.delete(id);
    } else forget(id);
    return result;
  } catch (e) {
    forget(id);
    throw e;
  } finally {
    if (writing.get(id) === turn) writing.delete(id);
  }
}

async function load(id) {
  const hit = cache.get(id);
  const rev = await db.get(revKey(id));
  const now = Date.now();
  if (usable(hit, rev)) return { ...hit, ts: now };
  const raw = await hgetall(`list:${id}:items`);
  return { m: await build(raw), rev, ts: now, loaded: now };
}

function compile(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.m;
  const running = loading.get(id);
  if (running) return running;
  const job = load(id)
    .then((entry) => {
      if (loading.get(id) === job) cache.set(id, entry);
      return entry.m;
    })
    .finally(() => {
      if (loading.get(id) === job) loading.delete(id);
    });
  loading.set(id, job);
  return job;
}

const expiryOf = (raw) => (raw.startsWith('{"e":0,') ? 0 : parseMeta(raw).e);

const MAPS = {
  asn: "asns",
  org: "orgs",
  country: "countries",
  visitor: "visitors",
  account: "accounts",
  email_domain: "domains",
  origin: "origins",
  lang: "langs",
};

async function build(raw) {
  const m = {
    ips: new Map(),
    ipv4s: ipv4Index(),
    cidrs: cidrIndex(),
    asns: new Map(),
    orgs: new Map(),
    countries: new Map(),
    uas: [],
    visitors: new Map(),
    accounts: new Map(),
    domains: new Map(),
    origins: new Map(),
    langs: new Map(),
  };
  let done = 0;
  for (const entry in raw) {
    if (++done % BUILD_CHUNK === 0) await new Promise(setImmediate);
    const e = expiryOf(raw[entry]);
    const { kind, value: v } = splitEntry(entry);
    if (kind === "ip") {
      const ip = canonicalIp(v);
      const addr = ip && parseIp(ip);
      if (addr?.v4) m.ipv4s.load(addr.int, e);
      else m.ips.set(ip ?? v, e);
    } else if (kind === "cidr") {
      const parsed = parseCidr(v);
      if (parsed) m.cidrs.add(parsed, [e, v]);
    } else if (kind === "ua") m.uas.push([v.toLowerCase(), e, v]);
    else if (MAPS[kind]) m[MAPS[kind]].set(kind === "asn" ? Number(v) : v, e);
  }
  m.ipv4s.seal();
  return m;
}

function patch(m, changes) {
  for (let i = 0; i < changes.length; i += 2) {
    const raw = changes[i + 1];
    const { kind, value: v } = splitEntry(changes[i]);
    const e = raw === null ? null : expiryOf(raw);
    if (kind === "ip") {
      const addr = parseIp(v);
      if (!addr?.v4) return false;
      if (raw === null) m.ipv4s.delete(addr.int);
      else m.ipv4s.set(addr.int, e);
    } else if (kind === "cidr") {
      const parsed = parseCidr(v);
      if (!parsed) return false;
      m.cidrs.remove(parsed, ([, value]) => value === v);
      if (raw !== null) m.cidrs.add(parsed, [e, v]);
    } else if (kind === "ua") {
      m.uas = m.uas.filter(([, , value]) => value !== v);
      if (raw !== null) m.uas.push([v.toLowerCase(), e, v]);
    } else {
      const map = m[MAPS[kind]];
      const key = kind === "asn" ? Number(v) : v;
      if (raw === null) map.delete(key);
      else map.set(key, e);
    }
  }
  return true;
}

export async function matchList(id, ctx) {
  const m = await compile(id);
  const now = Date.now();
  const live = (e) => !e || e > now;
  const unmapped = ctx.ip ? unmapIpv4(ctx.ip) : null;
  const canonical = unmapped && canonicalIp(unmapped);
  const ip = canonical ?? unmapped?.toLowerCase();
  const addr = canonical && parseIp(canonical);
  const held = addr?.v4 ? m.ipv4s.get(addr.int) : m.ips.get(ip);
  if (held != null && live(held)) return `ip:${ip}`;
  const range =
    ip &&
    m.cidrs.size &&
    m.cidrs.find(addr ?? parseIp(ip)).find(([e]) => live(e));
  if (range) return `cidr:${range[1]}`;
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
    const d = firstLive(
      m.domains,
      parentsOf(ctx.email_domain.toLowerCase(), 2),
      live,
    );
    if (d) return `email_domain:${d}`;
  }
  if (ctx.origin && m.origins.size) {
    const o = firstLive(m.origins, parentsOf(hostOf(ctx.origin), 1), live);
    if (o) return `origin:${o}`;
  }
  if (ctx.lang && m.langs.size) {
    const l = firstLive(m.langs, langsOf(ctx.lang), live);
    if (l) return `lang:${l}`;
  }
  return null;
}

export const DISPOSABLE_LIST_ID = "l_disposable";
const DISPOSABLE_URL =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf";

export async function fetchOwnList(url) {
  const signal = AbortSignal.timeout(30_000);
  const { allowPrivate, pinnedFetch } = await import("./webhooks.js");
  if (!url.startsWith("https:") && !allowPrivate())
    throw new Error("the address must use https");
  const res = await pinnedFetch(url, { redirect: "manual", signal }).catch(
    (e) => {
      throw e.message === "blocked"
        ? new Error("the address is private or local")
        : new Error(`${new URL(url).host} didn't answer`);
    },
  );
  if (res.status >= 300 && res.status < 400)
    throw new Error(
      `${new URL(url).host} redirected to another address. Use the final one instead`,
    );
  return res;
}

export async function refreshDisposableList() {
  const url = getServerSettings().disposableUrl;
  const host = url ? new URL(url).host : "GitHub";
  const res = await (url
    ? fetchOwnList(url)
    : fetch(DISPOSABLE_URL, { signal: AbortSignal.timeout(15_000) }));
  if (!res.ok)
    return { success: false, error: `${host} answered ${res.status}` };
  const text = await res.text();
  if (text.length > 10_000_000)
    return { success: false, error: "The domain list is too large" };
  const args = [];
  const now = Date.now();
  const meta = JSON.stringify({ e: 0, a: now });
  for (const line of text.split("\n")) {
    const entry = normalizeEntry("email_domain", line.trim());
    if (entry && !line.startsWith("#")) args.push(entry, meta);
  }
  if (!args.length)
    return { success: false, error: `${host} sent no email domains` };
  if (!url && args.length < 1000)
    return { success: false, error: "The domain list looks truncated" };
  const id = DISPOSABLE_LIST_ID;
  if (!(await db.exists(`list:${id}`)))
    await createList({
      id,
      name: "Disposable email domains",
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
    "from",
    url,
    "description",
    `Throwaway email providers from ${url ? host : "the disposable-email-domains project"}`,
  ]);
  await changed(id);
  return { success: true, id, count: args.length / 2 };
}

const DISPOSABLE_LOCK = "lock:disposable_refresh";

export async function freshenDisposableList(now = Date.now()) {
  const { disposableUpdates, disposableUrl, disposableHours } =
    getServerSettings();
  if (!disposableUpdates) return null;
  const list = await hgetall(`list:${DISPOSABLE_LIST_ID}`);
  const refreshed = Number(list?.refreshed);
  if (
    refreshed &&
    now - refreshed < disposableHours * 3_600_000 &&
    (list.from ?? "") === disposableUrl
  )
    return null;
  const locked = await db.send("SET", [
    DISPOSABLE_LOCK,
    "1",
    "EX",
    "1800",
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
  every(() => freshenDisposableList().catch(() => {}), 3_600_000);
}

const PREFIX_FIELDS = ["ipv4Prefix", "ipv6Prefix", "ip_prefix", "ipv6_prefix"];
const HELD_KINDS = { user: "account", device: "visitor" };

const entryOf = (value, kind) => {
  if (/^[0-9a-f:.]+(\/\d+)?$/i.test(value) && narrowRange(value)) {
    const single = /^(.+)\/(32|128)$/.exec(value);
    const whole =
      single && single[2] === (single[1].includes(":") ? "128" : "32");
    return whole || !value.includes("/")
      ? normalizeEntry("ip", whole ? single[1] : value)
      : normalizeEntry("cidr", value);
  }
  if (kind === "ip") return null;
  if (kind) return normalizeEntry(kind, value);
  const named = /^([a-z_]+):(.+)$/i.exec(value);
  if (named && ENTRY_KINDS.includes(named[1].toLowerCase())) {
    const of = named[1].toLowerCase();
    return of === "ip" || of === "cidr"
      ? entryOf(named[2], "ip")
      : normalizeEntry(of, named[2]);
  }
  if (/^AS\d+$/i.test(value)) return normalizeEntry("asn", value);
  return normalizeEntry("email_domain", value);
};

const jsonValues = (data) => {
  const rows = Array.isArray(data)
    ? data
    : [data?.prefixes, data?.ipv6_prefixes].filter(Array.isArray).flat();
  return rows.flatMap((row) =>
    typeof row === "string"
      ? row
      : PREFIX_FIELDS.map((field) => row?.[field]).filter(Boolean),
  );
};

export function parseDownload(text, holds) {
  const body = text.trim();
  if (body.startsWith("<")) return [];
  let values;
  if (/^[[{]/.test(body)) {
    try {
      values = jsonValues(JSON.parse(body));
    } catch {
      return [];
    }
  } else {
    values = body
      .split(/\r?\n/)
      .filter((line) => !/^\s*[#;]/.test(line))
      .map((line) => line.replace(/\s[#;].*$/, ""));
  }
  const kind = holds === "mixed" ? undefined : (HELD_KINDS[holds] ?? holds);
  return [
    ...new Set(values.map((value) => entryOf(String(value).trim(), kind))),
  ].filter(Boolean);
}

export async function download(url, holds) {
  const { host } = new URL(url);
  const res = await fetchOwnList(url);
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`${host} answered ${res.status}`);
  }
  const text = await res.text();
  if (text.length > 10_000_000) throw new Error("the file is over 10 MB");
  const entries = parseDownload(text, holds);
  if (!entries.length)
    throw new Error(`${host} sent nothing this list can use`);
  return entries;
}

const inChunks = async (items, size, work) => {
  for (let i = 0; i < items.length; i += size)
    await work(items.slice(i, i + size));
};

export async function fillList(id, entries) {
  const key = `list:${id}:items`;
  const held = (await hgetall(key)) ?? {};
  const now = Date.now();
  const wanted = new Set(entries);
  const metas = Object.entries(held).map(([entry, raw]) => [
    entry,
    parseMeta(raw),
  ]);
  const live = new Set(
    metas.filter(([, { e }]) => !e || e > now).map(([entry]) => entry),
  );
  const gone = metas
    .filter(([entry, { u }]) => u && !wanted.has(entry))
    .map(([entry]) => entry);
  const fresh = entries.filter((entry) => !live.has(entry));
  if (live.size - gone.length + fresh.length > MAX_ITEMS)
    throw new Error(
      `it has ${entries.length.toLocaleString("en")} entries, and a list holds ${MAX_ITEMS.toLocaleString("en")}`,
    );
  const meta = JSON.stringify({ e: 0, a: now, u: 1 });
  await inChunks(fresh, 1000, (part) =>
    db.send("HSET", [key, ...part.flatMap((entry) => [entry, meta])]),
  );
  await inChunks(gone, 2000, (part) => db.send("HDEL", [key, ...part]));
  await db.hmset(`list:${id}`, [
    "refreshed",
    String(now),
    "tried",
    String(now),
    "problem",
    "",
  ]);
  if (fresh.length || gone.length) await changed(id);
  emitChange(id, "created", fresh);
  emitChange(id, "removed", gone);
  return { added: fresh.length, removed: gone.length, count: entries.length };
}

const keepDownloaded = async (id) => {
  const key = `list:${id}:items`;
  const args = Object.entries((await hgetall(key)) ?? {})
    .map(([entry, raw]) => [entry, parseMeta(raw)])
    .filter(([, { u }]) => u)
    .map(([entry, { u, ...meta }]) => [entry, JSON.stringify(meta)]);
  await inChunks(args, 1000, (part) => db.send("HSET", [key, ...part.flat()]));
};

export async function setListUrl(id, { url, hours }) {
  await db.hmset(`list:${id}`, [
    ...(url !== undefined ? ["url", url] : []),
    ...(hours ? ["hours", String(hours)] : []),
    ...(url === "" ? ["problem", ""] : []),
  ]);
  if (url === "") await keepDownloaded(id);
}

export async function refreshList(id) {
  const meta = await hgetall(`list:${id}`);
  if (!meta?.url) return { success: false, error: "it has no URL" };
  const lock = `lock:list_download:${id}`;
  if (!(await db.send("SET", [lock, "1", "EX", "120", "NX"])))
    return { success: false, error: "it's already downloading" };
  try {
    const entries = await download(meta.url, meta.kind);
    if ((await db.hget(`list:${id}`, "url")) !== meta.url)
      return { success: false, error: "its URL changed during the download" };
    return { success: true, ...(await fillList(id, entries)) };
  } catch (e) {
    if (await db.exists(`list:${id}`))
      await db.hmset(`list:${id}`, [
        "problem",
        e.message,
        "tried",
        String(Date.now()),
      ]);
    return { success: false, error: e.message };
  } finally {
    await db.del(lock);
  }
}

const dueAt = ({ problem, tried, refreshed, hours }) =>
  problem
    ? Number(tried) + HOUR
    : (Number(refreshed) || 0) + (Number(hours) || DEFAULT_HOURS) * HOUR;

export async function refreshDueLists(now = Date.now()) {
  const done = [];
  for (const id of await db.smembers("lists")) {
    const meta = await hgetall(`list:${id}`);
    if (!meta?.url || dueAt(meta) > now) continue;
    const res = await refreshList(id);
    if (!res.success)
      console.warn(`[cap] list ${id} wasn't downloaded: ${res.error}`);
    done.push(id);
  }
  return done;
}

export function startListRefresh() {
  if (runtime !== "bun" || process.env.NODE_ENV === "test") return;
  later(() => refreshDueLists().catch(() => {}), 20_000);
  every(() => refreshDueLists().catch(() => {}), 600_000);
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
  (await listLists()).filter((l) => l.source || l.project === pid);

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
  if (type === "device") return ["visitor", value.toLowerCase()];
  return [type || "ip", value];
}

const FLAG_PREFIX = "flg_";
const FLAG_ENTRY_KINDS = { user: "account", device: "visitor", ip: "ip" };

const flagList = async (pid) =>
  (await customLists(pid)).find((l) => l.id.startsWith(FLAG_PREFIX));

export async function setFlags(pid, targets, flagged, by) {
  const items = [
    ...new Map(
      targets.map(({ kind, value }) => {
        const entry = normalizeEntry(FLAG_ENTRY_KINDS[kind], value);
        return [entry, entry && { entry, ...splitEntry(entry) }];
      }),
    ).values(),
  ].filter(Boolean);
  if (!items.length) return { success: false, error: "Nothing to flag" };
  let list = await flagList(pid);
  if (!list && flagged) {
    const id = `${FLAG_PREFIX}${pid}`;
    const name = await freeName("Flagged", pid);
    await createList({ id, name, kind: "mixed", project: pid });
    list = { id, name };
  }
  if (!list) return { success: true, changed: [], list: null };
  const held = new Set(await liveEntries(list.id));
  const changed = items.filter((i) => held.has(i.entry) !== flagged);
  if (changed.length) {
    const res = flagged
      ? await addItems(list.id, changed, by)
      : await removeItems(list.id, changed);
    if (!res.success) return res;
  }
  const kindOf = Object.fromEntries(
    Object.entries(FLAG_ENTRY_KINDS).map(([kind, entry]) => [entry, kind]),
  );
  return {
    success: true,
    changed: changed.map((i) => ({ kind: kindOf[i.kind], value: i.value })),
    list: { id: list.id, name: list.name },
  };
}

const ENTITY_ENTRY_KINDS = { account: "user", visitor: "device", ip: "ip" };

export const isOperatorList = (l) => !l.source && !isKeyList(l.id);

export async function liveMetas(id) {
  const raw = await hgetall(`list:${id}:items`);
  const now = Date.now();
  return Object.entries(raw ?? {})
    .map(([entry, value]) => [entry, parseMeta(value)])
    .filter(([, { e }]) => !e || e > now);
}

export const liveEntries = async (id) =>
  (await liveMetas(id)).map(([entry]) => entry);

export async function entityListCounts(pid) {
  const lists = await customLists(pid);
  const counted = await Promise.all(
    lists.map(async (l) => {
      const counts = { user: 0, device: 0, ip: 0 };
      for (const entry of await liveEntries(l.id)) {
        const kind = ENTITY_ENTRY_KINDS[entry.slice(0, entry.indexOf(":"))];
        if (kind) counts[kind]++;
      }
      const total = counts.user + counts.device + counts.ip;
      const own = Object.hasOwn(counts, l.kind) ? l.kind : null;
      if (!total && (l.count || (l.kind && !own))) return null;
      const kind = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
      return {
        id: l.id,
        name: l.name,
        kind: own ?? (total ? kind : "user"),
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
  const stored = new Map(found.map((entry, i) => [entry, raw?.[i]]));
  const now = Date.now();
  const args = [];
  const missing = [];
  items.forEach((item, i) => {
    const entry = entries[i];
    const current = stored.get(entry);
    const meta = current == null ? null : parseMeta(current);
    if (!meta || (meta.e && meta.e <= now)) {
      missing.push(item.value);
      return;
    }
    const { u, ...next } = meta;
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
  if (args.length) await write(id, "HSET", args, args);
  return { success: true, updated: args.length / 2, missing };
}
