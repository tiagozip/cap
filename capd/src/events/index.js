import { randomBytes } from "node:crypto";
import { db, hgetall } from "#db";
import { BACKEND, fallbackStore, openStore } from "#event-store";
import { bufferEvents, defer, every, later, uuidv7 } from "#platform";
import { maskIp, setVisitorSalt } from "./context.js";
import { createQueries } from "./queries.js";
import { normalizeEvent } from "./schema.js";

const FLUSH_MS = 1000;
const FLUSH_SOON_MS = 250;
const FLUSH_AT = 1000;
const BUFFER_MAX = 100_000;
const SPLIT_AFTER = 3;
const SALVAGE_BASE = 8;
const BACKOFF_MAX_MS = 60_000;
const DAY = 86_400_000;
const ANONYMIZE_WINDOWS = 30;
const ANONYMIZE_CHUNK = 500;

export const analyticsDefaults = {
  retentionDays: 0,
  anonymizeDays: 60,
  ipMode: "full",
  logChallenges: true,
};

let settings = structuredClone(analyticsDefaults);
let store = null;
let queries = null;
let buffer = [];
let dropped = 0;
let flushing = null;
let flushTimer = null;
let flushedAt = 0;
let pruning = null;
let failures = 0;
let pausedUntil = 0;
let lastError = null;
const listeners = new Set();
const flushListeners = new Set();

export async function importLegacyCounters(target) {
  const marker = `analytics:legacy:${target.kind}`;
  if (await db.get(marker)) return;
  const done = `${marker}:done`;
  const siteKeys = await db.smembers("keys");
  for (const sk of siteKeys) {
    if (await db.sismember(done, sk)) continue;
    const [verified, failed, limited] = await Promise.all([
      hgetall(`metrics:verified:${sk}`),
      hgetall(`metrics:failed:${sk}`),
      hgetall(`metrics:ratelimited:${sk}`),
    ]);
    const hours = new Set([
      ...Object.keys(verified),
      ...Object.keys(failed),
      ...Object.keys(limited),
    ]);
    const rows = [...hours]
      .map((h) => ({
        site_key: sk,
        hour: Number(h) * 1000,
        verified: Number(verified[h] || 0),
        failed: Number(failed[h] || 0),
        ratelimited: Number(limited[h] || 0),
      }))
      .filter((r) =>
        [r.hour, r.verified, r.failed, r.ratelimited].every(Number.isFinite),
      );
    for (let i = 0; i < rows.length; i += 5000) {
      await target.insertRollups(rows.slice(i, i + 5000));
    }
    await db.sadd(done, sk);
  }
  await db.set(marker, String(Date.now()));
  await db.del(done);
}

const DELETES = {
  deleteSite: () => true,
  deleteAccounts: (event) => event.account,
  deleteAccount: (event, account) => event.account === account,
};

const bufferedDeletes = (target) =>
  Object.fromEntries(
    Object.entries(DELETES)
      .filter(([name]) => target[name])
      .map(([name, matches]) => [
        name,
        async (siteKey, account) => {
          await flush();
          buffer = buffer.filter(
            (e) => e.site_key !== siteKey || !matches(e, account),
          );
          return target[name](siteKey, account);
        },
      ]),
  );

export async function initEvents() {
  try {
    const raw = await db.get("settings:analytics");
    if (raw) {
      const { retentionDays, anonymizeDays, ipMode, logChallenges } =
        JSON.parse(raw);
      settings = {
        ...settings,
        ...(retentionDays != null && { retentionDays }),
        ...(anonymizeDays != null && { anonymizeDays }),
        ...(ipMode && { ipMode }),
        ...(logChallenges != null && { logChallenges }),
      };
    }
  } catch {}

  let salt = await db.get("analytics:salt");
  if (!salt) {
    salt = randomBytes(16).toString("hex");
    await db.set("analytics:salt", salt);
  }
  setVisitorSalt(salt);

  try {
    store = await openStore(settings);
  } catch (e) {
    lastError = e.message;
    console.error(
      `[cap] ${BACKEND} event store unavailable, falling back to DuckDB:`,
      e.message,
    );
    store = await fallbackStore();
  }
  store = { ...store, ...bufferedDeletes(store) };
  queries = store.queries ?? createQueries(store);

  if (store.insertRollups)
    defer(
      importLegacyCounters(store).catch((e) =>
        console.warn(
          `[cap] Couldn't import the analytics counters from Cap 3, so it will retry on the next start: ${e.message}`,
        ),
      ),
    );

  if (!bufferEvents) return;
  flushLater();
  later(pruneEvents, 30_000);
  every(pruneEvents, 3_600_000);
}

async function anonymizeIps() {
  const target = store;
  if (!target?.replaceIps || !settings.anonymizeDays) return 0;
  const p = target.dialect.param;
  const cutoff = Date.now() - settings.anonymizeDays * DAY;
  const { everySite } = target.dialect;
  const range = `${everySite ? `${everySite} AND ` : ""}ts >= ${p("p0", "Int64")} AND ts < ${p("p1", "Int64")}`;
  let from = Number(await db.get("analytics:anonymized")) || 0;
  let changed = 0;
  for (let i = 0; i < ANONYMIZE_WINDOWS && from < cutoff; i++) {
    const next = target.firstIpTs
      ? await target.firstIpTs(from, cutoff)
      : (
          await target.query(
            `SELECT min(ts) AS t FROM events WHERE ${range} AND ip <> ''`,
            { p0: from, p1: cutoff },
          )
        )[0]?.t;
    if (store !== target) return changed;
    const first = Number(next);
    if (next == null || first < from) {
      from = cutoff;
      break;
    }
    from = first;
    const to = Math.min(from + DAY, cutoff);
    const rows = await target.query(
      `SELECT DISTINCT ip FROM events WHERE ${range} AND ip <> ''`,
      { p0: from, p1: to },
    );
    if (store !== target) return changed;
    const pairs = rows
      .map(({ ip }) => [ip, maskIp(ip, "truncate")])
      .filter(([a, b]) => a !== b);
    for (let j = 0; j < pairs.length; j += ANONYMIZE_CHUNK) {
      if (store !== target) return changed;
      await target.replaceIps(pairs.slice(j, j + ANONYMIZE_CHUNK), from, to);
    }
    changed += pairs.length;
    from = to;
    await db.set("analytics:anonymized", String(from));
  }
  await db.set("analytics:anonymized", String(from));
  return changed;
}

export const pruneEvents = () => {
  pruning = Promise.all([
    settings.retentionDays > 0 && store?.prune(settings.retentionDays),
    anonymizeIps(),
  ]).catch((e) => console.warn("[cap] event prune:", e.message));
  return pruning;
};

const flushLater = () => {
  if (flushTimer || !buffer.length || !store) return;
  const now = Date.now();
  flushTimer = later(
    () => {
      flushTimer = null;
      flush();
    },
    Math.max(
      FLUSH_SOON_MS,
      Math.min(FLUSH_MS, flushedAt + FLUSH_MS - now),
      pausedUntil - now,
    ),
  );
};

export async function flush() {
  if (flushing || !buffer.length || !store || Date.now() < pausedUntil)
    return flushing;
  const batch = buffer;
  buffer = [];
  flushedAt = Date.now();
  flushing = (async () => {
    let saved = batch;
    try {
      await store.insert(batch);
      failures = 0;
      lastError = null;
    } catch (e) {
      lastError = e.message;
      console.error("[cap] event insert failed:", e.message);
      failures++;
      const requeue = (rows) => {
        if (buffer.length + rows.length <= BUFFER_MAX)
          buffer = rows.concat(buffer);
        else dropped += rows.length;
      };
      const reachable =
        failures >= SPLIT_AFTER &&
        (await store.ping().then(
          () => true,
          () => false,
        ));
      if (!reachable) return requeue(batch);
      const probes =
        batch.length > 1
          ? [
              batch[0],
              batch[batch.length - 1],
              ...(batch.length > 2
                ? [batch[1 + Math.floor(Math.random() * (batch.length - 2))]]
                : []),
            ]
          : [];
      const proven = [];
      for (const row of probes) {
        try {
          await store.insert([row]);
          proven.push(row);
          break;
        } catch {}
      }
      if (probes.length && !proven.length) {
        pausedUntil =
          Date.now() +
          Math.min(BACKOFF_MAX_MS, 1000 * 2 ** (failures - SPLIT_AFTER));
        console.warn(
          `[cap] The ${store.kind} event store answers but refuses writes, so Cap is holding ${batch.length} events and trying again later.`,
        );
        return requeue(batch);
      }
      failures = 0;
      let attempts =
        SALVAGE_BASE + 4 * Math.ceil(Math.log2(Math.max(2, batch.length)));
      const held = [];
      const salvage = async (rows) => {
        const mid = Math.ceil(rows.length / 2);
        const kept = [];
        for (const part of [rows.slice(0, mid), rows.slice(mid)]) {
          if (!part.length) continue;
          if (attempts <= 0) {
            held.push(...part);
            continue;
          }
          attempts--;
          try {
            await store.insert(part);
            kept.push(...part);
          } catch (err) {
            if (part.length > 1) {
              kept.push(...(await salvage(part)));
              continue;
            }
            dropped++;
            console.warn(
              `[cap] Dropped event ${part[0].id} because the ${store.kind} event store kept rejecting it: ${err.message}`,
            );
          }
        }
        return kept;
      };
      saved = proven.concat(
        await salvage(batch.filter((row) => !proven.includes(row))),
      );
      if (held.length) requeue(held);
    }
    const keys = [...new Set(saved.map((e) => e.site_key))];
    for (const fn of flushListeners) {
      try {
        fn(keys);
      } catch {}
    }
  })().finally(() => {
    flushing = null;
    flushLater();
  });
  return flushing;
}

export function onEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function onFlush(fn) {
  flushListeners.add(fn);
  return () => flushListeners.delete(fn);
}

export function recordEvent(raw, extra) {
  if (
    raw.type === "challenge" &&
    raw.outcome === "pass" &&
    !settings.logChallenges
  )
    return null;
  const event = normalizeEvent({
    ...raw,
    id: raw.id || uuidv7(),
    ts: raw.ts || Date.now(),
    ip: maskIp(raw.ip, settings.ipMode),
  });
  if (!bufferEvents) {
    defer(
      store?.insert([event]).then(
        () => {
          lastError = null;
          for (const fn of flushListeners) fn([event.site_key]);
        },
        (e) => {
          lastError = e.message;
          console.error("[cap] event insert failed:", e.message);
        },
      ),
    );
  } else if (buffer.length >= BUFFER_MAX) {
    dropped++;
  } else {
    buffer.push(event);
    if (buffer.length >= FLUSH_AT) flush();
    else flushLater();
  }
  for (const fn of listeners) {
    try {
      fn(event, extra);
    } catch {}
  }
  return event;
}

export const contextFields = ({ headers, ...fields }) => fields;

export const getQueries = () => queries;
export const getStore = () => store;
export const keepsEvents = () =>
  !!store && !["off", "redis"].includes(store.kind);
export const getSettings = () => settings;

export async function storageStatus() {
  let info = null;
  let healthy = true;
  try {
    info = await store.info();
  } catch (e) {
    healthy = false;
    lastError = e.message;
  }
  return {
    backend: store?.kind ?? BACKEND,
    configured: BACKEND,
    healthy: healthy && !lastError,
    lastError,
    buffered: buffer.length,
    dropped,
    info,
  };
}

export const getPublicSettings = () => ({ ...settings });

export async function updateSettings(patch) {
  const next = {
    retentionDays: patch.retentionDays ?? settings.retentionDays,
    anonymizeDays: patch.anonymizeDays ?? settings.anonymizeDays,
    ipMode: patch.ipMode ?? settings.ipMode,
    logChallenges: patch.logChallenges ?? settings.logChallenges,
  };
  if (next.retentionDays !== settings.retentionDays) {
    await store.setRetention(next.retentionDays).catch(() => {});
  }
  settings = next;
  await db.set("settings:analytics", JSON.stringify(next));
  return { success: true, settings: getPublicSettings() };
}

export async function closeEvents() {
  let attempts = 0;
  while ((buffer.length || flushing) && attempts < 5) {
    if (!flushing) attempts++;
    await flush();
  }
  const closing = store;
  store = null;
  await pruning;
  await closing?.close();
}
