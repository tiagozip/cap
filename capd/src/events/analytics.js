import { ipKinds } from "../ipintel.js";
import { getPublicSettings, getQueries, getStore } from "./index.js";
import { summaryOf } from "./queries.js";
import { FILTER_FIELDS, TOP_DIMENSIONS } from "./schema.js";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const RANGES = {
  "1h": [HOUR, MIN],
  "24h": [DAY, 15 * MIN],
  "7d": [7 * DAY, HOUR],
  "30d": [30 * DAY, 6 * HOUR],
  "90d": [90 * DAY, DAY],
  "1y": [365 * DAY, DAY],
};

const BUCKETS = [
  MIN,
  5 * MIN,
  15 * MIN,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  DAY,
  7 * DAY,
];

const MAX_BUCKETS = 2000;

export async function expandRange(siteKey, { range, from, to }) {
  if (range !== "all" || from != null) return { range, from, to };
  const now = Date.now();
  const first = await getQueries().firstEventTs(siteKey);
  return { from: Math.floor((first ?? now - DAY) / DAY) * DAY, to: now + MIN };
}

export function resolveRange({ range = "24h", from, to, bucket: forced } = {}) {
  const now = Date.now();
  const f0 = Math.trunc(Number(from));
  const t0 = Math.trunc(Number(to));
  if (from != null && to && Number.isFinite(f0) && Number.isFinite(t0)) {
    const days = getPublicSettings().retentionDays;
    const f = forced || !days ? f0 : Math.max(f0, now - days * DAY);
    const t = Math.max(f, Math.min(t0, now + MIN));
    const span = Math.max(MIN, t - f);
    let bucket = forced ?? BUCKETS.find((b) => span / b <= 200) ?? 7 * DAY;
    if (span / bucket > MAX_BUCKETS)
      bucket = BUCKETS.find((b) => span / b <= MAX_BUCKETS) ?? 7 * DAY;
    const start = Math.max(
      Math.floor(f / bucket) * bucket,
      Math.floor(t / bucket) * bucket - (MAX_BUCKETS - 1) * bucket,
    );
    return { from: start, to: t, bucket, span: t - start };
  }
  const [span, bucket] = RANGES[range] ?? RANGES["24h"];
  const end = Math.floor(now / bucket) * bucket + bucket;
  const start = end - Math.ceil(span / bucket) * bucket;
  return { from: start, to: end, bucket, span: end - start };
}

export function parseFilters(input) {
  const list = Array.isArray(input) ? input : input ? [input] : [];
  const filters = [];
  for (const raw of list.slice(0, 24)) {
    const s = String(raw);
    const neg = s.startsWith("-");
    const body = neg ? s.slice(1) : s;
    const i = body.indexOf(":");
    if (i < 1) continue;
    const field = body.slice(0, i);
    const value = body.slice(i + 1);
    if (!FILTER_FIELDS.has(field) || !value || value.length > 200) continue;
    filters.push({ field, neg, value });
  }
  return filters;
}

const emptyBucket = (b) => ({
  b,
  challenges: 0,
  solved: 0,
  failed: 0,
  blocked: 0,
  limited: 0,
  verified: 0,
  flagged: 0,
  passed: 0,
  rejected: 0,
  challenged: 0,
  avg_solve: 0,
  solve_sum: 0,
  solve_n: 0,
});

const sorted = (buckets) =>
  [...buckets.values()]
    .sort((a, b) => a.b - b.b)
    .map(({ solve_sum, solve_n, ...b }) => b);

const addRow = (buckets, row, b = row.b) => {
  const bucket = buckets.get(b) ?? buckets.set(b, emptyBucket(b)).get(b);
  if (row.outcome === "block") bucket.blocked += row.n;
  else if (row.outcome === "limit") bucket.limited += row.n;
  else if (row.type === "challenge" && row.outcome === "pass")
    bucket.challenges += row.n;
  else if (row.type === "redeem" && row.outcome === "pass")
    bucket.solved += row.n;
  else if (row.type === "redeem" && row.outcome === "fail")
    bucket.failed += row.n;
  else if (row.type === "siteverify" && row.outcome === "pass")
    bucket.verified += row.n;
  if (row.outcome === "pass") bucket.passed += row.n;
  if (row.outcome === "fail") bucket.rejected += row.n;
  if (row.outcome === "challenge") bucket.challenged += row.n;
  bucket.flagged += row.flagged;
  if (row.solve_n) {
    bucket.solve_sum += row.solve_sum;
    bucket.solve_n += row.solve_n;
    bucket.avg_solve = Math.round(bucket.solve_sum / bucket.solve_n);
  }
};

export async function overview(
  siteKey,
  { range, from, to, bucket, filters = [], q, compare = true } = {},
) {
  const queries = getQueries();
  const r = resolveRange({ range, from, to, bucket });
  const ctx = { siteKey, from: r.from, to: r.to, filters, q };
  const prevCtx = { ...ctx, from: r.from - r.span, to: r.from };

  const period = async (span) => {
    if (queries.period) return queries.period(span, r.bucket);
    const [summary, rows] = await Promise.all([
      queries.summary(span),
      queries.series(span, r.bucket),
    ]);
    return { summary, rows };
  };
  const first = filters.length || q ? null : queries.firstEventTs(siteKey);
  const before = async () =>
    !compare || (await first) >= r.from
      ? { summary: summaryOf([]), rows: [] }
      : period(prevCtx);

  const [{ summary, rows }, { summary: previous, rows: prevRows }, firstTs] =
    await Promise.all([period(ctx), before(), first]);

  const buckets = new Map();
  const prevBuckets = new Map();
  for (let b = r.from; b < r.to; b += r.bucket) {
    buckets.set(b, emptyBucket(b));
    prevBuckets.set(b, emptyBucket(b));
  }
  for (const row of rows) addRow(buckets, row);
  const prevFrom = r.from - r.span;
  const shifted = (t) =>
    r.from + Math.floor((t - prevFrom) / r.bucket) * r.bucket;
  for (const row of prevRows) {
    const b = shifted(row.b);
    if (b >= r.from && b < r.to) addRow(prevBuckets, row, b);
  }

  let legacy = false;
  if (!filters.length && !q) {
    const cutoff = firstTs ?? r.to;
    if (cutoff > r.from) {
      const roll = await queries.rollups(
        siteKey,
        r.from - r.span,
        Math.min(cutoff, r.to),
      );
      for (const row of roll) {
        if (row.hour >= cutoff) continue;
        if (row.hour >= r.from) {
          legacy = true;
          const b =
            Math.floor((row.hour - r.from) / r.bucket) * r.bucket + r.from;
          const bucket = buckets.get(b);
          if (!bucket) continue;
          bucket.solved += row.verified;
          bucket.passed += row.verified;
          bucket.rejected += row.failed;
          bucket.failed += row.failed;
          bucket.limited += row.ratelimited;
          summary.solved += row.verified;
          summary.passed = (summary.passed ?? 0) + row.verified;
          summary.rejected = (summary.rejected ?? 0) + row.failed;
          summary.failed += row.failed;
          summary.limited += row.ratelimited;
        } else {
          previous.solved += row.verified;
          previous.passed = (previous.passed ?? 0) + row.verified;
          previous.rejected = (previous.rejected ?? 0) + row.failed;
          previous.failed += row.failed;
          previous.limited += row.ratelimited;
          const bucket = prevBuckets.get(shifted(row.hour));
          if (!bucket) continue;
          bucket.solved += row.verified;
          bucket.passed += row.verified;
          bucket.rejected += row.failed;
          bucket.failed += row.failed;
          bucket.limited += row.ratelimited;
        }
      }
    }
  }

  return {
    range: { from: r.from, to: r.to, bucket: r.bucket },
    summary,
    previous,
    series: sorted(buckets),
    ...(compare && { previousSeries: sorted(prevBuckets) }),
    legacy,
    storage: getStore()?.kind,
  };
}

const TOGETHER = new Set([
  "country",
  "asn_org",
  "agent",
  "reason",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "action",
  "rule",
  "verdict",
]);

export async function topDimensions(
  siteKey,
  { range, from, to, filters = [], q, dims, limit = 10 } = {},
) {
  const queries = getQueries();
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey, from: r.from, to: r.to, filters, q };
  const wanted = (dims ?? []).filter((d) => TOP_DIMENSIONS.has(d)).slice(0, 16);
  const most = Math.min(100, Math.max(1, Math.floor(limit) || 10));
  const shared = wanted.filter((d) => TOGETHER.has(d));
  const together = shared.length > 1 ? queries.tops?.(ctx, shared, most) : null;
  const results = await Promise.all(
    wanted.map(async (d) =>
      together && shared.includes(d)
        ? ((await together)?.[d] ?? queries.top(ctx, d, most))
        : queries.top(ctx, d, most),
    ),
  );
  return Object.fromEntries(wanted.map((d, i) => [d, results[i]]));
}

export async function accountOverview(
  siteKey,
  { range, from, to, filters = [], q } = {},
) {
  const queries = getQueries();
  if (!queries.accounts) return null;
  const r = resolveRange({ range, from, to });
  return {
    range: { from: r.from, to: r.to, bucket: r.bucket },
    ...(await queries.accounts(
      { siteKey, from: r.from, to: r.to, filters, q },
      r.bucket,
    )),
  };
}

export async function insights(
  siteKey,
  { range, from, to, filters = [], q, only } = {},
) {
  const queries = getQueries();
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey, from: r.from, to: r.to, filters, q };
  const hourly = (rows) => {
    const byHour = new Map();
    for (const row of rows) {
      const h = byHour.get(row.b) ?? { b: row.b, n: 0, bad: 0 };
      h.n += row.n;
      h.bad += row.flagged + (row.outcome === "block" ? row.n : 0);
      byHour.set(row.b, h);
    }
    return [...byHour.values()];
  };
  if (only === "hours")
    return {
      range: { from: r.from, to: r.to },
      hours: hourly(await queries.series(ctx, HOUR)),
    };
  if (only === "solve")
    return {
      range: { from: r.from, to: r.to },
      solve: {
        size: 50,
        rows: await queries.distribution(ctx, "solve_ms", 1 / 50, 60_000),
      },
    };
  const prevCtx = { ...ctx, from: r.from - r.span, to: r.from };
  const [scores, solve, rows, previousFlow, shared, countries, previous] =
    await Promise.all([
      queries.distribution(ctx, "score", 100, 1),
      queries.distribution(ctx, "solve_ms", 1 / 50, 60_000),
      queries.series(ctx, HOUR),
      queries.flow(prevCtx),
      queries.sharedClients(ctx),
      queries.top(ctx, "country", 250),
      queries.top(prevCtx, "country", 250),
    ]);
  const flows = new Map();
  for (const { type, outcome, n } of rows) {
    const key = `${type}:${outcome}`;
    const flow = flows.get(key) ?? { type, outcome, n: 0 };
    flow.n += n;
    flows.set(key, flow);
  }
  return {
    range: { from: r.from, to: r.to },
    scores,
    solve: { size: 50, rows: solve },
    hours: hourly(rows),
    flow: [...flows.values()],
    previousFlow,
    shared,
    countries: { current: countries, previous },
  };
}

export async function listEvents(
  siteKey,
  { range, from, to, filters = [], q, cursor, limit = 50 } = {},
) {
  const r = resolveRange({ range, from, to });
  let c = null;
  if (cursor) {
    const i = cursor.indexOf(".");
    c = { ts: Number(cursor.slice(0, i)), id: cursor.slice(i + 1) };
    if (!Number.isFinite(c.ts)) c = null;
  }
  return getQueries().list(
    { siteKey, from: r.from, to: r.to, filters, q },
    { cursor: c, limit: Math.min(200, Math.max(1, Math.floor(limit) || 50)) },
  );
}

const SAMPLE_WINDOWS = 12;
const SAMPLE_BATCH = 4;
const SAMPLE_SIZE = 100;

export async function sampleEvents(siteKey, { range, from, to, filters, q }) {
  const r = resolveRange({ range, from, to });
  const span = (r.to - r.from) / SAMPLE_WINDOWS;
  const windows = [];
  while (windows.length < SAMPLE_WINDOWS) {
    const starts = Array.from(
      { length: SAMPLE_BATCH },
      (_, i) => r.from + (windows.length + i) * span,
    );
    windows.push(
      ...(await Promise.all(
        starts.map(async (start) => {
          const queries = getQueries();
          const ctx = {
            siteKey,
            from: Math.round(start),
            to: Math.round(start + span),
            filters,
            q,
          };
          const { events } = await queries.list(ctx, { limit: SAMPLE_SIZE });
          return {
            total:
              events.length < SAMPLE_SIZE
                ? events.length
                : await queries.exploreCount(ctx),
            events,
          };
        }),
      )),
    );
  }
  return { from: r.from, to: r.to, windows };
}

const CHALLENGE_WINDOW = 15 * 60_000;

export async function eventDetail(siteKey, id) {
  const queries = getQueries();
  const event = await queries.get(siteKey, id);
  if (!event) return null;
  const window = { siteKey, from: event.ts - DAY, to: event.ts + DAY };
  const [sameIp, sameVisitor, chain, issued] = await Promise.all([
    event.ip
      ? queries.list(
          { ...window, filters: [{ field: "ip", value: event.ip }] },
          { limit: 25 },
        )
      : { events: [] },
    event.fp
      ? queries.summary({
          ...window,
          filters: [{ field: "fp", value: event.fp }],
        })
      : null,
    event.token_id
      ? queries.list(
          { siteKey, filters: [{ field: "token_id", value: event.token_id }] },
          { limit: 10 },
        )
      : { events: [] },
    event.type === "redeem" && event.ip
      ? queries.list(
          {
            siteKey,
            from: event.ts - CHALLENGE_WINDOW,
            to: event.ts + 1,
            filters: [
              { field: "ip", value: event.ip },
              { field: "type", value: "challenge" },
            ],
          },
          { limit: 10 },
        )
      : { events: [] },
  ]);
  const challenge =
    issued.events.find(
      (e) => e.outcome === "pass" && e.fp === event.fp && e.ts <= event.ts,
    ) ?? null;
  return {
    event,
    ipKinds: event.ip ? ipKinds(event) : [],
    related: {
      ip: sameIp.events.filter((e) => e.id !== event.id),
      visitor: sameVisitor,
      chain: chain.events.filter((e) => e.id !== event.id),
      challenge,
    },
  };
}

const LEGACY_DURATIONS = {
  today: () => {
    const start = Math.floor(Date.now() / DAY) * DAY;
    return {
      from: start,
      to: Math.floor(Date.now() / HOUR) * HOUR + HOUR,
      bucket: HOUR,
      prev: true,
    };
  },
  yesterday: () => {
    const start = Math.floor(Date.now() / DAY) * DAY - DAY;
    return { from: start, to: start + DAY, bucket: HOUR, prev: true };
  },
  last7days: () => ({
    from: Math.floor(Date.now() / DAY) * DAY - 6 * DAY,
    to: Math.floor(Date.now() / DAY) * DAY + DAY,
    bucket: DAY,
    prev: true,
  }),
  last28days: () => ({
    from: Math.floor(Date.now() / DAY) * DAY - 27 * DAY,
    to: Math.floor(Date.now() / DAY) * DAY + DAY,
    bucket: DAY,
    prev: true,
  }),
  last91days: () => ({
    from: Math.floor(Date.now() / DAY) * DAY - 90 * DAY,
    to: Math.floor(Date.now() / DAY) * DAY + DAY,
    bucket: DAY,
    prev: true,
  }),
  alltime: () => ({
    from: 0,
    to: Math.floor(Date.now() / DAY) * DAY + DAY,
    bucket: DAY,
    prev: false,
  }),
};

export async function legacyKeyStats(siteKey, chartDuration = "today") {
  const spec = (LEGACY_DURATIONS[chartDuration] ?? LEGACY_DURATIONS.today)();
  let from = spec.from;
  if (chartDuration === "alltime") {
    const queries = getQueries();
    const [first, roll] = await Promise.all([
      queries.firstEventTs(siteKey),
      queries.rollups(siteKey, 0, Date.now()),
    ]);
    const earliest = Math.min(first ?? Date.now(), ...roll.map((r) => r.hour));
    from = Math.floor(earliest / DAY) * DAY;
  }
  const o = await overview(siteKey, {
    from,
    to: spec.to,
    bucket: spec.bucket,
    compare: spec.prev,
  });
  const series = new Map();
  for (const s of o.series) {
    const b = Math.floor(s.b / spec.bucket) * spec.bucket;
    const cur = series.get(b) ?? { solved: 0, failed: 0, limited: 0 };
    cur.solved += s.solved;
    cur.failed += s.failed;
    cur.limited += s.limited;
    series.set(b, cur);
  }
  const data = [];
  for (
    let b = Math.floor(from / spec.bucket) * spec.bucket;
    b < spec.to;
    b += spec.bucket
  ) {
    const v = series.get(b) ?? { solved: 0, failed: 0, limited: 0 };
    data.push({
      bucket: b / 1000,
      challenges: v.solved + v.failed,
      verified: v.solved,
      failed: v.failed,
      rateLimited: v.limited,
    });
  }
  const shape = (s) => ({
    challenges: s.solved + s.failed,
    verified: s.solved,
    failed: s.failed,
    avgLatency: s.avg_solve,
    rateLimited: s.limited,
  });
  return {
    stats: shape(o.summary),
    prevStats: spec.prev ? shape(o.previous) : null,
    chartData: {
      duration: chartDuration,
      bucketSize: spec.bucket / 1000,
      data,
    },
  };
}

export async function legacyGeoStats(siteKey, chartDuration) {
  const spec =
    chartDuration && chartDuration !== "alltime"
      ? LEGACY_DURATIONS[chartDuration]?.()
      : null;
  const top = await topDimensions(siteKey, {
    from: spec?.from ?? 0,
    to: spec?.to ?? Date.now() + MIN,
    filters: [{ field: "type", value: "challenge" }],
    dims: ["country", "asn_org", "platform", "os"],
    limit: 100,
  });
  const shape = (rows, key = "name") =>
    rows.map((r) => ({ [key]: r.value, count: r.n }));
  const sum = (rows) => rows.reduce((s, r) => s + r.n, 0);
  return {
    countries: shape(top.country, "code"),
    totalCountry: sum(top.country),
    asns: top.asn_org.map((r) => ({
      name:
        r.label && r.value !== `AS${r.label}`
          ? `AS${r.label} ${r.value}`
          : r.value,
      count: r.n,
    })),
    totalAsn: sum(top.asn_org),
    platforms: shape(top.platform),
    totalPlatform: sum(top.platform),
    oses: shape(top.os),
    totalOs: sum(top.os),
    ...(chartDuration && { range: chartDuration }),
  };
}

export async function reliance() {
  const now = Date.now();
  try {
    return await getQueries().reliance({ from: now - 30 * DAY, to: now + MIN });
  } catch {
    return { sites: 0, users: 0, logins: 0, solves: 0 };
  }
}

export async function solvesByKey(siteKeys) {
  if (!siteKeys.length) return {};
  const now = Date.now();
  const [current, previous] = await Promise.all(
    [
      { from: now - DAY, to: now + MIN },
      { from: now - 2 * DAY, to: now - DAY },
    ].map(
      async (window) =>
        new Map(
          (await getQueries().bySite(window)).map((r) => [
            r.site_key,
            r.solved,
          ]),
        ),
    ),
  );
  return Object.fromEntries(
    siteKeys.map((sk) => [
      sk,
      { current: current.get(sk) ?? 0, previous: previous.get(sk) ?? 0 },
    ]),
  );
}
