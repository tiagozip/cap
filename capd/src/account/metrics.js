import { db, hgetall } from "#db";
import { labels } from "./profiles.js";

export const METRIC_FIELDS = {
  account: "User",
  fp: "Device",
  ip: "IP",
  asn: "Network",
  country: "Country",
  email_domain: "Email domain",
};

export const WINDOWS = {
  "5m": { label: "5 minutes", size: 30_000, buckets: 10 },
  "1h": { label: "1 hour", size: 300_000, buckets: 12 },
  "24h": { label: "24 hours", size: 3_600_000, buckets: 24 },
  "7d": { label: "7 days", size: 43_200_000, buckets: 14 },
};

export const PRESETS = [
  {
    id: "failed_logins_per_ip_1h",
    name: "Failed logins per IP in 1 hour",
    count: "events",
    per: "ip",
    event: "login:failed",
    window: "1h",
  },
  {
    id: "users_per_device_24h",
    name: "Users per device in 24 hours",
    count: "distinct",
    of: "account",
    per: "fp",
    window: "24h",
  },
  {
    id: "users_per_ip_1h",
    name: "Users per IP in 1 hour",
    count: "distinct",
    of: "account",
    per: "ip",
    window: "1h",
  },
  {
    id: "countries_per_user_7d",
    name: "Countries per user in 7 days",
    count: "distinct",
    of: "country",
    per: "account",
    window: "7d",
  },
  {
    id: "signups_per_email_domain_1h",
    name: "Signups per email domain in 1 hour",
    count: "events",
    per: "email_domain",
    event: "signup:attempt",
    window: "1h",
  },
  {
    id: "password_resets_per_user_1h",
    name: "Password resets per user in 1 hour",
    count: "events",
    per: "account",
    event: "password_reset_request:attempt",
    window: "1h",
  },
].map((m) => ({ ...m, rev: "p", builtin: true }));

const MAX_CUSTOM = 20;
const MEMBER_CAP = 5_000;
const EXACT_MAX = 16;
const SPILLED = "";
const CANDIDATES = 100;
const CACHE_TTL = 5_000;
const ID = /^[a-z0-9_]{1,48}$/;
const EVENT = /^[a-z_]{1,40}(?::[a-z0-9_.-]{1,40}){0,3}$/;

const cache = new Map();

export async function getMetrics(sk) {
  const hit = cache.get(sk);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.metrics;
  const raw = await db.get(`metrics:${sk}`);
  let custom = [];
  try {
    custom = JSON.parse(raw || "[]");
  } catch {}
  const metrics = [...PRESETS, ...custom];
  cache.set(sk, { metrics, ts: Date.now() });
  return metrics;
}

export async function saveCustomMetrics(sk, custom) {
  await db.set(`metrics:${sk}`, JSON.stringify(custom));
  cache.delete(sk);
}

export function validateMetric(input, taken = new Set(), id = null) {
  const name = String(input?.name ?? "")
    .trim()
    .slice(0, 80);
  if (!name) return { error: "The metric needs a name" };
  if (!["events", "distinct"].includes(input.count))
    return { error: "count must be events or distinct" };
  const fields = Object.keys(METRIC_FIELDS).join(", ");
  if (!METRIC_FIELDS[input.per])
    return { error: `per must be one of ${fields}` };
  const distinct = input.count === "distinct";
  if (distinct && !METRIC_FIELDS[input.of])
    return { error: `A distinct metric needs of, one of ${fields}` };
  if (distinct && input.of === input.per)
    return { error: "of and per must be different fields" };
  if (!WINDOWS[input.window])
    return {
      error: `window must be one of ${Object.keys(WINDOWS).join(", ")}`,
    };
  const event = String(input.event ?? "")
    .trim()
    .toLowerCase();
  if (event && !EVENT.test(event))
    return {
      error: "event is an account action such as login:failed or signup",
    };
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "metric";
  let next = id ?? base;
  for (let n = 2; !id && taken.has(next); n++) next = `${base}_${n}`;
  if (!ID.test(next)) return { error: "The metric id isn't valid" };
  return {
    metric: {
      id: next,
      name,
      count: input.count,
      ...(distinct && { of: input.of }),
      per: input.per,
      ...(event && { event }),
      window: input.window,
      rev: Date.now().toString(36),
    },
  };
}

export const sameDefinition = (a, b) =>
  ["count", "of", "per", "event", "window"].every((k) => a[k] === b[k]);

export const tooMany = (custom) => custom.length >= MAX_CUSTOM;

const baseOf = (sk, m) => `${sk}:${m.id}:${m.rev}`;

const bucketsOf = (m, now) => {
  const w = WINDOWS[m.window];
  const current = Math.floor(now / w.size);
  return {
    current,
    ttl: String(Math.ceil((w.size * (w.buckets + 1)) / 1000)),
    all: Array.from({ length: w.buckets }, (_, i) => current - i),
  };
};

const seenKey = (base, member) => `ms:${base}:${member}`;
const hllKey = (base, bucket, member) => `mh:${base}:${bucket}:${member}`;

const hllValue = async (base, member, all) =>
  Number(
    await db.send(
      "PFCOUNT",
      all.map((b) => hllKey(base, b, member)),
    ),
  ) || 0;

async function distinctValue(base, member, all) {
  const seen = await hgetall(seenKey(base, member));
  const last = Object.values(seen);
  if (!last.length || SPILLED in seen) return hllValue(base, member, all);
  return last.filter((b) => Number(b) >= all.at(-1)).length;
}

async function spill(base, member, seen, ttl) {
  const buckets = Map.groupBy(Object.keys(seen), (of) => seen[of]);
  await Promise.all(
    [...buckets].flatMap(([bucket, values]) => {
      const hll = hllKey(base, bucket, member);
      return [
        db.send("PFADD", [hll, ...values]),
        db.send("EXPIRE", [hll, ttl]),
      ];
    }),
  );
  await db.send("HSET", [seenKey(base, member), SPILLED, "1"]);
}

async function windowValue(sk, m, member, now) {
  const base = baseOf(sk, m);
  const { all } = bucketsOf(m, now);
  if (m.count === "distinct") return distinctValue(base, member, all);
  const scores = await Promise.all(
    all.map((b) => db.send("ZSCORE", [`mt:${base}:${b}`, member])),
  );
  return scores.reduce((a, s) => a + (Number(s) || 0), 0);
}

async function record(sk, m, member, of, now) {
  const base = baseOf(sk, m);
  const { current, ttl } = bucketsOf(m, now);
  const top = `mt:${base}:${current}`;
  if (m.count === "events") {
    if (Number(await db.send("ZINCRBY", [top, "1", member])) > 1) return null;
    const [size] = await Promise.all([
      db.send("ZCARD", [top]),
      db.send("EXPIRE", [top, ttl]),
    ]);
    if (Number(size) <= MEMBER_CAP) return null;
    const popped = pairsOf(
      await db.send("ZPOPMIN", [top, String(Number(size) - MEMBER_CAP + 1)]),
    );
    const [back, score] =
      popped.find(([name]) => name === member) ?? popped.at(-1) ?? [];
    if (back != null) await db.send("ZINCRBY", [top, String(score), back]);
    return null;
  }
  const trim = async (size) => {
    if (Number(size) >= MEMBER_CAP)
      await db.send("ZPOPMIN", [top, String(Number(size) - MEMBER_CAP + 1)]);
  };
  const key = seenKey(base, member);
  const [listed, [last, spilled]] = await Promise.all([
    db.send("ZSCORE", [top, member]),
    db.send("HMGET", [key, String(of), SPILLED]),
  ]);
  const count = async () => {
    if (spilled == null) {
      if (Number(last) === current && listed != null) return null;
      const [, , seen] = await Promise.all([
        db.send("HSET", [key, String(of), String(current)]),
        db.send("EXPIRE", [key, ttl]),
        hgetall(key),
      ]);
      if (!(SPILLED in seen)) {
        const last = Object.values(seen);
        const { all } = bucketsOf(m, now);
        const earlier =
          last.length === 1 ? await hllValue(base, member, all) : 0;
        if (last.length <= EXACT_MAX && !earlier)
          return last.filter((b) => Number(b) >= all.at(-1)).length;
        await spill(base, member, seen, ttl);
        return hllValue(base, member, all);
      }
    }
    const hll = hllKey(base, current, member);
    const changed = await db.send("PFADD", [hll, String(of)]);
    if (!Number(changed) && listed != null) return null;
    const [value] = await Promise.all([
      hllValue(base, member, bucketsOf(m, now).all),
      db.send("EXPIRE", [hll, ttl]),
      db.send("EXPIRE", [key, ttl]),
    ]);
    return value;
  };
  const [value] = await Promise.all([
    count(),
    listed == null && db.send("ZCARD", [top]).then(trim),
  ]);
  if (value == null) return null;
  await Promise.all([
    db.send("ZADD", [top, "GT", String(value), member]),
    listed == null && db.send("EXPIRE", [top, ttl]),
  ]);
  return value;
}

const present = (v) => v != null && v !== "";

export function metricFields(identity, ctx) {
  return {
    account: identity?.account?.slice(0, 16) ?? null,
    fp: ctx?.fp ?? null,
    ip: ctx?.ip ?? null,
    asn: ctx?.asn ? String(ctx.asn) : null,
    country: ctx?.country ?? null,
    email_domain: identity?.email?.domain ?? null,
  };
}

export const actionMatches = (m, action) =>
  !m.event || action === m.event || action.startsWith(`${m.event}:`);

export async function trackMetrics(
  sk,
  action,
  fields,
  needed,
  now = Date.now(),
) {
  const metrics = await getMetrics(sk);
  const values = {};
  await Promise.all(
    metrics.map(async (m) => {
      if (!present(fields[m.per])) return;
      const member = String(fields[m.per]);
      const of = m.count === "distinct" ? fields[m.of] : true;
      const counted = actionMatches(m, action) && present(of);
      const wanted = needed?.has(m.id);
      if (!counted && !wanted) return;
      const known = counted ? await record(sk, m, member, of, now) : null;
      if (wanted)
        values[m.id] = known ?? (await windowValue(sk, m, member, now));
    }),
  );
  return values;
}

const pairsOf = (reply) =>
  Array.isArray(reply?.[0])
    ? reply
    : Array.from({ length: (reply?.length ?? 0) / 2 }, (_, i) => [
        reply[i * 2],
        reply[i * 2 + 1],
      ]);

async function eventCounts(base, members, buckets) {
  if (!members.length) return [];
  const scores = await Promise.all(
    buckets.map((b) => db.send("ZMSCORE", [`mt:${base}:${b}`, ...members])),
  );
  return members.map((_, i) =>
    scores.reduce((sum, bucket) => sum + (Number(bucket[i]) || 0), 0),
  );
}

export async function topValues(sk, m, limit = 10, now = Date.now()) {
  const base = baseOf(sk, m);
  const { all } = bucketsOf(m, now);
  const [replies, sizes] = await Promise.all([
    Promise.all(
      all.map((b) =>
        db.send("ZREVRANGE", [
          `mt:${base}:${b}`,
          "0",
          String(CANDIDATES - 1),
          "WITHSCORES",
        ]),
      ),
    ),
    Promise.all(all.map((b) => db.send("ZCARD", [`mt:${base}:${b}`]))),
  ]);
  const rough = new Map();
  for (const [member, score] of replies.flatMap(pairsOf))
    rough.set(
      member,
      m.count === "distinct"
        ? Math.max(rough.get(member) ?? 0, Number(score) || 0)
        : (rough.get(member) ?? 0) + (Number(score) || 0),
    );
  const candidates = [...rough]
    .sort((a, b) => b[1] - a[1])
    .slice(0, CANDIDATES)
    .map(([member]) => member);
  const counts =
    m.count === "distinct"
      ? await Promise.all(candidates.map((c) => distinctValue(base, c, all)))
      : await eventCounts(
          base,
          candidates,
          all.filter((_, i) => Number(sizes[i])),
        );
  const top = candidates
    .map((value, i) => ({ value, count: counts[i] }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
  const names =
    m.per === "account"
      ? await labels(
          sk,
          top.map((r) => r.value),
        )
      : {};
  return {
    values: top.map((r) => ({
      ...r,
      ...(names[r.value] && { label: names[r.value] }),
    })),
    saturated: sizes.some((n) => Number(n) >= MEMBER_CAP),
  };
}

export const metricFlags = (values, ids) =>
  [...new Set(ids)]
    .filter((id) => values?.[id] != null)
    .map((id) => `metric:${id}=${values[id]}`);
