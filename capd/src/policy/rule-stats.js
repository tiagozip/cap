import { resolveRange } from "../events/analytics.js";
import { getPublicSettings, getStore } from "../events/index.js";
import { Params, READ_LIMITS } from "../events/queries.js";
import { siteKeyIn } from "../events/schema.js";
import { getRules } from "./rules.js";

const RETURN_SPAN = 7 * 86_400_000;

async function returnedVisitors(siteKey, { from, to }) {
  const store = getStore();
  if (!store?.dialect || getPublicSettings().ipMode !== "full") return null;
  const start = Math.max(from, to - RETURN_SPAN);
  const ps = new Params(store.dialect);
  const inRange = () =>
    `${siteKeyIn(ps, siteKey)} AND ts >= ${ps.add(start, "Int64")} AND ts < ${ps.add(to, "Int64")}`;
  const rows = await store.query(
    `WITH stopped AS ${store.dialect.once} (
        SELECT rule AS r, ip AS sip, ua AS sua, min(ts) AS first_ts FROM events
        WHERE ${inRange()} AND type IN ('challenge', 'redeem') AND outcome = 'block' AND rule != '' AND ip != '' AND ua != ''
        GROUP BY rule, ip, ua
      )
      SELECT s.r AS r, count(*) AS visitors, sum(CASE WHEN p.last_ts > s.first_ts THEN 1 ELSE 0 END) AS verified
      FROM stopped AS s
      LEFT JOIN (SELECT ip AS pip, ua AS pua, max(ts) AS last_ts FROM events
        WHERE ${inRange()} AND type = 'redeem' AND outcome = 'pass' AND token_id != ''
        AND ip IN (SELECT sip FROM stopped)
        AND token_id IN (SELECT token_id FROM events WHERE ${inRange()} AND type = 'siteverify' AND outcome = 'pass')
        GROUP BY ip, ua) AS p
      ON s.sip = p.pip AND s.sua = p.pua
      GROUP BY s.r`,
    ps.values,
    READ_LIMITS,
  );
  return {
    from: start,
    rules: new Map(
      rows.map((row) => [
        row.r,
        { visitors: Number(row.visitors), verified: Number(row.verified) },
      ]),
    ),
  };
}

const emptyStats = (buckets) => ({
  hits: 0,
  previous: 0,
  outcomes: { pass: 0, fail: 0, block: 0, limit: 0 },
  ips: 0,
  visitors: 0,
  first: null,
  last: null,
  series: Array(buckets).fill(0),
});

async function ruleActivity(siteKey, { from, to, bucket }) {
  const store = getStore();
  const found = {
    current: { rule: new Map(), flag: new Map() },
    previous: { rule: new Map(), flag: new Map() },
    totals: { rule: new Map(), flag: new Map() },
  };
  if (!store?.dialect) return found;
  const d = store.dialect;
  const ps = new Params(d);
  const start = ps.add(from, "Int64");
  const where = `${siteKeyIn(ps, siteKey)} AND ts >= ${ps.add(from - (to - from), "Int64")} AND ts < ${ps.add(to, "Int64")} AND type != 'gate'`;
  const isRule = (v) => `${v} LIKE 'rule:%'`;
  const distinct = (col) =>
    `count(DISTINCT CASE WHEN ${col} != '' THEN ${col} END)`;
  const rows = await store.query(
    `WITH seen AS ${d.once} (
        SELECT 'rule' AS source, rule AS v, ts, outcome, ip, fp FROM events WHERE ${where} AND rule != ''
        UNION ALL
        SELECT 'flag' AS source, v, ts, outcome, ip, fp FROM (
          SELECT ${d.explodeSelect} AS v, ts, outcome, ip, fp FROM ${d.explode(`WHERE ${where}`, isRule)}
        ) AS flagged WHERE ${isRule("v")}
      )
      SELECT source, v, CASE WHEN ts < ${start} THEN -1 ELSE ${d.bucket(ps.add(bucket, "Int64"))} END AS b, outcome, count(*) AS n,
        0 AS ips, 0 AS visitors, 0 AS first_ts, 0 AS last_ts
      FROM seen GROUP BY source, v, b, outcome
      UNION ALL
      SELECT source, v, 0 AS b, '' AS outcome, 0 AS n,
        ${distinct("ip")} AS ips, ${distinct("fp")} AS visitors, min(ts) AS first_ts, max(ts) AS last_ts
      FROM seen WHERE ts >= ${start} GROUP BY source, v`,
    ps.values,
    READ_LIMITS,
  );
  for (const row of rows) {
    const id = row.source === "flag" ? row.v.slice(5) : row.v;
    if (!Number(row.n)) {
      found.totals[row.source].set(id, {
        ips: Number(row.ips),
        visitors: Number(row.visitors),
        first: Number(row.first_ts),
        last: Number(row.last_ts),
      });
      continue;
    }
    const b = Number(row.b);
    const series = found[b < 0 ? "previous" : "current"][row.source];
    if (!series.has(id)) series.set(id, []);
    series.get(id).push({ b, outcome: row.outcome, n: Number(row.n) });
  }
  return found;
}

const sourceOf = (action, { rule, flag }, id) =>
  action === "flag" || (!action && !rule.has(id) && flag.has(id))
    ? "flag"
    : "rule";

export async function ruleStats(siteKey, { range } = {}) {
  const r = resolveRange({ range: range ?? "24h" });
  const span = r.to - r.from;
  const rules = await getRules(siteKey);
  const [{ current, previous, totals }, returned] = await Promise.all([
    ruleActivity(siteKey, r),
    span >= RETURN_SPAN && rules.some((rule) => rule.action === "block")
      ? returnedVisitors(siteKey, r).catch((e) => {
          console.warn("[cap] rule stats:", e.message);
          return null;
        })
      : null,
  ]);
  const actions = new Map(rules.map((rule) => [rule.id, rule.action]));
  const ids = new Set([
    ...actions.keys(),
    ...current.rule.keys(),
    ...current.flag.keys(),
  ]);
  const buckets = Math.ceil(span / r.bucket);
  const out = {};
  for (const id of ids) {
    const action = actions.get(id);
    const stats = emptyStats(buckets);
    const source = sourceOf(action, current, id);
    for (const row of current[source].get(id) ?? []) {
      stats.hits += row.n;
      if (stats.outcomes[row.outcome] != null)
        stats.outcomes[row.outcome] += row.n;
      const i = Math.floor((row.b - r.from) / r.bucket);
      if (i >= 0 && i < buckets) stats.series[i] += row.n;
    }
    Object.assign(stats, totals[source].get(id));
    const before = sourceOf(action, previous, id);
    for (const row of previous[before].get(id) ?? []) stats.previous += row.n;
    if (!action) stats.removed = true;
    if (action === "block" && returned)
      stats.returned = {
        from: returned.from,
        ...(returned.rules.get(id) ?? { visitors: 0, verified: 0 }),
      };
    out[id] = stats;
  }
  return {
    range: { from: r.from, to: r.to, bucket: r.bucket },
    rules: out,
  };
}
