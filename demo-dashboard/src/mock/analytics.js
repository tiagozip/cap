import {
  FILTER_FIELDS,
  TOP_DIMENSIONS,
} from "../../../capd/src/events/schema.js";
import {
  HISTORY_HOURS,
  siteStatus,
} from "../../../capd/src/events/site-status.js";
import { ipKinds } from "../../../capd/src/ipintel.js";
import {
  blockedBy,
  blockedSince,
  blockWindow,
  botId,
  botMarks,
  botName,
  disguisesOf,
  isSoftBot,
  MIN_SOFT_SOLVES,
} from "../../../capd/src/policy/bots.js";
import {
  cohortsByPrefix,
  DAY,
  decodeEventId,
  decodeFp,
  decodeVisit,
  encodeEventId,
  encodeVisit,
  fpOf,
  HOUR,
  h3,
  hourRate,
  ipIndex,
  ipOf,
  MAX_SPAN,
  MIN,
  materialize,
  minuteRate,
  modelFor,
  overlap,
  quickIdx,
  rowOf,
  scoreHist,
  solveHist,
  solveMean,
  unit,
  visitAt,
  visitCount,
  visitFor,
} from "./model.js";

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
const CLIENT_FIELDS = new Set([
  "ip",
  "country",
  "city",
  "asn",
  "asn_org",
  "browser",
  "os",
  "platform",
  "lang",
  "fp",
  "ua",
]);

export function resolveRange(
  { range = "24h", from, to, bucket: forced } = {},
  retentionDays = 90,
) {
  const now = Date.now();
  if (range === "all" && from == null) {
    from = now - retentionDays * DAY;
    to = now + MIN;
  }
  const f0 = Number(from);
  const t0 = Number(to);
  if (from != null && to && Number.isFinite(f0) && Number.isFinite(t0)) {
    const floor = now - retentionDays * DAY;
    const f = forced ? f0 : Math.max(f0, floor);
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

const cohortValue = (field, cohort) => {
  if (field === "asn_org") return cohort.org ?? "";
  if (field === "asn") return cohort.asn ?? 0;
  return cohort[field] ?? "";
};

const eventValue = (field, ev, cohort, model) => {
  if (!ev.client && CLIENT_FIELDS.has(field)) return field === "asn" ? 0 : "";
  if (field === "protocol") return model.protocol;
  if (field === "origin") return cohort.origin ?? "";
  if (field in ev) return ev[field];
  return cohortValue(field, cohort);
};

const parseIp = (value) => {
  const parts = String(value).split(".");
  if (parts.length !== 4) return null;
  const n = parts.map(Number);
  if (n.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return n;
};

const placesOf = (model, { field, values }) => {
  const places = new Map();
  const add = (cohort, idx) => {
    if (!places.has(cohort)) places.set(cohort, new Set());
    places.get(cohort).add(idx);
  };
  for (const value of values) {
    if (field === "ip") {
      const n = parseIp(value);
      const [owner, cohort] =
        (n && cohortsByPrefix().get(`${n[0]}.${n[1]}`)) ?? [];
      const idx = owner === model ? ipIndex(cohort, n[2], n[3]) : -1;
      if (idx >= 0) add(cohort, idx);
      continue;
    }
    const d = decodeFp(value);
    if (d?.k !== model.k) continue;
    for (const cohort of model.cohorts) {
      if (cohort.owner == null) {
        if (d.c === cohort.i && d.idx < cohort.U) add(cohort, d.idx);
      } else if (d.c === cohort.owner && !d.idx)
        for (let i = 0; i < cohort.U; i++) add(cohort, i);
    }
  }
  return places;
};
const NOWHERE = new Set();

const partialCache = new Map();
const partialIps = (cohort, q) => {
  const id = `${cohort.a}.${cohort.b}.${cohort.off}:${q}`;
  const hit = partialCache.get(id);
  if (hit) return hit;
  const set = new Set();
  for (let i = 0; i < cohort.U; i++)
    if (ipOf(cohort, i).startsWith(q)) set.add(i);
  if (partialCache.size > 200) partialCache.clear();
  partialCache.set(id, set);
  return set;
};

const intersect = (a, b) => {
  if (!a) return b;
  return new Set([...a].filter((x) => b.has(x)));
};

const PLANS = 60;

const compile = (model, filters = [], q) => {
  const id = JSON.stringify([filters, q]);
  const known = model.plans.get(id);
  if (known) return known;
  const plan = buildPlan(model, filters, q);
  if (model.plans.size >= PLANS) model.plans.clear();
  model.plans.set(id, plan);
  return plan;
};

function buildPlan(model, filters, q) {
  const groups = new Map();
  for (const f of filters) {
    const key = `${f.field}:${f.neg ? 1 : 0}`;
    if (!groups.has(key))
      groups.set(key, { field: f.field, neg: f.neg, values: [] });
    groups.get(key).values.push(f.value);
  }
  let visits = null;
  for (const g of groups.values()) {
    if (g.field !== "token_id" || g.neg) continue;
    const found = g.values
      .map(decodeVisit)
      .filter((v) => v && v.k === model.k && model.visits.has(v.j));
    visits = (visits ?? found).filter((v) =>
      found.some((x) => x.m === v.m && x.j === v.j && x.s === v.s),
    );
  }
  const query = q?.trim();
  if (query) {
    const ev = decodeEventId(query);
    const visit = ev ?? decodeVisit(query);
    if (visit && visit.k === model.k && model.visits.has(visit.j)) {
      const target = { ...visit, only: ev ? ev.e : null };
      visits = visits
        ? visits.filter(
            (v) => v.m === target.m && v.j === target.j && v.s === target.s,
          )
        : [target];
    }
  }
  const ql = query && !visits ? query.toLowerCase() : null;
  const plain = [...groups.values()].filter(
    (g) => !["ip", "fp", "token_id"].includes(g.field),
  );
  const pools = [...groups.values()]
    .filter((g) => g.field === "ip" || g.field === "fp")
    .map((g) => ({ neg: g.neg, places: placesOf(model, g) }));
  const templates = [];
  let constrained = 0;
  for (const t of model.templates) {
    const cohort = model.cohorts[t.c];
    let inc = null;
    let exc = null;
    let clientOk = true;
    let serverOk = true;
    for (const g of pools) {
      const ids = g.places.get(cohort) ?? NOWHERE;
      if (g.neg) {
        if (ids.size) exc = new Set([...(exc ?? []), ...ids]);
      } else {
        serverOk = false;
        if (!ids.size) clientOk = false;
        else inc = intersect(inc, ids);
      }
    }
    if (ql) {
      serverOk = false;
      const prefix = `${cohort.a}.${cohort.b}.`;
      const full =
        (cohort.ua ?? "").toLowerCase().includes(ql) ||
        (cohort.org ?? "").toLowerCase().includes(ql) ||
        prefix.startsWith(ql);
      if (!full) {
        if (ql.startsWith(prefix)) inc = intersect(inc, partialIps(cohort, ql));
        else clientOk = false;
      }
    }
    if (inc && !inc.size) clientOk = false;
    let mask = 0;
    for (const ev of t.events) {
      if (ev.client ? !clientOk : !serverOk) continue;
      let ok = true;
      for (const g of plain) {
        const any = g.values.some((v) => {
          if (g.field === "flag") return ev.flags.includes(v);
          if (g.field === "bot")
            return ev.type === "redeem" && botId(ev.flags) === v;
          if (g.field === "outcome" && (v === "flagged" || v === "allowed")) {
            const flagged = ev.type === "redeem" && ev.flags.length > 0;
            return ev.outcome === "pass" && flagged === (v === "flagged");
          }
          const value = eventValue(g.field, ev, cohort, model);
          if (g.field === "asn") return value === (Number(v) || 0);
          return value === v;
        });
        if (g.neg ? any : !any) {
          ok = false;
          break;
        }
      }
      if (ok) mask |= 1 << ev.i;
    }
    if (!mask) continue;
    const clientMask = t.events.reduce(
      (acc, ev) => (ev.client && mask & (1 << ev.i) ? acc | (1 << ev.i) : acc),
      0,
    );
    if (inc && clientMask) constrained++;
    const size = cohort.U;
    let fc = 1;
    if (inc) fc = inc.size / size;
    if (exc) fc *= 1 - [...exc].filter((i) => !inc || inc.has(i)).length / size;
    templates.push({ t, cohort, mask, clientMask, inc, exc, fc });
  }
  return {
    model,
    templates,
    visits,
    exact: !!visits || (constrained > 0 && constrained === templates.length),
  };
}

const WHOLE = 1 - 1e-9;

function volumes(model, from, to, bucket, start, nb, fine = bucket < HOUR) {
  const P = model.classes.length;
  const out = new Float64Array(nb * P);
  const end = Math.min(to, Date.now());
  if (end <= from) return out;
  const byMinute = (a, b) => {
    for (
      let m = Math.max(Math.floor(a / MIN), model.born * 60);
      m * MIN < b;
      m++
    ) {
      const lo = Math.max(m * MIN, a);
      const hi = Math.min(m * MIN + MIN, b);
      const bi = Math.floor((lo - start) / bucket);
      if (hi <= lo || bi < 0 || bi >= nb) continue;
      for (const { i, spans } of model.classes) {
        const part = overlap(spans, lo, hi) / MIN;
        if (part) out[bi * P + i] += minuteRate(model, i, m) * part;
      }
    }
  };
  if (fine) {
    byMinute(from, end);
    return out;
  }
  for (
    let h = Math.max(Math.floor(from / HOUR), model.born);
    h * HOUR < end;
    h++
  ) {
    const lo = Math.max(h * HOUR, from);
    const hi = Math.min(h * HOUR + HOUR, end);
    if (hi <= lo) continue;
    if ((hi - lo) / HOUR < WHOLE) {
      byMinute(lo, hi);
      continue;
    }
    const bi = Math.floor((lo - start) / bucket);
    if (bi < 0 || bi >= nb) continue;
    for (const { i, spans } of model.classes) {
      const part = overlap(spans, lo, hi) / HOUR;
      if (part) out[bi * P + i] += hourRate(model, i, h) * part;
    }
  }
  return out;
}

const totalVolume = (model, from, to) =>
  volumes(model, from, to, to - from + 1, from, 1, to - from <= 2 * HOUR);

const CATS = [
  "challenges",
  "solved",
  "failed",
  "blocked",
  "limited",
  "verified",
  "flagged",
];

export const categoryOf = (type, outcome) => {
  if (outcome === "block") return "blocked";
  if (outcome === "limit") return "limited";
  if (type === "challenge" && outcome === "pass") return "challenges";
  if (type === "redeem" && outcome === "pass") return "solved";
  if (type === "redeem" && outcome === "fail") return "failed";
  if (type === "siteverify" && outcome === "pass") return "verified";
  return "other";
};

const eachEvent = (plan, fn) => {
  for (const tp of plan.templates) {
    for (const ev of tp.t.events) {
      if (!(tp.mask & (1 << ev.i))) continue;
      fn(tp, ev, tp.t.w * (ev.client ? tp.fc : 1));
    }
  }
};

const units = (plan) => {
  plan.units ??= unitsOf(plan);
  return plan.units;
};

function unitsOf(plan) {
  const u = plan.model.classes.map(() => ({
    challenges: 0,
    solved: 0,
    failed: 0,
    blocked: 0,
    limited: 0,
    verified: 0,
    flagged: 0,
    other: 0,
    agents: 0,
    solveSum: 0,
    solveN: 0,
  }));
  eachEvent(plan, (tp, ev, x) => {
    const row = u[tp.t.p];
    row[categoryOf(ev.type, ev.outcome)] += x;
    if (ev.agent) row.agents += x;
    if (ev.type === "redeem" && ev.outcome === "pass") {
      if (ev.flags.length) row.flagged += x;
      if (tp.t.solve) {
        row.solveSum += x * solveMean(tp.t.solve);
        row.solveN += x;
      }
    }
  });
  return u;
}

const distinct = (plan, vol) => {
  const perCohort = new Map();
  for (const tp of plan.templates) {
    if (!tp.clientMask) continue;
    const n = vol[tp.t.p] * tp.t.w * tp.fc;
    const size = Math.max(1, tp.cohort.U * tp.fc);
    const cur = perCohort.get(tp.cohort) ?? [0, size];
    cur[0] += n;
    perCohort.set(tp.cohort, cur);
  }
  let total = 0;
  for (const [n, size] of perCohort.values())
    total += size * (1 - Math.exp(-n / size));
  return Math.round(total);
};

const dither = (x, k, b, c) => Math.max(0, Math.floor(x + unit(h3(k, b, c))));

const COUNTED = [...CATS, "other"];
const SUMS = [...COUNTED, "solveSum", "solveN"];

const volumeOf = ({ model }, from, to, bucket) =>
  volumes(model, from, to, bucket, from, bucketsIn(from, to, bucket));

const bucketsIn = (from, to, bucket) =>
  Math.max(1, Math.ceil((to - from) / bucket));

function analyticSeries(
  plan,
  from,
  to,
  bucket,
  vol = volumeOf(plan, from, to, bucket),
) {
  const nb = bucketsIn(from, to, bucket);
  const u = units(plan);
  const series = [];
  const k = plan.model.k;
  const P = u.length;
  const width = SUMS.length;
  const rates = Float64Array.from(u.flatMap((row) => SUMS.map((c) => row[c])));
  const carry = new Float64Array(COUNTED.length);
  for (let i = 0; i < nb; i++) {
    const b = from + i * bucket;
    const row = { b };
    const sums = new Float64Array(width);
    for (let p = 0; p < P; p++) {
      const v = vol[i * P + p];
      if (!v) continue;
      for (let c = 0; c < width; c++) sums[c] += v * rates[p * width + c];
    }
    for (let c = 0; c < carry.length; c++) {
      carry[c] += sums[c];
      row[COUNTED[c]] = Math.round(carry[c]) - Math.round(carry[c] - sums[c]);
    }
    const [solveSum, solveN] = sums.subarray(carry.length);
    row.avg_solve =
      solveN > 0.5
        ? Math.round(
            (solveSum / solveN) *
              (0.9 + 0.2 * unit(h3(k, 0x61, Math.floor(b / HOUR)))),
          )
        : 0;
    series.push(row);
  }
  return { series, u };
}

function analyticSummary(plan, from, to, bucket) {
  const { series, u } = analyticSeries(plan, from, to, bucket);
  const vol = totalVolume(plan.model, from, to);
  const out = {
    total: 0,
    challenges: 0,
    solved: 0,
    failed: 0,
    blocked: 0,
    limited: 0,
    verified: 0,
    flagged: 0,
    agents: 0,
    avg_solve: 0,
    ips: 0,
    clients: 0,
  };
  for (const row of series) {
    for (const cat of CATS) out[cat] += row[cat];
    out.total += row.other;
  }
  out.total +=
    out.challenges +
    out.solved +
    out.failed +
    out.blocked +
    out.limited +
    out.verified;
  let agents = 0;
  let solveSum = 0;
  let solveN = 0;
  for (let p = 0; p < u.length; p++) {
    agents += vol[p] * u[p].agents;
    solveSum += vol[p] * u[p].solveSum;
    solveN += vol[p] * u[p].solveN;
  }
  out.agents = Math.round(agents);
  out.avg_solve = solveN > 0.5 ? Math.round(solveSum / solveN) : 0;
  out.ips = distinct(plan, vol);
  out.clients = out.ips;
  return { summary: out, series };
}

function scan(
  plan,
  from,
  to,
  { onRow, stopAt, descending = false, settled = false } = {},
) {
  const now = Date.now();
  const end = Math.min(to, now + 1);
  const model = plan.model;
  if (plan.visits) {
    for (const v of plan.visits) {
      const visit = visitFor(model, v);
      const tp = plan.templates.find((x) => x.t === visit?.t);
      if (!tp) continue;
      if (settled && tp.t.events.some((x) => visit.times[x.i] > now)) continue;
      if (tp.clientMask && (tp.inc || tp.exc)) {
        if (tp.inc && !tp.inc.has(visit.idx)) continue;
        if (tp.exc?.has(visit.idx)) continue;
      }
      for (const ev of tp.t.events) {
        if (!(tp.mask & (1 << ev.i))) continue;
        if (v.only != null && v.only !== ev.i) continue;
        if (ev.type === "challenge" && v.only == null) continue;
        const ts = visit.times[ev.i];
        if (ts < from || ts >= end || ts > now) continue;
        onRow(visit, ev.i, ts);
      }
    }
    return;
  }
  const lo = Math.max(Math.floor((from - MAX_SPAN) / MIN), model.born * 60);
  const hi = Math.floor((end - 1) / MIN);
  const used = [...new Set(plan.templates.map((tp) => tp.t.p))].map(
    (i) => model.classes[i],
  );
  const rates = new Float64Array(model.classes.length);
  const step = descending ? -1 : 1;
  let hour = null;
  let idle = false;
  for (
    let m = descending ? hi : lo;
    descending ? m >= lo : m <= hi;
    m += step
  ) {
    const h = Math.floor(m / 60);
    if (h !== hour) {
      hour = h;
      idle = used.every(({ rate }) => !rate(h));
    }
    if (idle) {
      if (stopAt?.(m)) return;
      continue;
    }
    for (const { i, spans } of used)
      rates[i] = overlap(spans, m * MIN, (m + 1) * MIN + MAX_SPAN)
        ? minuteRate(model, i, m)
        : 0;
    for (const tp of plan.templates) {
      const t = tp.t;
      if (!rates[t.p]) continue;
      const count = Math.min(127, visitCount(model, t, m, rates));
      for (let s = 0; s < count; s++) {
        let clientPass = true;
        if (tp.inc || tp.exc) {
          const idx = quickIdx(model, m, t, s);
          if ((tp.inc && !tp.inc.has(idx)) || tp.exc?.has(idx))
            clientPass = false;
        }
        if (!clientPass && tp.mask === tp.clientMask) continue;
        let visit = null;
        for (const ev of t.events) {
          if (!(tp.mask & (1 << ev.i))) continue;
          if (ev.client && !clientPass) continue;
          if (!visit) {
            visit = visitAt(model, m, t, s);
            if (!visit.real) break;
            if (settled && t.events.some((x) => visit.times[x.i] > now)) break;
          }
          const ts = visit.times[ev.i];
          if (ts < from || ts >= end || ts > now) continue;
          onRow(visit, ev.i, ts);
        }
      }
    }
    if (stopAt?.(m)) return;
  }
}

const rowsFor = (plan, from, to) => {
  const rows = [];
  scan(plan, from, to, { onRow: (v, e) => rows.push(rowOf(v, e)) });
  return rows;
};

const isFlaggedRow = (r) =>
  r.type === "redeem" && r.outcome === "pass" && r.flags.length > 0;

export function summaryRows(rows) {
  const out = {
    total: rows.length,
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
    agents: 0,
    avg_solve: 0,
    ips: 0,
    clients: 0,
  };
  let sum = 0;
  let n = 0;
  const ips = new Set();
  const fps = new Set();
  for (const r of rows) {
    const cat = categoryOf(r.type, r.outcome);
    if (cat !== "other") out[cat]++;
    if (r.outcome === "pass") out.passed++;
    if (r.outcome === "fail") out.rejected++;
    if (r.outcome === "challenge") out.challenged++;
    if (isFlaggedRow(r)) out.flagged++;
    if (r.agent) out.agents++;
    if (r.type === "redeem" && r.outcome === "pass" && r.solve_ms != null) {
      sum += r.solve_ms;
      n++;
    }
    ips.add(r.ip ?? "");
    fps.add(r.fp ?? "");
  }
  out.avg_solve = n ? Math.round(sum / n) : 0;
  out.ips = ips.size;
  out.clients = fps.size;
  return out;
}

export function seriesRows(rows, from, to, bucket) {
  const nb = Math.max(1, Math.ceil((to - from) / bucket));
  const series = Array.from({ length: nb }, (_, i) => ({
    b: from + i * bucket,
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
    solveSum: 0,
    solveN: 0,
  }));
  for (const r of rows) {
    const row = series[Math.floor((r.ts - from) / bucket)];
    if (!row) continue;
    const cat = categoryOf(r.type, r.outcome);
    if (cat !== "other") row[cat]++;
    if (r.outcome === "pass") row.passed++;
    if (r.outcome === "fail") row.rejected++;
    if (r.outcome === "challenge") row.challenged++;
    if (isFlaggedRow(r)) row.flagged++;
    if (r.type === "redeem" && r.outcome === "pass" && r.solve_ms != null) {
      row.solveSum += r.solve_ms;
      row.solveN++;
    }
  }
  return series.map(({ solveSum, solveN, ...row }) => ({
    ...row,
    avg_solve: solveN ? Math.round(solveSum / solveN) : 0,
  }));
}

const rowValues = (r, dim) => {
  if (dim === "flag") return r.flags;
  const v = r[dim];
  if (v == null || v === "" || v === 0) return [];
  return [v];
};

export function topRows(rows, dim, limit) {
  const map = new Map();
  for (const r of rows) {
    for (const v of rowValues(r, dim)) {
      const cur = map.get(v) ?? { value: v, n: 0, blocked: 0, flagged: 0 };
      cur.n++;
      if (r.outcome === "block") cur.blocked++;
      if (isFlaggedRow(r)) cur.flagged++;
      if (dim === "asn") cur.label = r.asn_org;
      if (dim === "ip")
        Object.assign(cur, { org: r.asn_org, country: r.country });
      if (dim === "asn_org") cur.label = r.asn;
      if (dim === "city")
        Object.assign(cur, { label: r.country, lat: r.lat, lon: r.lon });
      map.set(v, cur);
    }
  }
  const out = [...map.values()].sort((a, b) => b.n - a.n).slice(0, limit);
  if (dim === "flag") return out.map(({ flagged, ...x }) => x);
  return out;
}

function distRows(rows, col, scale, cap) {
  const map = new Map();
  for (const r of rows) {
    if (r.type !== "redeem" || !["pass", "block"].includes(r.outcome)) continue;
    if (r[col] == null) continue;
    const b = Math.floor(Math.min(r[col], cap) * scale + 0.001);
    const key = `${b}:${r.outcome}`;
    const cur = map.get(key) ?? { b, outcome: r.outcome, n: 0, flagged: 0 };
    cur.n++;
    if (r.flags.length) cur.flagged++;
    map.set(key, cur);
  }
  return [...map.values()];
}

function flowRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.type}:${r.outcome}`;
    const cur = map.get(key) ?? { type: r.type, outcome: r.outcome, n: 0 };
    cur.n++;
    map.set(key, cur);
  }
  return [...map.values()];
}

function sharedRows(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!r.fp) continue;
    const cur = map.get(r.fp) ?? {
      fp: r.fp,
      ips: new Set(),
      n: 0,
      networks: new Set(),
      countries: new Set(),
      blocked: 0,
      flagged: 0,
      browser: "",
      os: "",
      first: r.ts,
      last: r.ts,
    };
    cur.ips.add(r.ip);
    cur.networks.add(r.asn);
    cur.countries.add(r.country);
    cur.n++;
    if (r.outcome === "block") cur.blocked++;
    if (r.type === "redeem" && r.flags.length) cur.flagged++;
    if ((r.browser ?? "") > cur.browser) cur.browser = r.browser;
    if ((r.os ?? "") > cur.os) cur.os = r.os;
    cur.first = Math.min(cur.first, r.ts);
    cur.last = Math.max(cur.last, r.ts);
    map.set(r.fp, cur);
  }
  return [...map.values()]
    .filter((x) => x.ips.size >= 3)
    .map((x) => ({
      ...x,
      ips: x.ips.size,
      networks: x.networks.size,
      countries: x.countries.size,
    }))
    .sort((a, b) => b.ips - a.ips || b.n - a.n)
    .slice(0, 8);
}

const emptySummary = () => summaryRows([]);

const dimValues = (model, tp, ev, dim) => {
  if (dim === "flag") return ev.flags;
  if (!ev.client && CLIENT_FIELDS.has(dim)) return [];
  const v = eventValue(dim, ev, tp.cohort, model);
  if (v == null || v === "" || v === 0) return [];
  return [v];
};

const addressGroups = (plan, dim, limit, vol) => {
  const groups = new Map();
  for (const tp of plan.templates) {
    const { cohort } = tp;
    if (!tp.clientMask || cohort.U > (limit > 1000 ? 20_000 : 512)) continue;
    const shared = dim === "fp" && cohort.owner != null;
    const id = shared ? cohort.owner : cohort;
    const group = groups.get(id) ?? {
      cohort,
      inc: tp.inc,
      size: shared ? 1 : (tp.inc?.size ?? cohort.U),
      n: 0,
      blocked: 0,
    };
    groups.set(id, group);
    const w = (vol[tp.t.p] * tp.t.w * tp.fc) / cohort.U;
    const times = shared ? (tp.inc?.size ?? cohort.U) : 1;
    for (const ev of tp.t.events) {
      if (!(tp.clientMask & (1 << ev.i))) continue;
      for (let i = 0; i < times; i++) {
        group.n += w;
        if (ev.outcome === "block") group.blocked += w;
      }
    }
  }
  return [...groups.values()]
    .map((g) => ({
      ...g,
      n: Math.round(g.n),
      blocked: Math.round(g.blocked),
    }))
    .filter((g) => g.n > 0);
};

const addressRows = (plan, dim, limit, vol) => {
  const rows = [];
  const groups = addressGroups(plan, dim, limit, vol).sort((a, b) => b.n - a.n);
  for (const { cohort, inc, size, n, blocked } of groups)
    for (let i = 0, left = size; left > 0 && rows.length < limit; i++) {
      if (inc && !inc.has(i)) continue;
      left--;
      rows.push({
        value: dim === "ip" ? ipOf(cohort, i) : fpOf(plan.model.k, cohort, i),
        n,
        blocked,
        flagged: 0,
        ...(dim === "ip" && { org: cohort.org, country: cohort.country }),
      });
    }
  return rows;
};

function analyticTop(plan, dims, limit, vol) {
  const out = {};
  for (const dim of dims) {
    if (dim === "ip" || dim === "fp") {
      out[dim] = addressRows(plan, dim, limit, vol);
      continue;
    }
    const map = new Map();
    eachEvent(plan, (tp, ev, x) => {
      const w = vol[tp.t.p] * x;
      if (!w) return;
      for (const v of dimValues(plan.model, tp, ev, dim)) {
        const cur = map.get(v) ?? { value: v, n: 0, blocked: 0, flagged: 0 };
        cur.n += w;
        if (ev.outcome === "block") cur.blocked += w;
        if (ev.type === "redeem" && ev.outcome === "pass" && ev.flags.length)
          cur.flagged += w;
        if (dim === "asn") cur.label = tp.cohort.org;
        if (dim === "asn_org") cur.label = tp.cohort.asn;
        if (dim === "city") {
          cur.label = tp.cohort.country;
          cur.lat = tp.cohort.lat;
          cur.lon = tp.cohort.lon;
        }
        map.set(v, cur);
      }
    });
    const rows = [...map.values()]
      .map((r) => ({
        ...r,
        n: Math.round(r.n),
        blocked: Math.round(r.blocked),
        flagged: Math.round(r.flagged),
      }))
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, limit)
      .map(({ label, ...r }) =>
        label != null && label !== "" && label !== 0
          ? {
              value: r.value,
              label,
              ...(r.lat != null && { lat: r.lat, lon: r.lon }),
              n: r.n,
              blocked: r.blocked,
              flagged: r.flagged,
            }
          : r,
      );
    out[dim] = dim === "flag" ? rows.map(({ flagged, ...r }) => r) : rows;
  }
  return out;
}

function analyticDist(plan, vol, kind) {
  const acc = new Map();
  eachEvent(plan, (tp, ev, x) => {
    if (ev.type !== "redeem" || !["pass", "block"].includes(ev.outcome)) return;
    const cls = kind === "score" ? ev.score : tp.t.solve;
    if (!cls) return;
    const id = `${kind === "score" ? cls : cls.join(":")}|${ev.outcome}|${ev.flags.length ? 1 : 0}`;
    const cur = acc.get(id) ?? {
      cls,
      outcome: ev.outcome,
      flagged: ev.flags.length > 0,
      w: 0,
    };
    cur.w += vol[tp.t.p] * x;
    acc.set(id, cur);
  });
  const bins = new Map();
  for (const { cls, outcome, flagged, w } of acc.values()) {
    const hist = kind === "score" ? scoreHist(cls) : solveHist(cls);
    for (let b = 0; b < hist.length; b++) {
      if (!hist[b]) continue;
      const key = `${b}:${outcome}`;
      const cur = bins.get(key) ?? { b, outcome, n: 0, flagged: 0 };
      cur.n += w * hist[b];
      if (flagged) cur.flagged += w * hist[b];
      bins.set(key, cur);
    }
  }
  const k = plan.model.k;
  return [...bins.values()]
    .map((r) => {
      const n = dither(r.n, k, r.b, r.outcome === "pass" ? 11 : 12);
      return {
        b: r.b,
        outcome: r.outcome,
        n,
        flagged: Math.min(n, Math.round(r.flagged)),
      };
    })
    .filter((r) => r.n > 0);
}

function analyticFlow(plan, vol) {
  const map = new Map();
  eachEvent(plan, (tp, ev, x) => {
    const key = `${ev.type}:${ev.outcome}`;
    const cur = map.get(key) ?? { type: ev.type, outcome: ev.outcome, n: 0 };
    cur.n += vol[tp.t.p] * x;
    map.set(key, cur);
  });
  return [...map.values()]
    .map((r) => ({ ...r, n: Math.round(r.n) }))
    .filter((r) => r.n > 0);
}

const planFor = (siteKey, filters, q) => {
  const model = modelFor(siteKey);
  return model ? compile(model, filters, q) : null;
};

const shiftSeries = (rows, r) =>
  rows
    .map((row) => ({ ...row, b: row.b + r.span }))
    .filter((row) => row.b >= r.from && row.b < r.to);

export function overview(siteKey, opts, retention) {
  const r = resolveRange(opts, retention);
  const plan = planFor(siteKey, opts.filters, opts.q);
  const empty = (from, to) => seriesRows([], from, to, r.bucket);
  if (!plan) {
    return {
      range: { from: r.from, to: r.to, bucket: r.bucket },
      summary: emptySummary(),
      previous: emptySummary(),
      series: empty(r.from, r.to),
      previousSeries: empty(r.from, r.to),
      legacy: false,
    };
  }
  if (plan.exact) {
    const rows = rowsFor(plan, r.from, r.to);
    const prev = rowsFor(plan, r.from - r.span, r.from);
    return {
      range: { from: r.from, to: r.to, bucket: r.bucket },
      summary: summaryRows(rows),
      previous: summaryRows(prev),
      series: seriesRows(rows, r.from, r.to, r.bucket),
      previousSeries: shiftSeries(
        seriesRows(prev, r.from - r.span, r.from, r.bucket),
        r,
      ),
      legacy: false,
    };
  }
  const cur = analyticSummary(plan, r.from, r.to, r.bucket);
  const prev = analyticSummary(plan, r.from - r.span, r.from, r.bucket);
  return {
    range: { from: r.from, to: r.to, bucket: r.bucket },
    summary: cur.summary,
    previous: prev.summary,
    series: cur.series.map(({ other, ...row }) => row),
    previousSeries: shiftSeries(
      prev.series.map(({ other, ...row }) => row),
      r,
    ),
    legacy: false,
  };
}

export function eachSeries(siteKey, range, filters, retention) {
  const { from, to, bucket } = resolveRange({ range }, retention);
  const plan = planFor(siteKey);
  if (!plan) return filters.map(() => seriesRows([], from, to, bucket));
  const vol = volumeOf(plan, from, to, bucket);
  return filters.map(
    (filter) =>
      analyticSeries(planFor(siteKey, [filter]), from, to, bucket, vol).series,
  );
}

export function topDimensions(siteKey, opts, retention) {
  const r = resolveRange(
    { range: opts.range, from: opts.from, to: opts.to },
    retention,
  );
  const dims = (opts.dims ?? [])
    .filter((d) => TOP_DIMENSIONS.has(d))
    .slice(0, 16);
  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit) || 10));
  const plan = planFor(siteKey, opts.filters, opts.q);
  if (!plan) return Object.fromEntries(dims.map((d) => [d, []]));
  if (plan.exact) {
    const rows = rowsFor(plan, r.from, r.to);
    return Object.fromEntries(dims.map((d) => [d, topRows(rows, d, limit)]));
  }
  const vol = totalVolume(plan.model, r.from, r.to);
  return analyticTop(plan, dims, limit, vol);
}

export function botIps(siteKey, id, opts, retention) {
  const r = resolveRange(
    { range: opts.range ?? "7d", from: opts.from, to: opts.to },
    retention,
  );
  const plan = planFor(siteKey, [{ field: "bot", value: id }]);
  if (!plan) return 0;
  const vol = totalVolume(plan.model, r.from, r.to);
  return addressGroups(plan, "ip", 1e6, vol).reduce((n, g) => n + g.size, 0);
}

export function botSources(siteKey, id, dim, opts, retention) {
  const r = resolveRange(
    { range: opts.range ?? "7d", from: opts.from, to: opts.to },
    retention,
  );
  const list = (filters) => {
    const plan = planFor(siteKey, [{ field: "bot", value: id }, ...filters]);
    if (!plan) return [];
    return plan.exact
      ? topRows(rowsFor(plan, r.from, r.to), dim, 1e6)
      : analyticTop(plan, [dim], 1e6, totalVolume(plan.model, r.from, r.to))[
          dim
        ];
  };
  const passed = list([{ field: "outcome", value: "pass" }]);
  const through = new Map(passed.map((x) => [x.value, x.n]));
  return (opts.passed ? passed : list([]))
    .filter((x) => x.value && Math.round(x.n))
    .map((x) => ({
      value: String(x.value),
      n: Math.round(x.n),
      passed: Math.round(through.get(x.value) ?? 0),
      org: x.org ?? x.label ?? null,
      country: x.country ?? null,
    }));
}

function analyticShared(plan, vol, r) {
  const crews = new Map();
  eachEvent(plan, (tp, ev, x) => {
    const { cohort } = tp;
    if (cohort.owner == null || !ev.client) return;
    const crew = crews.get(cohort.owner) ?? {
      cohort,
      members: new Set(),
      n: 0,
      blocked: 0,
      flagged: 0,
    };
    const n = vol[tp.t.p] * x;
    crew.members.add(cohort);
    crew.n += n;
    if (ev.outcome === "block") crew.blocked += n;
    if (ev.type === "redeem" && ev.flags.length) crew.flagged += n;
    crews.set(cohort.owner, crew);
  });
  return [...crews.values()]
    .filter((crew) => crew.n >= 50)
    .map(({ cohort, members, n, blocked, flagged }) => {
      const fp = fpOf(plan.model.k, cohort, 0);
      const seen = compile(plan.model, [{ field: "fp", value: fp }]);
      const list = [...members];
      return {
        fp,
        ips: list.reduce((sum, c) => sum + c.U, 0),
        n: Math.round(n),
        networks: new Set(list.map((c) => c.asn)).size,
        countries: new Set(list.map((c) => c.country)).size,
        blocked: Math.round(blocked),
        flagged: Math.round(flagged),
        browser: cohort.browser,
        os: cohort.os,
        first: edge(seen, r.from, r.to) ?? r.from,
        last: edge(seen, r.from, r.to, true) ?? r.to,
      };
    })
    .sort((a, b) => b.ips - a.ips);
}

export function insights(siteKey, opts, retention) {
  const r = resolveRange(
    { range: opts.range, from: opts.from, to: opts.to },
    retention,
  );
  const plan = planFor(siteKey, opts.filters, opts.q);
  const hoursOf = (series) =>
    series.map((s) => ({
      b: s.b,
      n:
        s.challenges +
        s.solved +
        s.failed +
        s.blocked +
        s.limited +
        s.verified +
        (s.other ?? 0),
      bad: s.flagged + s.blocked,
    }));
  if (!plan) {
    return {
      range: { from: r.from, to: r.to },
      scores: [],
      solve: { size: 50, rows: [] },
      hours: [],
      flow: [],
      previousFlow: [],
      shared: [],
      countries: { current: [], previous: [] },
    };
  }
  const hourFrom = Math.floor(r.from / HOUR) * HOUR;
  if (plan.exact) {
    const rows = rowsFor(plan, r.from, r.to);
    const prev = rowsFor(plan, r.from - r.span, r.from);
    return {
      range: { from: r.from, to: r.to },
      scores: distRows(rows, "score", 100, 1),
      solve: { size: 50, rows: distRows(rows, "solve_ms", 1 / 50, 60_000) },
      hours: hoursOf(seriesRows(rows, hourFrom, r.to, HOUR)).filter((h) => h.n),
      flow: flowRows(rows),
      previousFlow: flowRows(prev),
      shared: sharedRows(rows),
      countries: {
        current: topRows(rows, "country", 250),
        previous: topRows(prev, "country", 250),
      },
    };
  }
  const vol = totalVolume(plan.model, r.from, r.to);
  const prevVol = totalVolume(plan.model, r.from - r.span, r.from);
  return {
    range: { from: r.from, to: r.to },
    scores: analyticDist(plan, vol, "score"),
    solve: { size: 50, rows: analyticDist(plan, vol, "solve") },
    hours: hoursOf(analyticSeries(plan, hourFrom, r.to, HOUR).series).filter(
      (h) => h.n,
    ),
    flow: analyticFlow(plan, vol),
    previousFlow: analyticFlow(plan, prevVol),
    shared: analyticShared(plan, vol, r),
    countries: {
      current: analyticTop(plan, ["country"], 250, vol).country,
      previous: analyticTop(plan, ["country"], 250, prevVol).country,
    },
  };
}

function listPlan(plan, from, to, cursor, limit) {
  const rows = [];
  const pastCursor = (ts, v, e) => {
    if (!cursor) return true;
    if (ts < cursor.ts) return true;
    if (ts > cursor.ts) return false;
    return (
      encodeEventId(ts, encodeVisit(plan.model.k, v.m, v.j, v.s), e) < cursor.id
    );
  };
  const top = cursor ? Math.min(to, cursor.ts + 1) : to;
  scan(plan, from, top, {
    descending: true,
    onRow: (v, e, ts) => {
      if (pastCursor(ts, v, e)) rows.push([v, e, ts]);
    },
    stopAt: (m) => {
      const done = m * MIN + MAX_SPAN;
      let complete = 0;
      for (const row of rows) if (row[2] >= done) complete++;
      return complete > limit;
    },
  });
  const events = rows
    .map(([v, e]) => materialize(v, e))
    .sort((a, b) => b.ts - a.ts || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0));
  const page = events.slice(0, limit);
  const last = page.at(-1);
  return {
    events: page,
    next: events.length > limit && last ? `${last.ts}.${last.id}` : null,
  };
}

export function listEvents(siteKey, opts, retention) {
  const r = resolveRange(
    { range: opts.range, from: opts.from, to: opts.to },
    retention,
  );
  let cursor = null;
  if (opts.cursor) {
    const i = opts.cursor.indexOf(".");
    cursor = {
      ts: Number(opts.cursor.slice(0, i)),
      id: opts.cursor.slice(i + 1),
    };
    if (!Number.isFinite(cursor.ts)) cursor = null;
  }
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit) || 50));
  const plan = planFor(siteKey, opts.filters, opts.q);
  if (!plan) return { events: [], next: null };
  return listPlan(plan, r.from, r.to, cursor, limit);
}

export function eventDetail(siteKey, id) {
  const model = modelFor(siteKey);
  const d = decodeEventId(id);
  if (!model || !d || d.k !== model.k) return null;
  const visit = visitFor(model, d);
  if (!visit?.t.events[d.e]) return null;
  if (visit.times[d.e] !== d.ts || d.ts > Date.now()) return null;
  const event = materialize(visit, d.e);
  const window = { from: event.ts - DAY, to: event.ts + DAY };
  const ipPlan = event.ip
    ? compile(model, [{ field: "ip", value: event.ip }])
    : null;
  const sameIp = ipPlan
    ? listPlan(ipPlan, window.from, window.to, null, 25).events
    : [];
  const visitor = event.fp
    ? summaryRows(
        rowsFor(
          compile(model, [{ field: "fp", value: event.fp }]),
          window.from,
          window.to,
        ),
      )
    : null;
  const token = encodeVisit(model.k, d.m, d.j, d.s);
  const chain = event.token_id
    ? listPlan(
        compile(model, [{ field: "token_id", value: token }]),
        0,
        Date.now() + MIN,
        null,
        10,
      ).events
    : [];
  const issued =
    event.type === "redeem" && event.ip
      ? listPlan(
          compile(model, [
            { field: "ip", value: event.ip },
            { field: "type", value: "challenge" },
          ]),
          event.ts - 15 * MIN,
          event.ts + 1,
          null,
          10,
        ).events
      : [];
  const challenge =
    issued.find(
      (e) => e.outcome === "pass" && e.fp === event.fp && e.ts <= event.ts,
    ) ?? null;
  return {
    event,
    ipKinds: event.ip ? ipKinds(event) : [],
    related: {
      ip: sameIp.filter((e) => e.id !== event.id),
      visitor,
      chain: chain.filter((e) => e.id !== event.id),
      challenge,
    },
  };
}

const HOURS_APART = 11;

export function storedTotal(siteKey, days) {
  const model = modelFor(siteKey);
  if (!model) return 0;
  const each = new Float64Array(model.classes.length);
  eachEvent(compile(model), (tp, _, x) => {
    each[tp.t.p] += x;
  });
  const now = Math.floor(Date.now() / HOUR);
  let events = 0;
  for (let h = now - days * 24; h < now; h += HOURS_APART)
    for (const { i, spans } of model.classes)
      events +=
        (overlap(spans, h * HOUR, h * HOUR + HOUR) / HOUR) *
        hourRate(model, i, h) *
        each[i];
  return events * HOURS_APART;
}

export function solvesByKey(siteKey) {
  const model = modelFor(siteKey);
  if (!model) return { current: 0, previous: 0 };
  const plan = compile(model);
  const now = Date.now();
  const u = units(plan);
  const sum = (vol) => {
    let x = 0;
    for (const [p, row] of u.entries()) x += vol[p] * row.solved;
    return Math.round(x);
  };
  return {
    current: sum(totalVolume(model, now - DAY, now + MIN)),
    previous: sum(totalVolume(model, now - 2 * DAY, now - DAY)),
  };
}

export function siteActivity(siteKey) {
  const model = modelFor(siteKey);
  if (!model) return { solves: 0, status: null };
  const u = units(compile(model));
  const now = Date.now();
  const start = (Math.floor(now / HOUR) - HISTORY_HOURS) * HOUR;
  const hourly = volumes(model, start, now, HOUR, start, HISTORY_HOURS + 1);
  const solved = Array.from({ length: HISTORY_HOURS + 1 }, (_, i) => {
    let x = 0;
    for (const [p, row] of u.entries())
      x += hourly[i * u.length + p] * row.solved;
    return Math.round(x);
  });
  const { current: solves } = solvesByKey(siteKey);
  return {
    solves,
    status: siteStatus({
      solves,
      history: solved.slice(0, -1),
      lastHour: solved.findLastIndex((n) => n > 0),
    }),
  };
}

const LEGACY = {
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
    from: Math.floor(Date.now() / DAY) * DAY - 90 * DAY,
    to: Math.floor(Date.now() / DAY) * DAY + DAY,
    bucket: DAY,
    prev: false,
  }),
};

export function legacyKeyStats(siteKey, chartDuration = "today") {
  const spec = (LEGACY[chartDuration] ?? LEGACY.today)();
  const o = overview(
    siteKey,
    { from: spec.from, to: spec.to, bucket: spec.bucket },
    3650,
  );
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
      data: o.series.map((s) => ({
        bucket: s.b / 1000,
        challenges: s.solved + s.failed,
        verified: s.solved,
        failed: s.failed,
        rateLimited: s.limited,
      })),
    },
  };
}

const HISTORY_DAYS = 90;
const AWAY = 7 * DAY;
const edge = (plan, from, to, descending = false) => {
  let hit = null;
  scan(plan, from, to, {
    descending,
    settled: true,
    onRow: (_v, _e, ts) => {
      hit = descending ? Math.max(hit ?? ts, ts) : Math.min(hit ?? ts, ts);
    },
    stopAt: (m) =>
      hit != null &&
      (descending ? hit >= m * MIN + MAX_SPAN : hit <= (m + 1) * MIN),
  });
  return hit;
};

export async function bots(siteKey, opts, retention, { rules, revisions }) {
  const r = resolveRange(
    { range: opts.range ?? "7d", from: opts.from, to: opts.to },
    retention,
  );
  const now = Date.now();
  const from = opts.from != null ? Math.max(Number(opts.from), r.from) : r.from;
  const to = Math.min(r.to, now);
  const today = Math.floor(now / DAY) * DAY;
  const historyFrom = today - (HISTORY_DAYS - 1) * DAY;
  const plan = planFor(siteKey, []);
  const found = new Map();
  if (plan)
    eachEvent(plan, (tp, ev, x) => {
      const id = ev.type === "redeem" ? botId(ev.flags) : null;
      if (!id) return;
      if (!found.has(id)) found.set(id, []);
      found.get(id).push({ tp, ev, x });
    });
  const blockers = [...found.keys()].flatMap((id) => {
    const marks = botMarks(id);
    const rule = blockedBy(rules, marks);
    return rule ? [{ id, marks, rule: rule.id, info: rule }] : [];
  });
  const times = await blockedSince(revisions, blockers);
  const loads = new Map();
  const load = (a, b) => {
    const id = `${a}:${b}`;
    if (!loads.has(id)) loads.set(id, totalVolume(plan.model, a, b));
    return loads.get(id);
  };
  const daily =
    plan &&
    volumes(plan.model, historyFrom, now, DAY, historyFrom, HISTORY_DAYS);
  const list = [...found].map(([id, parts]) => {
    const vol = load(from, to);
    const blocker = blockers.find((b) => b.id === id);
    const since = blocker && times.get(id);
    const seen = compile(plan.model, [{ field: "bot", value: id }]);
    const mine = (ev) => blocker && ev.outcome === "block";
    const lets = (ev) => ev.outcome === "pass";
    const sum = (v, test) =>
      Math.round(
        parts.reduce(
          (a, { tp, ev, x }) => a + (test(ev) ? v[tp.t.p] * x : 0),
          0,
        ),
      );
    const any = () => true;
    const perDay = (test) =>
      Array.from({ length: HISTORY_DAYS }, (_, i) =>
        Math.round(
          parts.reduce(
            (a, { tp, ev, x }) =>
              a +
              (test(ev)
                ? daily[i * plan.model.classes.length + tp.t.p] * x
                : 0),
            0,
          ),
        ),
      );
    const history = perDay(any);
    const beforeRule = (i) => since && historyFrom + (i + 1) * DAY <= since;
    const stopsByRule = perDay(mine);
    const open = since > from ? load(from, Math.min(since, to)) : null;
    const guises = new Map();
    const networks = new Map();
    const countries = new Set();
    const cohorts = new Map();
    let n = 0;
    let passed = 0;
    for (const { tp, ev, x } of parts) {
      const c = tp.cohort;
      const w = vol[tp.t.p] * x;
      const through = lets(ev) ? w : open && mine(ev) ? open[tp.t.p] * x : 0;
      n += w;
      passed += through;
      countries.add(c.country);
      cohorts.set(c, (cohorts.get(c) ?? 0) + w);
      const g = `${c.browser}|${c.os}`;
      guises.set(g, {
        browser: c.browser,
        os: c.os,
        n: (guises.get(g)?.n ?? 0) + w,
      });
      const at = networks.get(c.asn);
      networks.set(c.asn, {
        asn: c.asn,
        org: c.org,
        n: (at?.n ?? 0) + w,
        passed: (at?.passed ?? 0) + through,
      });
    }
    const whole = (rows) =>
      rows
        .map((row) => ({
          ...row,
          n: Math.round(row.n),
          ...("passed" in row && { passed: Math.round(row.passed) }),
        }))
        .filter((row) => row.n)
        .sort((a, b) => b.n - a.n);
    const first = edge(seen, historyFrom, now) ?? now;
    const before = edge(seen, historyFrom, from, true);
    const start = edge(seen, from, now) ?? now;
    const nets = whole([...networks.values()]);
    const last = edge(seen, from, now, true) ?? now;
    const window = blocker && blockWindow(since, historyFrom, now);
    const side = (a, b, unruled) => {
      const v = load(a, b);
      return {
        n: sum(v, any),
        passed: sum(v, (ev) => lets(ev) || (unruled && mine(ev))),
      };
    };
    return {
      id,
      name: botName(id),
      marks: botMarks(id),
      n: Math.round(n),
      passed: Math.round(passed),
      ips: Math.round(
        [...cohorts].reduce(
          (a, [c, v]) => a + c.U * (1 - Math.exp(-v / c.U)),
          0,
        ),
      ),
      countries: countries.size,
      networkCount: nets.length,
      first,
      last,
      before,
      status:
        before == null ? "new" : start - before >= AWAY ? "back" : "active",
      guises: whole([...guises.values()]).slice(0, 5),
      networks: nets.slice(0, 5),
      history,
      passedHistory: perDay(lets).map((n, i) =>
        beforeRule(i) ? n + stopsByRule[i] : n,
      ),
      blockedHistory: perDay((ev) => ev.outcome === "block").map((n, i) =>
        beforeRule(i) ? n - stopsByRule[i] : n,
      ),
      block: blocker
        ? {
            ...blocker.info,
            since,
            from: window.from,
            stopped: sum(load(window.from, now), mine),
            last,
            compare: window.days
              ? {
                  days: window.days,
                  before: side(since - window.days * DAY, since, true),
                  after: side(since, since + window.days * DAY),
                }
              : null,
            disguise: null,
          }
        : null,
    };
  });
  const seen = list
    .filter((b) => b.history.some(Boolean))
    .map((b) => ({ ...b, n: b.history.reduce((a, n) => a + n, 0) }));
  for (const { id, block } of list) {
    if (!block) continue;
    const homes = new Set(found.get(id).map(({ tp }) => tp.cohort.asn));
    const match = disguisesOf(id, block.since, historyFrom, seen).find((b) =>
      found.get(b.id).some(({ tp }) => homes.has(tp.cohort.asn)),
    );
    if (!match) continue;
    const { first, n, shared } = match;
    const v = load(first, now);
    const passed = found
      .get(match.id)
      .reduce(
        (a, { tp, ev, x }) => a + (ev.outcome === "pass" ? v[tp.t.p] * x : 0),
        0,
      );
    block.disguise = {
      id: match.id,
      name: match.name,
      first,
      n,
      passed: Math.round(passed),
      shared,
    };
  }
  return {
    range: { from, to },
    history: { from: historyFrom, days: HISTORY_DAYS },
    bots: list
      .filter(
        (b) =>
          b.n >=
          (isSoftBot(b.id) && !b.blockedHistory.some(Boolean)
            ? MIN_SOFT_SOLVES
            : 1),
      )
      .sort((a, b) => b.n - a.n),
  };
}
