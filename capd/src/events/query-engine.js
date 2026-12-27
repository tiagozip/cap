import { createHash } from "node:crypto";
import {
  compileFilter,
  EXPLORE_FIELDS,
  EXPLORE_OPS,
  ExploreError,
  Params,
  READ_LIMITS,
  scanEvents,
} from "./queries.js";
import { COLUMNS, RESULT, siteKeyIn } from "./schema.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const QUERY_RANGES = {
  "15m": 15 * MIN,
  "1h": HOUR,
  "6h": 6 * HOUR,
  "24h": DAY,
  "7d": 7 * DAY,
  "30d": 30 * DAY,
  "90d": 90 * DAY,
  "1y": 365 * DAY,
};
export const QUERY_STEPS = {
  "1m": MIN,
  "5m": 5 * MIN,
  "15m": 15 * MIN,
  "1h": HOUR,
  "6h": 6 * HOUR,
  "1d": DAY,
  "7d": 7 * DAY,
};
export const QUERY_AGGS = [
  "count",
  "count_distinct",
  "sum",
  "avg",
  "min",
  "max",
  "p50",
  "p90",
  "p99",
  "rate",
];
export const QUERY_MAX_ROWS = 10_000;
export const QUERY_TIMEOUT_MS = READ_LIMITS.timeoutMs;
export const QUERY_BUDGET = { duckdb: 40e6, clickhouse: 2e9, d1: 3e6 };
const MAX_SELECT = 20;
const MAX_GROUPS = 4;
const MAX_ORDER = 4;
const TOP_MAX = 100;
const MAX_BUCKETS = 2_000;
export const MAX_OFFSET = 100_000;
const ALIAS = /^[a-z_][a-z0-9_]{0,39}$/;
const HAVING_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "between", "in"];
const PERCENTILE = { p50: 0.5, p90: 0.9, p99: 0.99 };
const AGG_FN = { sum: "sum", avg: "avg", min: "min", max: "max" };

const bad = (message) => {
  throw new ExploreError(message);
};

const TYPE = {
  string: "string",
  int: "number",
  nint: "number",
  nfloat: "number",
  array: "string[]",
};
const UNIQUE = new Set(["id", "token_id"]);
const HIGH = new Set(["ip", "ua", "fp", "account", "ts", "lat", "lon"]);

const accountEvent = (d) =>
  d.name === "clickhouse"
    ? "splitByChar(':', action)[1]"
    : d.name === "d1"
      ? "(CASE WHEN instr(action, ':') > 0 THEN substr(action, 1, instr(action, ':') - 1) ELSE action END)"
      : "split_part(action, ':', 1)";

const accountStep = (d) => {
  if (d.name === "clickhouse")
    return "arrayElement(splitByChar(':', action), 2)";
  if (d.name !== "d1") return "split_part(action, ':', 2)";
  const rest = "substr(action, instr(action, ':') + 1)";
  return `(CASE WHEN instr(action, ':') = 0 THEN '' WHEN instr(${rest}, ':') > 0 THEN substr(${rest}, 1, instr(${rest}, ':') - 1) ELSE ${rest} END)`;
};

const FIELDS = {
  ...Object.fromEntries(
    COLUMNS.filter(([name]) => name !== "site_key").map(([name, kind]) => [
      name,
      {
        type: TYPE[kind],
        kind,
        sql: () => name,
      },
    ]),
  ),
  outcome: { type: "string", kind: "string", sql: () => RESULT },
  score: {
    type: "number",
    kind: "nfloat",
    sql: () => "round(score * 100, 1)",
  },
  account_event: { type: "string", kind: "string", sql: accountEvent },
  account_step: { type: "string", kind: "string", sql: accountStep },
};

export const QUERY_FILTER_FIELDS = {
  ...EXPLORE_FIELDS,
  lat: { kind: "number", param: "Float64", nullable: true },
  lon: { kind: "number", param: "Float64", nullable: true },
  account_event: { kind: "string", expr: accountEvent },
  account_step: { kind: "string", expr: accountStep },
};

export const QUERY_FIELDS = Object.entries(FIELDS).map(([id, f]) => ({
  id,
  type: f.type,
  ...(UNIQUE.has(id) && { unique: true }),
  ...(HIGH.has(id) && { highCardinality: true }),
}));

export const QUERY_FILTER_OPS = Object.fromEntries(
  Object.entries(QUERY_FILTER_FIELDS).map(([id, def]) => [
    id,
    def.kind === "number"
      ? [...EXPLORE_OPS.number, "gte", "lte"]
      : EXPLORE_OPS[def.kind],
  ]),
);

const field = (name, use) => {
  if (typeof name !== "string" || !Object.hasOwn(FIELDS, name))
    bad(
      `Unknown field ${JSON.stringify(name)} in ${use}. describe_events lists the fields.`,
    );
  return FIELDS[name];
};

export const asTree = (node) =>
  node == null
    ? null
    : Array.isArray(node)
      ? node.length
        ? { $and: node }
        : null
      : node;

const widen = (n) => {
  if (!n || typeof n !== "object" || Array.isArray(n)) return n;
  if (Array.isArray(n.$and)) return { ...n, $and: n.$and.map(widen) };
  if (Array.isArray(n.$or)) return { ...n, $or: n.$or.map(widen) };
  if (n.op !== "gte" && n.op !== "lte") return n;
  return {
    $or: [
      { field: n.field, op: "eq", value: n.value },
      { field: n.field, op: n.op === "gte" ? "gt" : "lt", value: n.value },
    ],
    ...(n.off && { off: true }),
  };
};

export const compileWhere = (d, ps, node, lists) =>
  compileFilter(d, ps, widen(asTree(node)), lists, QUERY_FILTER_FIELDS);

const opsIn = (node, out = []) => {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const n of node) opsIn(n, out);
    return out;
  }
  for (const k of node.$and ?? node.$or ?? []) opsIn(k, out);
  if (node.op) out.push(node.op);
  return out;
};

const toMs = (v) =>
  typeof v === "number"
    ? v
    : typeof v === "string" && v.trim()
      ? /^\d+$/.test(v.trim())
        ? Number(v)
        : Date.parse(v)
      : Number.NaN;

export async function resolveQueryRange(spec, { retentionDays, firstTs }) {
  const now = Date.now();
  let from;
  let to;
  if (spec.from != null || spec.to != null) {
    from = toMs(spec.from);
    to = spec.to == null ? now : toMs(spec.to);
    if (!Number.isFinite(from) || !Number.isFinite(to))
      bad(
        "from and to take a Unix time in milliseconds or an ISO date such as 2026-11-27T00:00:00Z, and from is required with to.",
      );
  } else if (spec.range === "all") {
    from = (await firstTs()) ?? now - DAY;
    to = now;
  } else if (Object.hasOwn(QUERY_RANGES, spec.range ?? "")) {
    to = now;
    from = now - QUERY_RANGES[spec.range];
  } else
    bad(
      `Send a time range: range as one of ${[...Object.keys(QUERY_RANGES), "all"].join(", ")}, or from and to.`,
    );
  const floor = retentionDays > 0 ? now - retentionDays * DAY : 0;
  const clamped = from < floor;
  from = Math.floor(Math.max(from, floor));
  to = Math.ceil(Math.min(to, now + MIN));
  if (to <= from)
    bad(
      "The range is empty. to must come after from, and both must fall inside the event retention window.",
    );
  return { from, to, ...(clamped && { clamped: true }) };
}

const nonEmpty = (f, col) =>
  f.kind === "string"
    ? `${col} != ''`
    : f.kind === "nint" || f.kind === "nfloat"
      ? `${col} IS NOT NULL`
      : null;

const explodeFrom = (d, ps, prefix, where) => {
  const p = prefix ? ps.add(prefix) : null;
  if (d.name === "clickhouse")
    return {
      from: `events ${where}`,
      value: p
        ? `arrayJoin(arrayFilter(x -> startsWith(x, ${p}), flags))`
        : "arrayJoin(flags)",
    };
  if (d.name === "d1")
    return {
      from: `(SELECT e.*, fj.value AS fv FROM (SELECT * FROM events ${where}) AS e, json_each(e.flags) AS fj${p ? ` WHERE instr(fj.value, ${p}) = 1` : ""}) AS events`,
      value: "events.fv",
    };
  return {
    from: `(SELECT *, unnest(${p ? `list_filter(flags, lambda x: starts_with(x, ${p}))` : "flags"}) AS fv FROM events ${where}) AS events`,
    value: "events.fv",
  };
};

export function queryHash(value) {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("base64url")
    .slice(0, 22);
}

export function compileQuery(d, spec, { siteKey, from, to, lists }) {
  const ps = new Params(d);
  const baseWhere = () => {
    const parts = [
      siteKeyIn(ps, siteKey),
      `ts >= ${ps.add(from, "Int64")}`,
      `ts < ${ps.add(to, "Int64")}`,
    ];
    const f = compileWhere(d, ps, spec.where, lists);
    if (f) parts.push(f);
    return parts;
  };
  const filters = baseWhere();
  const reasons = [];
  let weight = 1;
  const cost = (w, why) => {
    weight += w;
    if (!reasons.includes(why)) reasons.push(why);
  };
  const scanCost = (node, where) => {
    for (const op of opsIn(node))
      if (op === "regex" || op === "contains" || op === "ncontains")
        cost(0.5, `a ${op} filter${where}`);
  };
  scanCost(spec.where, "");

  const groupsIn = spec.groupBy == null ? [] : [spec.groupBy].flat();
  if (groupsIn.length > MAX_GROUPS)
    bad(`groupBy takes up to ${MAX_GROUPS} entries.`);
  const outputs = [];
  const named = new Set();
  const nameOf = (wanted, fallback) => {
    const name = wanted ?? fallback;
    if (!ALIAS.test(name))
      bad(
        `${JSON.stringify(name)} isn't a valid column name. Use lowercase letters, digits and underscores.`,
      );
    if (named.has(name))
      bad(`Two columns are named ${name}. Give one a different as.`);
    named.add(name);
    return name;
  };
  let explode = null;
  const groups = groupsIn.map((g) => {
    if (typeof g === "string" && (g === "flag" || g === "signal")) {
      if (explode) bad("groupBy can split by flag or signal only once.");
      explode = g === "signal" ? "signal:" : "";
      cost(1, `grouping by ${g}`);
      return { name: nameOf(null, g), type: "string", explode: true };
    }
    if (typeof g === "string") {
      const f = field(g, "groupBy");
      if (f.type === "string[]")
        bad("Group by flag or signal to split events by their flags.");
      if (UNIQUE.has(g))
        bad(
          `Every event has its own ${g}, so grouping by it makes one group per event. Leave out groupBy to list events.`,
        );
      if (HIGH.has(g))
        cost(
          0.5,
          `grouping by ${g}, which has many values. { top: "${g}", n } is cheaper`,
        );
      return { name: nameOf(null, g), type: f.type, sql: f.sql(d) };
    }
    if (g && typeof g === "object" && g.bucket === "time") {
      const every = g.every ?? "1h";
      const step = Object.hasOwn(QUERY_STEPS, every) ? QUERY_STEPS[every] : 0;
      if (!step)
        bad(
          `every takes ${Object.keys(QUERY_STEPS).join(", ")}, not ${JSON.stringify(g.every)}.`,
        );
      const buckets = Math.ceil((to - from) / step);
      if (buckets > MAX_BUCKETS)
        bad(
          `every ${g.every} makes ${buckets.toLocaleString("en")} time buckets over this range, and the limit is ${MAX_BUCKETS.toLocaleString("en")}. Use a longer step or a shorter range.`,
        );
      return {
        name: nameOf(g.as, "time"),
        type: "number",
        sql: d.bucket(ps.add(step, "Int64")),
        time: true,
      };
    }
    if (g && typeof g === "object" && typeof g.top === "string") {
      const f = field(g.top, "groupBy top");
      if (f.type === "string[]" || UNIQUE.has(g.top))
        bad(`top can't use ${g.top}. Pick a field like ip, country or asn.`);
      const n = Number(g.n ?? 10);
      if (!Number.isInteger(n) || n < 1 || n > TOP_MAX)
        bad(`top takes n from 1 to ${TOP_MAX}.`);
      const col = f.sql(d);
      cost(1, `top ${n} ${g.top}`);
      scanCost(spec.where, ` repeated for top ${g.top}`);
      filters.push(
        `${col} IN (SELECT ${col} FROM events WHERE ${baseWhere().join(" AND ")} GROUP BY ${col} ORDER BY count(*) DESC LIMIT ${n})`,
      );
      return { name: nameOf(g.as, g.top), type: f.type, sql: col };
    }
    return bad(
      'Each groupBy entry is a field name, { bucket: "time", every: "1h" } or { top: "ip", n: 10 }.',
    );
  });

  const where = `WHERE ${filters.join(" AND ")}`;
  const ex = explode == null ? null : explodeFrom(d, ps, explode, where);
  for (const g of groups)
    if (g.explode)
      g.sql = explode ? `substr(${ex.value}, ${explode.length + 1})` : ex.value;

  const selectIn = spec.select == null ? [] : [spec.select].flat();
  if (selectIn.length > MAX_SELECT)
    bad(`select takes up to ${MAX_SELECT} entries.`);
  const items = selectIn.map((s) => (typeof s === "string" ? { field: s } : s));
  for (const s of items)
    if (!s || typeof s !== "object" || (!s.field && !s.agg))
      bad(
        'Each select entry is { field: "ip" } or { agg: "count", as: "events" }.',
      );
  const aggregate = groups.length > 0 || items.some((s) => s.agg);
  if (aggregate && !items.some((s) => s.agg))
    items.push({ agg: "count", as: "events" });

  if (aggregate) {
    for (const g of groups)
      if (!items.some((s) => !s.agg && (s.field === g.name || s.as === g.name)))
        outputs.push(g);
    for (const s of items) {
      if (!s.agg) {
        const g = groups.find((x) => x.name === s.field || x.name === s.as);
        if (!g)
          bad(
            `${s.field} is in select but not in groupBy. Add it to groupBy, or wrap it in an aggregate such as { agg: "count_distinct", field: "${s.field}" }.`,
          );
        if (!outputs.includes(g)) outputs.push(g);
        continue;
      }
      if (!QUERY_AGGS.includes(s.agg))
        bad(
          `agg takes ${QUERY_AGGS.join(", ")}, not ${JSON.stringify(s.agg)}.`,
        );
      const f = s.field == null ? null : field(s.field, `${s.agg}`);
      if (f?.type === "string[]")
        bad(
          `${s.agg} can't read flags. Group by flag or signal, or filter with { field: "signal", op: "eq", value: "..." }.`,
        );
      const cond = s.where == null ? null : compileWhere(d, ps, s.where, lists);
      scanCost(s.where, ` in ${s.agg}`);
      const col = f?.sql(d);
      const name = nameOf(
        s.as,
        s.field ? `${s.agg}_${s.field}` : s.agg === "count" ? "events" : s.agg,
      );
      const both = (...xs) => xs.filter(Boolean).join(" AND ");
      let sql;
      if (s.agg === "count") {
        const c = both(f && nonEmpty(f, col), cond);
        sql = c ? `sum(CASE WHEN ${c} THEN 1 ELSE 0 END)` : "count(*)";
      } else if (s.agg === "count_distinct") {
        if (!f) bad("count_distinct needs a field.");
        if (UNIQUE.has(s.field) || HIGH.has(s.field))
          cost(1, `count_distinct of ${s.field}`);
        else cost(0.25, `count_distinct of ${s.field}`);
        const c = both(nonEmpty(f, col), cond);
        sql = c
          ? `count(DISTINCT CASE WHEN ${c} THEN ${col} END)`
          : `count(DISTINCT ${col})`;
      } else if (s.agg === "rate") {
        if (!cond)
          bad(
            "rate needs a where: it returns the share of events, from 0 to 1, that match it.",
          );
        sql = `avg(CASE WHEN ${cond} THEN 1.0 ELSE 0.0 END)`;
      } else {
        if (f?.type !== "number")
          bad(
            `${s.agg} needs a number field, such as solve_ms, score, risk_ato or risk_abuse.`,
          );
        const x = cond ? `CASE WHEN ${cond} THEN ${col} END` : col;
        if (PERCENTILE[s.agg]) {
          if (d.name === "d1")
            bad(
              "Percentiles aren't available on D1 storage. Use avg, min or max.",
            );
          cost(0.5, `the ${s.agg} percentile`);
          sql =
            d.name === "clickhouse"
              ? `quantile(${PERCENTILE[s.agg]})(${x})`
              : `quantile_cont(${x}, ${PERCENTILE[s.agg]})`;
        } else sql = `${AGG_FN[s.agg]}(${x})`;
      }
      outputs.push({ name, type: "number", sql, agg: true });
    }
  } else {
    const fields = items.length
      ? items.map((s) => {
          if (s.field === "flag" || s.field === "signal")
            bad(
              "To list flags, select flags. flag and signal are for groupBy.",
            );
          const f = field(s.field, "select");
          return {
            name: nameOf(s.as, s.field),
            type: f.type,
            sql: f.sql(d),
          };
        })
      : [
          "ts",
          "id",
          "type",
          "outcome",
          "reason",
          "ip",
          "country",
          "asn_org",
          "fp",
          "account",
          "action",
          "rule",
          "flags",
          "risk_ato",
          "risk_abuse",
        ].map((n) => ({
          name: nameOf(null, n),
          type: FIELDS[n].type,
          sql: FIELDS[n].sql(d),
        }));
    outputs.push(...fields);
  }
  outputs.forEach((o, i) => {
    o.alias = `c${i}`;
  });
  const byName = new Map(outputs.map((o) => [o.name, o]));

  let having = null;
  if (spec.having != null) {
    if (!aggregate)
      bad("having filters groups. Without groupBy or an aggregate, use where.");
    const walk = (n, depth) => {
      if (!n || typeof n !== "object" || depth > 3)
        bad("having is a tree of $and and $or groups of { field, op, value }.");
      if (Array.isArray(n)) return walk({ $and: n }, depth);
      const kids = n.$and ?? n.$or;
      if (kids) {
        if (!Array.isArray(kids) || kids.length > 10)
          bad("A having group takes a list of up to 10 entries.");
        const parts = kids.map((k) => walk(k, depth + 1));
        return parts.length
          ? `(${parts.join(n.$and ? " AND " : " OR ")})`
          : "1 = 1";
      }
      const o = byName.get(n.field);
      if (!o)
        bad(
          `having refers to ${JSON.stringify(n.field)}, which isn't a column of the result. Use a select as name or a groupBy field.`,
        );
      if (!HAVING_OPS.includes(n.op))
        bad(`having takes the ops ${HAVING_OPS.join(", ")}.`);
      const v = (x) => {
        if (o.type === "number") {
          const num = Number(x);
          if (x === "" || x == null || !Number.isFinite(num))
            bad(`having on ${n.field} needs a number.`);
          return ps.add(
            Math.min(
              Number.MAX_SAFE_INTEGER,
              Math.max(-Number.MAX_SAFE_INTEGER, num),
            ),
            "Float64",
          );
        }
        if (typeof x !== "string" || x.length > 200)
          bad(`having on ${n.field} needs text.`);
        return ps.add(x);
      };
      const sym = {
        eq: "=",
        neq: "!=",
        gt: ">",
        gte: ">=",
        lt: "<",
        lte: "<=",
      };
      if (sym[n.op]) return `${o.sql} ${sym[n.op]} ${v(n.value)}`;
      if (n.op === "between") {
        if (!Array.isArray(n.value) || n.value.length !== 2)
          bad("between takes [low, high].");
        return `(${o.sql} >= ${v(n.value[0])} AND ${o.sql} <= ${v(n.value[1])})`;
      }
      if (!Array.isArray(n.value) || !n.value.length || n.value.length > 100)
        bad("in takes a list of up to 100 values.");
      return `${o.sql} IN (${n.value.map(v).join(", ")})`;
    };
    having = walk(spec.having, 0);
  }

  const orderIn = spec.orderBy == null ? [] : [spec.orderBy].flat();
  if (orderIn.length > MAX_ORDER)
    bad(`orderBy takes up to ${MAX_ORDER} entries.`);
  const order = orderIn.map((o) => {
    const [name, dir] =
      typeof o === "string"
        ? o.startsWith("-")
          ? [o.slice(1), "desc"]
          : [o, "asc"]
        : [o?.field, o?.dir ?? "asc"];
    if (dir !== "asc" && dir !== "desc") bad("dir takes asc or desc.");
    const out = byName.get(name);
    if (out) return `${out.alias} ${dir.toUpperCase()}`;
    if (aggregate)
      bad(
        `orderBy refers to ${JSON.stringify(name)}, which isn't a column of the result.`,
      );
    const f = field(name, "orderBy");
    if (f.type === "string[]") bad("orderBy can't sort by flags.");
    return `${f.sql(d)} ${dir.toUpperCase()}`;
  });
  if (!order.length) {
    const time = outputs.find((o) => o.time);
    const firstAgg = outputs.find((o) => o.agg);
    if (!aggregate) order.push("ts DESC");
    else if (time && groups.length === 1) order.push(`${time.alias} ASC`);
    else if (firstAgg) order.push(`${firstAgg.alias} DESC`);
    else order.push(`${outputs[0].alias} ASC`);
  }

  const limit = spec.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > QUERY_MAX_ROWS)
    bad(`limit takes 1 to ${QUERY_MAX_ROWS.toLocaleString("en")}.`);
  const offset = spec.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) bad("offset takes 0 or more.");
  if (offset > MAX_OFFSET)
    bad(
      `Pages stop ${MAX_OFFSET.toLocaleString("en")} rows in. Narrow the range or the filter instead.`,
    );

  const select = outputs.map((o) => `${o.sql} AS ${o.alias}`).join(", ");
  const groupSql = groups.length
    ? ` GROUP BY ${groups.map((g) => outputs.find((o) => o === g)?.alias ?? g.sql).join(", ")}`
    : "";
  const sql = `SELECT ${select} FROM ${ex ? ex.from : `events ${where}`}${groupSql}${having ? ` HAVING ${having}` : ""} ORDER BY ${order.join(", ")} LIMIT ${limit + 1}${offset ? ` OFFSET ${offset}` : ""}`;
  return {
    sql,
    params: ps.values,
    columns: outputs.map((o) => ({ name: o.name, type: o.type })),
    limit,
    weight,
    reasons,
  };
}

const present = (type, v) => {
  if (v == null) return null;
  if (type === "number") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (type === "string[]") {
    if (Array.isArray(v)) return v;
    try {
      return JSON.parse(v || "[]");
    } catch {
      return [];
    }
  }
  return v === "" ? null : String(v);
};

export async function estimateScan(store, { siteKey, from, to }) {
  const ps = new Params(store.dialect);
  const [row] = await store.query(
    `SELECT count(*) AS n FROM events WHERE ${siteKeyIn(ps, siteKey)} AND ts >= ${ps.add(from, "Int64")} AND ts < ${ps.add(to, "Int64")}`,
    ps.values,
    READ_LIMITS,
  );
  return Number(row?.n) || 0;
}

export async function checkBudget(store, ctx) {
  const scanned = await estimateScan(store, ctx);
  const budget = QUERY_BUDGET[store.kind] ?? QUERY_BUDGET.duckdb;
  if (scanned > budget)
    bad(
      `This would read about ${scanned.toLocaleString("en")} events, over the limit of ${budget.toLocaleString("en")} on this storage. Pick a shorter range.`,
    );
  return scanned;
}

export async function runQuery(store, spec, ctx) {
  const started = Date.now();
  const compiled = compileQuery(store.dialect, spec, ctx);
  const scanned = await estimateScan(store, ctx);
  const cost = Math.round(scanned * compiled.weight);
  const budget = QUERY_BUDGET[store.kind] ?? QUERY_BUDGET.duckdb;
  if (cost > budget)
    bad(
      `This query would read about ${scanned.toLocaleString("en")} events${compiled.reasons.length ? ` with ${compiled.reasons.join(", ")}` : ""}, which costs ${cost.toLocaleString("en")} against a limit of ${budget.toLocaleString("en")} on this storage. Pick a shorter range, use { top: field, n } instead of grouping by a busy field, or drop count_distinct.`,
    );
  const raw = await (compiled.weight > 1
    ? scanEvents(store, compiled.sql, compiled.params, ctx.siteKey)
    : store.query(compiled.sql, compiled.params, READ_LIMITS));
  const more = raw.length > compiled.limit;
  const rows = raw.slice(0, compiled.limit).map((r) => {
    const out = {};
    compiled.columns.forEach((c, i) => {
      out[c.name] = present(c.type, r[`c${i}`]);
    });
    return out;
  });
  return {
    columns: compiled.columns,
    rows,
    more,
    estimate: { events: scanned, cost, budget },
    ms: Date.now() - started,
  };
}

export async function matchedEntities(
  store,
  { siteKey, from, to, where, lists, column, cap },
) {
  const d = store.dialect;
  const filtered = (ps) => {
    const parts = [
      siteKeyIn(ps, siteKey),
      `ts >= ${ps.add(from, "Int64")}`,
      `ts < ${ps.add(to, "Int64")}`,
    ];
    const f = compileWhere(d, ps, where, lists);
    if (f) parts.push(f);
    return `WHERE ${parts.join(" AND ")}`;
  };
  const ps1 = new Params(d);
  const ps2 = new Params(d);
  const [[counts], rows] = await Promise.all([
    scanEvents(
      store,
      `SELECT count(*) AS events, count(DISTINCT CASE WHEN account != '' THEN account END) AS users, count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices, count(DISTINCT CASE WHEN ip != '' THEN ip END) AS ips FROM events ${filtered(ps1)}`,
      ps1.values,
      siteKey,
    ),
    scanEvents(
      store,
      `SELECT ${column} AS v, max(ts) AS last FROM events ${filtered(ps2)} AND ${column} != '' GROUP BY ${column} ORDER BY last DESC LIMIT ${cap + 1}`,
      ps2.values,
      siteKey,
    ),
  ]);
  const values = rows.map((r) => String(r.v));
  return {
    events: Number(counts?.events) || 0,
    users: Number(counts?.users) || 0,
    devices: Number(counts?.devices) || 0,
    ips: Number(counts?.ips) || 0,
    values,
    hash: queryHash([...values].sort()),
  };
}

export const EXAMPLE_QUERIES = [
  {
    title: "Failed logins per hour over the last day",
    query: {
      range: "24h",
      where: { field: "action", op: "starts", value: "login:failed" },
      groupBy: [{ bucket: "time", every: "1h" }],
      select: [{ agg: "count", as: "failures" }],
    },
  },
  {
    title: "Networks with the most distinct accounts failing to log in",
    query: {
      range: "1h",
      where: { field: "account_event", op: "eq", value: "login" },
      groupBy: ["asn", "asn_org"],
      select: [
        {
          agg: "count_distinct",
          field: "account",
          where: { field: "account_step", op: "eq", value: "failed" },
          as: "accounts_failed",
        },
        {
          agg: "rate",
          where: { field: "account_step", op: "eq", value: "failed" },
          as: "fail_rate",
        },
      ],
      having: { field: "accounts_failed", op: "gte", value: 5 },
      orderBy: [{ field: "accounts_failed", dir: "desc" }],
      limit: 20,
    },
  },
  {
    title: "Signals that fired on blocked events, by country",
    query: {
      range: "7d",
      where: { field: "outcome", op: "eq", value: "block" },
      groupBy: ["signal", { top: "country", n: 5 }],
      select: [{ agg: "count", as: "events" }],
    },
  },
  {
    title: "Solve time percentiles per browser",
    query: {
      range: "24h",
      where: [
        { field: "type", op: "eq", value: "redeem" },
        { field: "solve_ms", op: "exists" },
      ],
      groupBy: ["browser"],
      select: [
        { agg: "p50", field: "solve_ms" },
        { agg: "p99", field: "solve_ms" },
        { agg: "count", as: "solves" },
      ],
    },
  },
  {
    title: "The 50 riskiest recent account events",
    query: {
      range: "24h",
      where: { field: "risk_ato", op: "gte", value: 70 },
      select: ["ts", "account", "action", "ip", "country", "risk_ato", "flags"],
      orderBy: [{ field: "risk_ato", dir: "desc" }],
      limit: 50,
    },
  },
];
