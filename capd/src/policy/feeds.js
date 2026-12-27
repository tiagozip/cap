import { randomBytes } from "node:crypto";
import { db } from "#db";
import { defer, every, later, runtime } from "#platform";
import { applyBlocks } from "../account/blocking.js";
import { resolveIdentity } from "../account/identity.js";
import { record } from "../audit.js";
import { openFields, sealFields } from "../secret-box.js";
import { isLocalHostname } from "./address.js";
import {
  allowPrivate,
  cleanHeaders,
  newWebhookSecret,
  pinnedFetch,
  sign,
} from "./webhooks.js";

export const FEED_FORMATS = ["json", "csv", "lines"];
export const FEED_KINDS = ["user", "email", "device", "ip", "cidr"];
export const FEED_ACTIONS = ["block", "challenge", "allow"];
export const FEED_MIN_INTERVAL = 300;
export const FEED_MAX_INTERVAL = 7 * 86400;
export const FEED_MAX_BYTES = 5 * 1024 * 1024;
export const FEED_MAX_ENTRIES = 50_000;

const MAX_FEEDS = 10;
const CHUNK = 1000;
const TIMEOUT = 15_000;
const LOCK_SECONDS = 120;
const SHRINK_FLOOR = 20;
const KEYS = "feeds:keys";

const FIELDS = {
  user: ["user", "user_id", "userid", "id", "account"],
  email: ["email", "mail"],
  device: ["device", "fingerprint", "visitor"],
  ip: ["ip", "address"],
  cidr: ["cidr", "range", "network", "ip"],
};

const LIST_FIELDS = ["entries", "items", "data", "bans", "blocks", "values"];

const feedsKey = (siteKey) => `feeds:${siteKey}`;
const ownedKey = (siteKey, id) => `feed:${siteKey}:${id}:owned`;
const statusKey = (siteKey, id) => `feed:${siteKey}:${id}:status`;
const lockKey = (siteKey, id) => `feed:${siteKey}:${id}:lock`;

const fail = (message, status = 0) =>
  Object.assign(new Error(message), { feed: true, status });

async function readFeeds(siteKey) {
  try {
    const feeds = JSON.parse((await db.get(feedsKey(siteKey))) || "[]");
    return Array.isArray(feeds)
      ? feeds.map((f) => openFields(String(siteKey), f))
      : [];
  } catch {
    return [];
  }
}

const writeFeeds = (siteKey, feeds) =>
  db.set(
    feedsKey(siteKey),
    JSON.stringify(
      feeds.map((f) => sealFields(String(siteKey), f, ["secret", "headers"])),
    ),
  );

export async function getFeeds(siteKey) {
  const feeds = await readFeeds(siteKey);
  if (feeds.every((f) => f.secret)) return feeds;
  const next = feeds.map((f) =>
    f.secret ? f : { ...f, secret: newFeedSecret() },
  );
  await writeFeeds(siteKey, next);
  return next;
}

export async function saveFeeds(siteKey, feeds) {
  if (feeds.length > MAX_FEEDS) return false;
  if (!feeds.length) {
    await db.del(feedsKey(siteKey));
    await db.send("SREM", [KEYS, siteKey]);
    return true;
  }
  await writeFeeds(siteKey, feeds);
  await db.send("SADD", [KEYS, siteKey]);
  return true;
}

export async function feedStatus(siteKey, id) {
  try {
    return JSON.parse((await db.get(statusKey(siteKey, id))) || "null");
  } catch {
    return null;
  }
}

export const clearFeedStatus = (siteKey, id) => db.del(statusKey(siteKey, id));

export const newFeedId = () => `fd_${randomBytes(6).toString("hex")}`;
export const newFeedSecret = newWebhookSecret;

export const feedSignature = (secret, url, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${sign(secret, t, `GET ${url}`)}`;

export function publicFeed(feed, status) {
  const { headers, secret, ...rest } = feed;
  return {
    ...rest,
    secretHint: secret ? `${secret.slice(0, 10)}…` : null,
    headers: (headers ?? []).map(({ name }) => ({ name, value: "" })),
    lastRun: status ? { ...status, etag: undefined } : null,
  };
}

function checkFeedUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return { error: "Enter a valid URL" };
  }
  if (
    url.protocol !== "https:" &&
    !(allowPrivate() && url.protocol === "http:")
  )
    return { error: "Feeds must use https" };
  if (url.username || url.password)
    return { error: "Put credentials in a header, not the URL" };
  if (!allowPrivate() && isLocalHostname(url.hostname))
    return { error: "Feeds can't point at private or local addresses" };
  return { url };
}

export function validateFeed(input, current) {
  const merged = { ...current, ...input };
  const name = String(merged.name ?? "")
    .trim()
    .slice(0, 60);
  if (!name) return { error: "Give the feed a name", field: "name" };
  const { url, error } = checkFeedUrl(merged.url);
  if (error) return { error, field: "url" };
  if (!FEED_FORMATS.includes(merged.format))
    return { error: "Pick JSON, CSV or one entry per line", field: "format" };
  if (!FEED_KINDS.includes(merged.kind))
    return { error: "Pick what the feed lists", field: "kind" };
  if (!FEED_ACTIONS.includes(merged.action))
    return { error: "Pick block, challenge or allow", field: "action" };
  const interval = Number(merged.interval ?? 3600);
  if (
    !Number.isInteger(interval) ||
    interval < FEED_MIN_INTERVAL ||
    interval > FEED_MAX_INTERVAL
  )
    return {
      error: "Check the feed between every 5 minutes and once a week",
      field: "interval",
    };
  const kept =
    current?.url && new URL(current.url).origin === url.origin
      ? (current.headers ?? [])
      : [];
  const headers = cleanHeaders(input.headers ?? kept, kept);
  if (headers.error) return { error: headers.error, field: "headers" };
  return {
    feed: {
      name,
      url: url.toString(),
      format: merged.format,
      kind: merged.kind,
      action: merged.action,
      interval,
      enabled: merged.enabled !== false,
      headers: headers.headers,
    },
  };
}

export function normalizeValue(kind, raw) {
  if (raw === null || raw === undefined || typeof raw === "object") return null;
  const value = String(raw).trim();
  if (!value || value.length > 256) return null;
  return kind === "user" ? value : value.toLowerCase();
}

function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"' && !cell) quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function csvValues(text, kind) {
  const rows = csvRows(text).filter((r) => r.some((c) => c.trim()));
  if (!rows.length) return [];
  const names = ["value", ...FIELDS[kind]];
  const header = rows[0].map((c) => c.trim().toLowerCase());
  const column = names.map((n) => header.indexOf(n)).find((i) => i >= 0);
  if (column === undefined) return rows.map((r) => r[0]);
  return rows.slice(1).map((r) => r[column]);
}

function jsonValues(text, kind) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw fail("The feed isn't valid JSON");
  }
  const list = Array.isArray(data)
    ? data
    : LIST_FIELDS.map((f) => data?.[f]).find(Array.isArray);
  if (!list) throw fail("The JSON feed must be a list, or hold one in entries");
  const names = ["value", ...FIELDS[kind]];
  return list.map((item) =>
    item && typeof item === "object"
      ? names.map((n) => item[n]).find((v) => v != null)
      : item,
  );
}

const lineValues = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => {
      const at = l.search(/\s#/);
      return (at < 0 ? l : l.slice(0, at)).trim();
    })
    .filter((l) => l && !l.startsWith("#"));

export function parseFeed(text, { format, kind }) {
  const raw =
    format === "json"
      ? jsonValues(text, kind)
      : format === "csv"
        ? csvValues(text, kind)
        : lineValues(text);
  const values = new Set();
  let invalid = 0;
  for (const item of raw) {
    const value = normalizeValue(kind, item);
    const [range, prefix] = kind === "cidr" && value ? value.split("/") : [];
    if (!value || Number(prefix) < (range?.includes(":") ? 16 : 8)) {
      invalid++;
      continue;
    }
    values.add(value);
    if (values.size > FEED_MAX_ENTRIES)
      throw fail(
        `The feed has more than ${FEED_MAX_ENTRIES.toLocaleString("en-US")} entries`,
      );
  }
  return { values: [...values], invalid };
}

async function readCapped(res) {
  const declared = Number(res.headers.get("content-length"));
  if (declared > FEED_MAX_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw fail("The feed is larger than 5 MB", res.status);
  }
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > FEED_MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw fail("The feed is larger than 5 MB", res.status);
    }
    chunks.push(value);
  }
  return new Blob(chunks).text();
}

const chunks = (list) =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) =>
    list.slice(i * CHUNK, (i + 1) * CHUNK),
  );

const apply = async (siteKey, feed, action, values) => {
  const by = `feed:${feed.id}`;
  const res = await applyBlocks(siteKey, {
    action,
    targets: values.map((value) => ({
      kind: feed.kind,
      value,
      siteId: feed.kind === "user",
    })),
    expires: null,
    note: `From the feed ${feed.name}`,
    by,
    owner: by,
    keepExisting: true,
  });
  if (res?.error) throw fail(res.error);
  return {
    skipped: new Set((res?.skipped ?? []).map((s) => String(s.value))),
    changed: res?.changed?.length ?? 0,
  };
};

export async function reconcile(
  siteKey,
  feed,
  values,
  { shrink = false } = {},
) {
  const key = ownedKey(siteKey, feed.id);
  const owned = new Set((await db.send("SMEMBERS", [key])) ?? []);
  const next = new Set(values);
  const gone = [...owned].filter((v) => !next.has(v));
  if (!shrink && owned.size >= SHRINK_FLOOR && gone.length > owned.size / 2)
    throw fail(
      `The feed dropped ${gone.length.toLocaleString("en-US")} of its ${owned.size.toLocaleString("en-US")} entries at once, so Cap kept them in case the feed is broken. If the shorter list is right, run the feed yourself to accept it`,
    );
  const result = { added: 0, removed: 0, skipped: 0 };
  for (const part of chunks(values)) {
    const { skipped, changed } = await apply(siteKey, feed, feed.action, part);
    const fresh = part.filter((v) => !skipped.has(v) && !owned.has(v));
    result.skipped += skipped.size;
    result.added += changed;
    if (fresh.length) await db.send("SADD", [key, ...fresh]);
  }
  for (const part of chunks(gone)) {
    result.removed += (await apply(siteKey, feed, "unblock", part)).changed;
    await db.send("SREM", [key, ...part]);
  }
  return result;
}

export async function releaseFeed(siteKey, feed) {
  const key = ownedKey(siteKey, feed.id);
  const owned = (await db.send("SMEMBERS", [key])) ?? [];
  let removed = 0;
  for (const part of chunks(owned))
    removed += (await apply(siteKey, feed, "unblock", part)).changed;
  await db.del(key);
  await db.del(statusKey(siteKey, feed.id));
  return removed;
}

export async function forgetFeedAccount(siteKey, shorts) {
  for (const feed of await readFeeds(siteKey)) {
    if (feed.kind !== "user" && feed.kind !== "email") continue;
    const key = ownedKey(siteKey, feed.id);
    for (const part of chunks((await db.send("SMEMBERS", [key])) ?? [])) {
      const identities = await Promise.all(
        part.map((value) =>
          resolveIdentity(
            siteKey,
            feed.kind === "user" ? { id: value } : { identifier: value },
          ).catch(() => null),
        ),
      );
      const theirs = part.filter((_, i) =>
        shorts.includes(identities[i]?.account?.slice(0, 16)),
      );
      if (theirs.length) await db.send("SREM", [key, ...theirs]);
    }
  }
}

export async function lockFeed(siteKey, id, work) {
  const lock = lockKey(siteKey, id);
  const token = randomBytes(8).toString("hex");
  const got = await db.send("SET", [
    lock,
    token,
    "NX",
    "EX",
    String(LOCK_SECONDS),
  ]);
  if (got !== "OK") return { busy: true };
  const renewing = setInterval(
    () =>
      db
        .get(lock)
        .then(
          (held) =>
            held === token && db.send("EXPIRE", [lock, String(LOCK_SECONDS)]),
        )
        .catch(() => {}),
    (LOCK_SECONDS * 1000) / 4,
  );
  try {
    return await work();
  } finally {
    clearInterval(renewing);
    if ((await db.get(lock).catch(() => null)) === token)
      await db.del(lock).catch(() => {});
  }
}

const due = (feed, status) =>
  !status?.at || Date.now() - status.at >= feed.interval * 1000 - 5_000;

async function fetchFeed(feed, etag) {
  let res;
  try {
    res = await pinnedFetch(feed.url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        ...Object.fromEntries(
          (feed.headers ?? []).map((h) => [h.name, h.value]),
        ),
        "user-agent": "Cap-Feeds/1",
        "cap-signature": feedSignature(feed.secret, feed.url),
        accept: "application/json, text/csv, text/plain, */*",
        ...(etag && { "if-none-match": etag }),
      },
    });
  } catch (e) {
    throw e.message === "blocked"
      ? fail("The feed points at a private or local address")
      : fail("Couldn't reach the feed");
  }
  if (res.status === 304) {
    await res.body?.cancel().catch(() => {});
    return { status: 304 };
  }
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => {});
    throw fail(
      "The feed redirected to another URL. Use the final URL instead",
      res.status,
    );
  }
  if (res.status < 200 || res.status >= 300) {
    await res.body?.cancel().catch(() => {});
    throw fail(`The feed answered with HTTP ${res.status}`, res.status);
  }
  return {
    status: res.status,
    etag: res.headers.get("etag"),
    text: await readCapped(res),
  };
}

export const runFeed = (
  siteKey,
  given,
  { force = false, shrink = false } = {},
) =>
  lockFeed(siteKey, given.id, async () => {
    const feed = (await readFeeds(siteKey)).find((f) => f.id === given.id);
    if (!feed) return { skipped: true };
    const previous = await feedStatus(siteKey, feed.id);
    if (!force && !due(feed, previous)) return { skipped: true };
    const started = Date.now();
    let status;
    try {
      const fetched = await fetchFeed(feed, previous?.etag);
      const unchanged = fetched.status === 304;
      const { values, invalid } = unchanged
        ? {
            values:
              (await db.send("SMEMBERS", [ownedKey(siteKey, feed.id)])) ?? [],
            invalid: 0,
          }
        : parseFeed(fetched.text, feed);
      const changes = await reconcile(siteKey, feed, values, { shrink });
      if (changes.added || changes.removed)
        record({
          siteKey,
          kind: "blocks",
          actor: { type: "feed", id: feed.id, name: feed.name },
          count: changes.added + changes.removed,
          summary: [
            changes.added &&
              `${{ block: "blocked", challenge: "challenged", allow: "marked safe" }[feed.action]} ${changes.added.toLocaleString("en")} ${changes.added === 1 ? "entry" : "entries"}`,
            changes.removed &&
              `removed ${changes.removed.toLocaleString("en")} ${changes.removed === 1 ? "entry" : "entries"}`,
          ]
            .filter(Boolean)
            .join(", "),
          detail: { feed: feed.id, kind: feed.kind },
        }).catch(() => {});
      status = {
        at: started,
        ms: Date.now() - started,
        ok: true,
        status: fetched.status,
        unchanged,
        ...changes,
        invalid,
        total: unchanged ? (previous?.total ?? 0) : values.length,
        error: null,
        etag: unchanged ? (previous?.etag ?? null) : fetched.etag || null,
      };
    } catch (e) {
      status = {
        at: started,
        ms: Date.now() - started,
        ok: false,
        status: e.status ?? 0,
        unchanged: false,
        added: 0,
        removed: 0,
        skipped: 0,
        invalid: 0,
        total: previous?.total ?? 0,
        error: e.feed ? e.message : "Couldn't update the blocks from the feed",
        etag: previous?.etag ?? null,
      };
    }
    await db.set(statusKey(siteKey, feed.id), JSON.stringify(status));
    return { status };
  });

let ticking = false;

export async function runDueFeeds() {
  if (ticking) return 0;
  ticking = true;
  let ran = 0;
  try {
    for (const siteKey of (await db.send("SMEMBERS", [KEYS])) ?? []) {
      if (
        !(await db.exists(`key:${siteKey}`)) &&
        !(await db.exists(`project:${siteKey}`))
      ) {
        await db.del(feedsKey(siteKey));
        await db.send("SREM", [KEYS, siteKey]);
        continue;
      }
      for (const feed of await getFeeds(siteKey)) {
        if (!feed.enabled) continue;
        if (!due(feed, await feedStatus(siteKey, feed.id))) continue;
        const res = await runFeed(siteKey, feed).catch(() => null);
        if (res?.status) ran++;
      }
    }
  } finally {
    ticking = false;
  }
  return ran;
}

export function startFeeds() {
  if (runtime !== "bun") return;
  later(() => defer(runDueFeeds().catch(() => {})), 20_000);
  every(() => runDueFeeds().catch(() => {}), 60_000);
}
