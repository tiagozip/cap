import { Elysia, t } from "elysia";

import { db, hgetall } from "#db";
import { resolveRange } from "./events/analytics.js";
import { ipContext } from "./events/context.js";
import {
  getPublicSettings,
  getQueries,
  getStore,
  recordEvent,
} from "./events/index.js";
import { OLD_SECRET_ERROR } from "./hash-migration.js";
import valkeyRateLimit from "./ratelimit.js";
import { isCurrentHash, verifySecret } from "./secret-hash.js";

const HOUR = 3_600_000;
const DAY = 86_400_000;
const KEEP_DAYS = 731;
const ACTIONS = ["allow", "challenge", "deny", "maze"];
const OUTCOME = {
  allow: "pass",
  challenge: "challenge",
  deny: "block",
  maze: "block",
};
const MAX_EVENTS = 1000;
const MAX_SKEW = 10 * 60_000;

export const gateCountsKey = (siteKey, day) => `gate:counts:${siteKey}:${day}`;

const keepDays = () => getPublicSettings().retentionDays || KEEP_DAYS;

export const gateCountDays = (from, to) => {
  const start = Math.max(
    Math.floor(from / DAY) * DAY,
    Math.floor((Date.now() - keepDays() * DAY) / DAY) * DAY,
  );
  const days = [];
  for (let day = start; day < to; day += DAY) days.push(day);
  return days;
};

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

export async function gateCounts(siteKey, from, to) {
  const out = [];
  const hashes = await Promise.all(
    gateCountDays(from, to).map((day) => hgetall(gateCountsKey(siteKey, day))),
  );
  for (const [field, raw] of hashes.flatMap(Object.entries)) {
    const [hour, action] = field.split("|");
    const h = Number(hour);
    const n = Number(raw);
    if (!Number.isFinite(h) || !Number.isFinite(n) || !ACTIONS.includes(action))
      continue;
    if (h >= Math.floor(from / HOUR) * HOUR && h < to)
      out.push({ hour: h, action, n });
  }
  return out;
}

const GATE_DIMS = ["rule", "path", "country", "asn_org", "browser", "origin"];

export async function gateOverview(
  siteKey,
  { range, from, to, filters = [], q },
) {
  const queries = getQueries();
  const r = resolveRange({ range, from, to });
  const ctx = {
    siteKey,
    from: r.from,
    to: r.to,
    filters: [{ field: "type", neg: false, value: "gate" }, ...filters],
    q,
  };
  const prev = { ...ctx, from: r.from - r.span, to: r.from };
  const counts = !filters.length && !q;
  const [rows, tops, counted, prevRows, prevCounted] = await Promise.all([
    queries.dimensionSeries?.(ctx, "action", r.bucket) ?? [],
    Promise.all(GATE_DIMS.map((dim) => queries.top(ctx, dim, 10))),
    counts ? gateCounts(siteKey, r.from, r.to) : [],
    queries.top(prev, "action", 10),
    counts ? gateCounts(siteKey, prev.from, prev.to) : [],
  ]);
  const previous = { allow: 0, challenge: 0, deny: 0, maze: 0 };
  for (const row of [...prevRows, ...prevCounted]) {
    const action = row.value ?? row.action;
    if (action in previous) previous[action] += row.n;
  }
  const series = new Map();
  for (let b = r.from; b < r.to; b += r.bucket)
    series.set(b, { b, allow: 0, challenge: 0, deny: 0, maze: 0 });
  const totals = { allow: 0, challenge: 0, deny: 0, maze: 0 };
  const add = (t, action, n) => {
    if (!(action in totals)) return;
    totals[action] += n;
    const b = r.from + Math.floor((t - r.from) / r.bucket) * r.bucket;
    const bucket = series.get(b);
    if (bucket) bucket[action] += n;
  };
  for (const row of rows) add(row.b, row.value, row.n);
  for (const row of counted) add(Math.max(row.hour, r.from), row.action, row.n);
  return {
    range: { from: r.from, to: r.to, bucket: r.bucket },
    totals,
    previous,
    series: [...series.values()],
    top: Object.fromEntries(GATE_DIMS.map((d, i) => [d, tops[i]])),
    storage: getStore()?.kind,
  };
}

export const gateEventsServer = new Elysia({
  detail: { tags: ["Gate"] },
})
  .use(valkeyRateLimit({ duration: 10_000, max: 600 }))
  .post(
    "/:siteKey/gate/events",
    async ({ body, params, set }) => {
      const { siteKey } = params;
      const secretHash = await db.hget(`key:${siteKey}`, "secretHash");
      if (!secretHash) {
        set.status = 404;
        return { success: false, error: "Invalid site key or secret" };
      }
      if (!isCurrentHash(secretHash)) {
        set.status = 403;
        return { success: false, error: OLD_SECRET_ERROR };
      }
      if (!verifySecret(body.secret, secretHash)) {
        set.status = 403;
        return { success: false, error: "Invalid site key or secret" };
      }

      const now = Date.now();
      await db.hmset(`key:${siteKey}`, ["gateSeen", String(now)]);
      const stored = !["off", "redis"].includes(getStore()?.kind);
      const counts = new Map();
      const bump = (ts, action, n) => {
        const field = `${Math.floor(ts / HOUR) * HOUR}|${action}`;
        counts.set(field, (counts.get(field) ?? 0) + n);
      };

      for (const [action, n] of Object.entries(body.counts ?? {})) {
        const count = Math.trunc(Number(n));
        if (ACTIONS.includes(action) && count > 0)
          bump(now, action, Math.min(count, 10_000_000));
      }

      const events = (body.events ?? []).slice(0, MAX_EVENTS);
      for (const e of events) {
        const action = String(e?.action ?? "").toLowerCase();
        if (!ACTIONS.includes(action)) continue;
        const ts =
          Number.isFinite(e.ts) && Math.abs(e.ts - now) < MAX_SKEW ? e.ts : now;
        if (!stored) {
          bump(ts, action, 1);
          continue;
        }
        const ua = str(e.ua, 512);
        const lang = str(e.lang, 16);
        recordEvent({
          ...(await ipContext(str(e.ip, 64), ua, lang)),
          site_key: siteKey,
          ts,
          type: "gate",
          outcome: OUTCOME[action],
          action,
          rule: str(e.rule, 64),
          reason: str(e.reason, 64),
          origin: str(e.host, 255),
          path: str(e.path, 255),
        });
      }

      const ttl = String((keepDays() + 1) * 86_400);
      const days = new Set();
      await Promise.all(
        [...counts].map(([field, n]) => {
          const key = gateCountsKey(
            siteKey,
            Math.floor(Number(field.split("|")[0]) / DAY) * DAY,
          );
          days.add(key);
          return db.hincrby(key, field, n);
        }),
      );
      await Promise.all([...days].map((key) => db.send("EXPIRE", [key, ttl])));
      return { success: true, stored: stored ? events.length : 0 };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        events: t.Optional(t.Array(t.Any(), { maxItems: MAX_EVENTS })),
        counts: t.Optional(t.Record(t.String(), t.Number())),
      }),
    },
  );
