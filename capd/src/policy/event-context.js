import { scopeOf } from "../account/scope.js";
import { getPublicSettings, getQueries } from "../events/index.js";
import { matchList, projectLists } from "./lists.js";
import { eventContext } from "./preview.js";
import { getRules, ruleHits } from "./rules.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RECENT = 50;
const CHART_DAYS = 30;

const pick = (s) =>
  s && {
    total: s.total,
    blocked: s.blocked,
    limited: s.limited,
    failed: s.failed,
    solved: s.solved,
    flagged: s.flagged,
    ips: s.ips,
    visitors: s.clients,
    avgSolve: s.avg_solve || null,
  };

async function footprint(queries, siteKey, from, to, field, value) {
  if (value == null || value === "") return null;
  const ctx = { siteKey, from, to, filters: [{ field, value: String(value) }] };
  const [summary, bounds] = await Promise.all([
    queries.summary(ctx),
    queries.bounds(ctx),
  ]);
  if (!summary.total) return null;
  return { ...pick(summary), first: bounds.first, last: bounds.last };
}

async function outcomes(queries, siteKey, ip, ts, step, count) {
  const end = (Math.floor(ts / step) + 1) * step;
  const start = end - count * step;
  const buckets = Array.from({ length: count }, (_, i) => ({
    b: start + i * step,
    allowed: 0,
    flagged: 0,
    blocked: 0,
    failed: 0,
  }));
  const rows = await queries.series(
    { siteKey, from: start, to: end, filters: [{ field: "ip", value: ip }] },
    step,
  );
  let total = 0;
  for (const r of rows) {
    const bucket = buckets[Math.floor((r.b - start) / step)];
    if (!bucket || r.type === "siteverify") continue;
    if (r.type === "challenge" && r.outcome === "pass") continue;
    total += r.n;
    if (r.outcome === "block" || r.outcome === "limit") bucket.blocked += r.n;
    else if (r.outcome === "fail") bucket.failed += r.n;
    else {
      bucket.flagged += r.flagged;
      bucket.allowed += r.n - r.flagged;
    }
  }
  return { step, total, buckets };
}

async function activity(queries, siteKey, ip, ts, from, to) {
  if (!ip) return null;
  const filters = [{ field: "ip", value: ip }];
  const [day, recent] = await Promise.all([
    outcomes(queries, siteKey, ip, ts, HOUR, 24),
    queries.list({ siteKey, from, to, filters }, { limit: RECENT }),
  ]);
  return {
    day: day.total,
    chart:
      day.total > 1
        ? day
        : await outcomes(queries, siteKey, ip, ts, DAY, CHART_DAYS),
    events: recent.events,
    more: !!recent.next,
  };
}

export async function eventContextDetail(siteKey, id, { scoped = false } = {}) {
  const queries = getQueries();
  const event = await queries.get(siteKey, id);
  if (!event) return null;
  const to = Date.now() + 60_000;
  const from = to - (getPublicSettings().retentionDays || 90) * DAY;
  const week = to - 7 * DAY;
  const ctx = eventContext(event);
  const stage = event.type === "challenge" ? "challenge" : "redeem";
  const [ip, network, visitor, keyWeek, ipKeys, lists, rules, recent] =
    await Promise.all([
      footprint(queries, siteKey, from, to, "ip", event.ip),
      event.asn
        ? footprint(queries, siteKey, week, to, "asn", event.asn)
        : null,
      footprint(queries, siteKey, from, to, "fp", event.fp),
      event.asn || event.solve_ms != null
        ? queries.summary({ siteKey, from: week, to })
        : null,
      event.ip && !scoped
        ? queries.bounds({
            from,
            to,
            filters: [{ field: "ip", value: event.ip }],
          })
        : null,
      scoped ? [] : scopeOf(siteKey).then(projectLists),
      getRules(siteKey),
      activity(queries, siteKey, event.ip, event.ts, from, to),
    ]);
  const onLists = [];
  for (const list of lists) {
    const match = await matchList(list.id, ctx);
    if (match) {
      const i = match.indexOf(":");
      onLists.push({
        id: list.id,
        name: list.name,
        kind: match.slice(0, i),
        value: match.slice(i + 1),
      });
    }
  }
  const matching = [];
  if (event.type === "challenge" || event.type === "redeem") {
    for (const rule of rules) {
      if (rule.accountStage) continue;
      if (stage === "challenge" && !rule.requestOnly) continue;
      if (!(await ruleHits(rule, ctx, stage))) continue;
      matching.push({
        id: rule.id,
        name: rule.name,
        action: rule.action,
        enabled: rule.enabled,
      });
    }
  }
  return {
    ip: ip && { ...ip, ...(ipKeys && { keys: ipKeys.keys }) },
    network: network && {
      ...network,
      asn: event.asn,
      asn_org: event.asn_org,
      share: keyWeek?.total ? network.total / keyWeek.total : null,
    },
    visitor,
    activity: recent,
    avgSolve: keyWeek?.avg_solve || null,
    lists: onLists,
    rules: matching,
    window: { from, to, networkFrom: week },
  };
}
