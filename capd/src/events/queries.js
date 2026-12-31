import { RE2JS } from "re2js";
import { scopeOf } from "../account/scope.js";
import {
  botMarks,
  botMask,
  isSoftBot,
  MIN_SOFT_SOLVES,
  tellingMask,
} from "../policy/bots.js";
import { hasMark, marksOf } from "./marks.js";
import {
  COLUMN_NAMES,
  presentEvent,
  RESULT,
  SCORED,
  siteKeyIn,
} from "./schema.js";

const columnOf = (field) => (field === "outcome" ? RESULT : field);

const INT_FIELDS = new Set(["asn"]);
const OWN_MATCH = new Set(["bot", "outcome", "flag", "action"]);

export class Params {
  constructor(dialect) {
    this.dialect = dialect;
    this.values = {};
    this.n = 0;
  }

  add(value, type = "String") {
    const name = `p${this.n++}`;
    this.values[name] = value;
    return this.dialect.param(name, type);
  }
}

const namedValue = (d, ps, field, v) => {
  if (field === "bot")
    return `(${["type = 'redeem'", ...botMarks(String(v)).map((mark) => hasMark(d, mark)), `${marksOf(d)} = ${ps.add(botMask(String(v)) || -1, "Int64")}`].join(" AND ")})`;
  if (field === "outcome" && v === "flagged")
    return `(type = 'redeem' AND outcome = 'pass' AND ${d.flagged})`;
  if (field === "outcome" && v === "allowed")
    return `(${RESULT} = 'pass' AND NOT (type = 'redeem' AND ${d.flagged}))`;
  return null;
};

const asksForGate = (n) =>
  Array.isArray(n)
    ? n.some(asksForGate)
    : !!n &&
      typeof n === "object" &&
      !n.off &&
      ((n.field === "type" &&
        (n.op === "eq" || n.op === "in") &&
        [n.value].flat().includes("gate")) ||
        asksForGate(n.$and ?? n.$or));

export function buildWhere(d, ps, { siteKey, from, to, filters = [], q }) {
  const clauses = [];
  if (siteKey) clauses.push(siteKeyIn(ps, siteKey));
  else if (d.everySite) clauses.push(d.everySite);
  if (
    !filters.some((f) =>
      f.tree ? asksForGate(f.tree) : f.field === "type" && !f.neg,
    )
  )
    clauses.push("type != 'gate'");
  if (from != null) clauses.push(`ts >= ${ps.add(from, "Int64")}`);
  if (to != null) clauses.push(`ts < ${ps.add(to, "Int64")}`);

  const groups = new Map();
  for (const f of filters) {
    if (f.tree) {
      const compiled = compileFilter(d, ps, f.tree, f.lists);
      if (compiled) clauses.push(compiled);
      continue;
    }
    const key = `${f.field}:${f.neg ? 1 : 0}`;
    if (!groups.has(key)) groups.set(key, { ...f, values: [] });
    groups.get(key).values.push(f.value);
  }

  for (const { field, neg, values } of groups.values()) {
    if (values.length > 1 && !OWN_MATCH.has(field)) {
      const listed = values.map((v) =>
        INT_FIELDS.has(field)
          ? ps.add(Number(v) || 0, "UInt32")
          : ps.add(String(v)),
      );
      clauses.push(`${neg ? "NOT " : ""}(${field} IN (${listed.join(", ")}))`);
      continue;
    }
    const parts = values.map((v) => {
      if (field === "flag") return d.flagHas(ps.add(String(v)));
      const known = namedValue(d, ps, field, v);
      if (known) return known;
      if (field === "action")
        return `(action = ${ps.add(String(v))} OR ${d.startsWith("action", ps.add(`${v}:`))})`;
      if (INT_FIELDS.has(field))
        return `${field} = ${ps.add(Number(v) || 0, "UInt32")}`;
      const column = v === "pass" || v === "fail" ? columnOf(field) : field;
      return `${column} = ${ps.add(String(v))}`;
    });
    const joined = `(${parts.join(" OR ")})`;
    clauses.push(neg ? `NOT ${joined}` : joined);
  }

  if (q) {
    const fx = textFns(d);
    clauses.push(
      `(${d.startsWith("ip", ps.add(q))} OR id = ${ps.add(q)} OR token_id = ${ps.add(q)} OR ${fx.contains("ua", ps.add(q))} OR ${fx.contains("asn_org", ps.add(q))})`,
    );
  }

  return clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
}

const ACCOUNT_SORTS = {
  last: "last",
  login: "last_ok",
  failed: "failed_24h",
  attempts: "attempts",
  challenged: "last_challenge",
  networks: "networks",
};

const flagList = (f) => {
  if (Array.isArray(f)) return f;
  if (typeof f === "string") {
    try {
      return JSON.parse(f);
    } catch {
      return [];
    }
  }
  return [...(f ?? [])];
};

const when = (cond, value = "1") =>
  `sum(CASE WHEN ${cond} THEN ${value} ELSE 0 END)`;

const hasColumn = (c) => COLUMN_NAMES.includes(c);

const TEXT_FIELDS = [
  "id",
  "site_key",
  "type",
  "outcome",
  "reason",
  "ip",
  "country",
  "city",
  "asn_org",
  "ua",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "fp",
  "protocol",
  "verdict",
  "agent",
  "agent_confidence",
  "rule",
  "token_id",
  "account",
  "action",
  "path",
];

export const EXPLORE_FIELDS = {
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, { kind: "string" }])),
  outcome: { kind: "string", expr: () => RESULT },
  ts: { kind: "number", param: "Int64" },
  asn: { kind: "number", param: "Int64" },
  solve_ms: { kind: "number", param: "Int64", nullable: true },
  agent_verified: { kind: "number", param: "Int64" },
  score: { kind: "number", param: "Float32", nullable: true, scale: 100 },
  ...(hasColumn("risk_ato") && {
    risk_ato: { kind: "number", param: "Int64", nullable: true },
  }),
  ...(hasColumn("risk_abuse") && {
    risk_abuse: { kind: "number", param: "Int64", nullable: true },
  }),
  flag: { kind: "flag", prefix: "" },
  signal: { kind: "flag", prefix: "signal:" },
  bot: { kind: "bot" },
  list: { kind: "list" },
};

export const EXPLORE_OPS = {
  string: [
    "eq",
    "neq",
    "in",
    "nin",
    "contains",
    "ncontains",
    "starts",
    "ends",
    "regex",
    "exists",
  ],
  number: ["eq", "neq", "in", "nin", "gt", "lt", "between", "exists"],
  flag: ["eq", "neq", "in", "nin", "contains", "starts", "exists"],
  bot: ["eq", "neq"],
  list: ["on", "noton"],
};

const LIST_COLUMNS = {
  ip: ["ip", "String"],
  visitor: ["fp", "String"],
  account: ["account", "String"],
  country: ["country", "String"],
  asn: ["asn", "Int64"],
  org: ["lower(asn_org)", "String"],
};

export const LIST_KINDS = [
  ...Object.keys(LIST_COLUMNS),
  "ua",
  "origin",
  "lang",
];

export const EXPLORE_GROUPS = [
  "account",
  "fp",
  "ip",
  "country",
  "asn",
  "browser",
  "os",
  "action",
  "outcome",
  "rule",
];

const GROUP_EXTRA = {
  asn: "max(asn_org) AS label",
  ip: "max(country) AS g_country, max(asn_org) AS label",
  fp: "max(browser) AS g_browser, max(os) AS g_os, max(country) AS g_country",
  account: "max(country) AS g_country",
};

const GROUP_SORTS = {
  events: "events",
  users: "users",
  devices: "devices",
  ips: "ips",
  last: "last",
  ato: "ato DESC NULLS LAST, events",
  abuse: "abuse DESC NULLS LAST, events",
};

export class ExploreError extends Error {
  status = 400;
}

export const READ_LIMITS = { timeoutMs: 15_000, maxMemory: 2 * 1024 ** 3 };

const createGate = (slots) => {
  let free = slots;
  const running = new Map();
  const waiting = [];
  const fair = (owner) =>
    !running.get(owner) || waiting.every((w) => w.owner === owner);
  const pump = () => {
    while (free > 0) {
      const next = waiting.find((w) => fair(w.owner));
      if (!next) return;
      waiting.splice(waiting.indexOf(next), 1);
      clearTimeout(next.timer);
      free--;
      running.set(next.owner, (running.get(next.owner) ?? 0) + 1);
      next.resolve();
    }
  };
  return async (owner, fn, waitMs) => {
    await new Promise((resolve, reject) => {
      const entry = { owner, resolve };
      entry.timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        pump();
        reject(
          Object.assign(
            new Error(
              "Cap is busy with other queries. Try again in a few seconds.",
            ),
            { status: 503 },
          ),
        );
      }, waitMs);
      waiting.push(entry);
      pump();
    });
    try {
      return await fn();
    } finally {
      free++;
      const left = running.get(owner) - 1;
      if (left) running.set(owner, left);
      else running.delete(owner);
      pump();
    }
  };
};

const gates = new WeakMap();

export const scanEvents = async (store, sql, params, siteKey) => {
  if (!gates.has(store))
    gates.set(store, createGate(store.kind === "duckdb" ? 2 : 4));
  const owner = siteKey ? await scopeOf([siteKey].flat()[0]) : "";
  return gates.get(store)(
    owner,
    () => store.query(sql, params, READ_LIMITS),
    READ_LIMITS.timeoutMs,
  );
};

const bad = (message) => {
  throw new ExploreError(message);
};

const LIMITS = { leaves: 40, depth: 4, children: 20, values: 100, length: 200 };
const D1_VALUES = 50;

const nonEmpty = (col) =>
  EXPLORE_FIELDS[col]?.kind === "number" ? `${col} != 0` : `${col} != ''`;

const distinct = (col) =>
  `count(DISTINCT CASE WHEN ${col} != '' THEN ${col} END)`;

const counted = (where, col, skipEmpty = true) =>
  `(SELECT count(*) FROM (SELECT ${col} FROM events ${skipEmpty ? (where ? `${where} AND ${col} != ''` : `WHERE ${col} != ''`) : where} GROUP BY ${col}) AS seen)`;

const textFns = (d) => {
  const ch = d.name === "clickhouse";
  const d1 = d.name === "d1";
  return {
    host: (c) =>
      ch
        ? `lower(splitByChar(':', ${c})[1])`
        : d1
          ? `lower(substr(${c}, 1, instr(${c} || ':', ':') - 1))`
          : `lower(split_part(${c}, ':', 1))`,
    contains: (c, p) =>
      ch
        ? `positionCaseInsensitive(${c}, ${p}) > 0`
        : d1
          ? `instr(lower(${c}), lower(${p})) > 0`
          : `contains(lower(${c}), lower(${p}))`,
    ends: (c, p) =>
      ch
        ? `endsWith(${c}, ${p})`
        : d1
          ? `substr(${c}, -length(${p})) = ${p}`
          : `ends_with(${c}, ${p})`,
    regex: d1
      ? null
      : (c, p) => (ch ? `match(${c}, ${p})` : `regexp_matches(${c}, ${p})`),
    anyFlag: (pred) =>
      ch
        ? `arrayExists(x -> ${pred("x")}, flags)`
        : d1
          ? `EXISTS (SELECT 1 FROM json_each(events.flags) WHERE ${pred("value")})`
          : `len(list_filter(flags, lambda x: ${pred("x")})) > 0`,
  };
};

const text = (v) => {
  if (typeof v !== "string" && typeof v !== "number")
    bad("Filter values must be text or numbers");
  const s = String(v);
  if (s.length > LIMITS.length) bad("A filter value is too long");
  return s;
};

const list = (v, d) => {
  if (!Array.isArray(v) || !v.length) bad("This filter needs a list of values");
  if (v.length > (d.name === "d1" ? D1_VALUES : LIMITS.values))
    bad("A filter has too many values");
  return v;
};

const number = (v, def) => {
  const n = Number(v);
  if (v === "" || v == null || !Number.isFinite(n))
    bad("This filter needs a number");
  if (Math.abs(n) > Number.MAX_SAFE_INTEGER) bad("A filter number is too big");
  return def.scale ? n / def.scale : def.param === "Int64" ? Math.trunc(n) : n;
};

function compileLeaf(d, ps, fx, { field, op, value }) {
  const def = Object.hasOwn(fx.fields, field) ? fx.fields[field] : null;
  if (!def) bad(`Unknown field ${field}`);
  const col = def.expr?.(d) ?? field;
  if (!EXPLORE_OPS[def.kind].includes(op))
    bad(`${field} can't use the ${op} operator`);
  const off = op === "exists" && value === false;

  if (def.kind === "list") {
    const items = fx.lists?.[text(value)];
    if (!items) bad("That list doesn't exist");
    const parts = Object.entries(LIST_COLUMNS)
      .filter(([kind]) => items[kind]?.length)
      .map(
        ([kind, [col, type]]) =>
          `${col} IN (${items[kind].map((v) => ps.add(v, type)).join(", ")})`,
      );
    for (const host of items.origin ?? []) {
      const col = fx.host("origin");
      parts.push(`${col} = ${ps.add(host)}`, fx.ends(col, ps.add(`.${host}`)));
    }
    for (const tag of items.lang ?? [])
      parts.push(
        `lower(lang) = ${ps.add(tag)}`,
        d.startsWith("lower(lang)", ps.add(`${tag}-`)),
      );
    for (const needle of items.ua ?? [])
      parts.push(fx.contains("ua", ps.add(needle)));
    const any = parts.length ? `(${parts.join(" OR ")})` : "1 = 0";
    return op === "noton" ? `NOT ${any}` : any;
  }

  if (def.kind === "flag") {
    const one = (v) => d.flagHas(ps.add(`${def.prefix}${text(v)}`));
    const any = (vs) => `(${list(vs, d).map(one).join(" OR ")})`;
    if (op === "eq") return one(value);
    if (op === "neq") return `NOT ${one(value)}`;
    if (op === "in") return any(value);
    if (op === "nin") return `NOT ${any(value)}`;
    if (op === "starts") {
      const p = ps.add(`${def.prefix}${text(value)}`);
      return fx.anyFlag((x) => d.startsWith(x, p));
    }
    if (op === "contains") {
      const p = ps.add(text(value));
      const pre = def.prefix ? ps.add(def.prefix) : null;
      return fx.anyFlag((x) =>
        pre
          ? `${d.startsWith(x, pre)} AND ${fx.contains(x, p)}`
          : fx.contains(x, p),
      );
    }
    const some = def.prefix
      ? fx.anyFlag((x) => d.startsWith(x, ps.add(def.prefix)))
      : d.flagged;
    return off ? `NOT (${some})` : some;
  }

  if (def.kind === "number") {
    const p = (v) => ps.add(number(v, def), def.param);
    if (op === "eq") return `${col} = ${p(value)}`;
    if (op === "neq") return `${col} != ${p(value)}`;
    if (op === "gt") return `${col} > ${p(value)}`;
    if (op === "lt") return `${col} < ${p(value)}`;
    if (op === "in" || op === "nin")
      return `${col} ${op === "nin" ? "NOT IN" : "IN"} (${list(value, d).map(p).join(", ")})`;
    if (op === "between") {
      if (!Array.isArray(value) || value.length !== 2)
        bad("Between needs two numbers");
      return `(${col} >= ${p(value[0])} AND ${col} <= ${p(value[1])})`;
    }
    const some = def.nullable ? `${col} IS NOT NULL` : `${col} != 0`;
    return off ? `NOT (${some})` : some;
  }

  const p = (v) => ps.add(text(v));
  if (op === "eq" || op === "neq") {
    const known = namedValue(d, ps, field, value);
    if (known) return op === "neq" ? `NOT ${known}` : known;
  }
  if (op === "eq") return `${col} = ${p(value)}`;
  if (op === "neq") return `${col} != ${p(value)}`;
  if (op === "in" || op === "nin")
    return `${col} ${op === "nin" ? "NOT IN" : "IN"} (${list(value, d).map(p).join(", ")})`;
  if (op === "contains") return fx.contains(col, p(value));
  if (op === "ncontains") return `NOT ${fx.contains(col, p(value))}`;
  if (op === "starts") return d.startsWith(col, p(value));
  if (op === "ends") return fx.ends(col, p(value));
  if (op === "regex") {
    if (!fx.regex) bad("Regex filters aren't available on this storage");
    const pattern = text(value);
    try {
      new RegExp(pattern);
    } catch {
      bad("This regex isn't valid");
    }
    let runs = !/(?<!\\)\(\?</.test(pattern);
    try {
      RE2JS.compile(pattern);
    } catch {
      runs = false;
    }
    if (!runs)
      bad(
        "This regex uses syntax the event store can't run. Lookarounds, backreferences, named groups and \\u escapes aren't available.",
      );
    return fx.regex(col, p(pattern));
  }
  return off ? `${col} = ''` : `${col} != ''`;
}

export function compileFilter(d, ps, node, lists, fields = EXPLORE_FIELDS) {
  const fx = { ...textFns(d), lists, fields };
  let leaves = 0;
  const walk = (n, depth) => {
    if (n == null) return null;
    if (typeof n !== "object" || Array.isArray(n))
      bad("Filters must be objects");
    if (depth > LIMITS.depth) bad("Filters are nested too deeply");
    const join = n.$and ? "AND" : n.$or ? "OR" : null;
    if (join) {
      const kids = n.$and ?? n.$or;
      if (!Array.isArray(kids)) bad("A filter group needs a list");
      if (kids.length > LIMITS.children) bad("A filter group is too big");
      if (n.off) return null;
      const parts = kids.map((k) => walk(k, depth + 1)).filter(Boolean);
      if (!parts.length) return null;
      return parts.length === 1 ? parts[0] : `(${parts.join(` ${join} `)})`;
    }
    if (n.$not) {
      const inner = n.off ? null : walk(n.$not, depth + 1);
      return inner && `NOT ${inner}`;
    }
    if (++leaves > LIMITS.leaves) bad("There are too many filters");
    if (n.off) return null;
    return compileLeaf(d, ps, fx, n);
  };
  return walk(node, 0);
}

const SPLIT_FIELDS = new Set([
  ...TEXT_FIELDS.filter(
    (f) => !["id", "site_key", "ua", "token_id"].includes(f),
  ),
  "asn",
  "flag",
  "signal",
]);

export const EXPLORE_SPLITS = [...SPLIT_FIELDS];

export const EXPLORE_CHARTS = ["series", "top", "geo", "heatmap", "none"];

const topRow = (r) => ({
  value: r.v,
  ...(r.label != null && r.label !== "" && r.label !== 0 && { label: r.label }),
  n: Number(r.n),
  blocked: Number(r.blocked),
  flagged: Number(r.flagged),
});

const seriesRow = (r) => ({
  b: Number(r.b),
  type: r.type,
  outcome: r.result,
  n: Number(r.n),
  agents: Number(r.agents),
  flagged: Number(r.flagged),
  solve_sum: Number(r.solve_sum) || 0,
  solve_n: Number(r.solve_n) || 0,
});

export const summaryOf = (rows, seen) => {
  const total = (type, outcome, field = "n") =>
    rows.reduce(
      (sum, r) =>
        (type && r.type !== type) || (outcome && r.outcome !== outcome)
          ? sum
          : sum + r[field],
      0,
    );
  const timed = total(null, null, "solve_n");
  return {
    total: total(),
    challenges: total("challenge", "pass"),
    solved: total("redeem", "pass"),
    failed: total("redeem", "fail"),
    blocked: total(null, "block"),
    limited: total(null, "limit"),
    verified: total("siteverify", "pass"),
    flagged: total(null, null, "flagged"),
    agents: total(null, null, "agents"),
    passed: total(null, "pass"),
    rejected: total(null, "fail"),
    challenged: total(null, "challenge"),
    avg_solve: timed ? Math.round(total(null, null, "solve_sum") / timed) : 0,
    ips: Number(seen?.ips) || 0,
    clients: Number(seen?.clients) || 0,
  };
};

const NEAR_SHARE = 60;
const NEAR_MS = 3_600_000;

export function createQueries(store) {
  const d = store.dialect;

  const run = async (build) => {
    const ps = new Params(d);
    const sql = build(ps);
    return store.query(sql, ps.values, READ_LIMITS);
  };
  const scan = async (ctx, build) => {
    const ps = new Params(d);
    const sql = build(ps);
    return scanEvents(store, sql, ps.values, ctx.siteKey);
  };
  const strongestAccounts = async (ctx, col, matching, rank) => {
    if (d.name !== "duckdb") return null;
    const rows = await run((ps) => {
      const range = buildWhere(d, ps, ctx);
      return `SELECT ${col} AS v FROM events ${range ? `${range} AND` : "WHERE"} ${matching}
        GROUP BY v ${rank} LIMIT 200`;
    });
    return rows.map((r) => r.v);
  };
  const among = (ps, col, values) => {
    if (!values) return "";
    if (!values.length) return " AND false";
    return ` AND ${col} IN (${values.map((v) => ps.add(v)).join(", ")})`;
  };

  const markedEvents = (ps, { siteKey, from, to }, fields) => `(
    SELECT ${marksOf(d)} AS mask, ${fields}
    FROM events ${buildWhere(d, ps, { siteKey, from, to, filters: [{ field: "type", value: "redeem" }] })} AND ${d.flagged}
    ${d.name === "d1" ? "LIMIT -1" : ""}
  ) AS marked`;

  const seenIn = async (ctx) => {
    const [seen] = await run((ps) => {
      const where = buildWhere(d, ps, ctx);
      return d.name === "duckdb"
        ? `SELECT count(ip) AS ips, count(fp) AS clients FROM (
            SELECT nullif(ip, '') AS ip, nullif(fp, '') AS fp FROM events ${where}
            GROUP BY GROUPING SETS ((ip), (fp))) AS seen`
        : `SELECT ${distinct("ip")} AS ips, ${distinct("fp")} AS clients FROM events ${where}`;
    });
    return seen;
  };

  const series = async (ctx, bucketMs) => {
    const rows = await run(
      (
        ps,
      ) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, type, ${RESULT} AS result, count(*) AS n,
          ${when("agent != ''")} AS agents,
          ${when(`type = 'redeem' AND outcome = 'pass' AND ${d.flagged}`)} AS flagged,
          sum(CASE WHEN type = 'redeem' AND outcome = 'pass' AND solve_ms IS NOT NULL THEN solve_ms ELSE 0 END) AS solve_sum,
          ${when("type = 'redeem' AND outcome = 'pass' AND solve_ms IS NOT NULL")} AS solve_n
        FROM events ${buildWhere(d, ps, ctx)}
        GROUP BY b, type, result`,
    );
    return rows.map(seriesRow);
  };

  const period = async (ctx, bucketMs) => {
    const [rows, seen] = await Promise.all([
      series(ctx, bucketMs),
      seenIn(ctx),
    ]);
    return { rows, summary: summaryOf(rows, seen) };
  };

  return {
    series,
    period,

    async summary(ctx) {
      const [row] = await run(
        (ps) => `SELECT
          count(*) AS total,
          ${when("type = 'challenge' AND outcome = 'pass'")} AS challenges,
          ${when("type = 'redeem' AND outcome = 'pass'")} AS solved,
          ${when("type = 'redeem' AND outcome = 'fail'")} AS failed,
          ${when("outcome = 'block'")} AS blocked,
          ${when("outcome = 'limit'")} AS limited,
          ${when("type = 'siteverify' AND outcome = 'pass'")} AS verified,
          ${when(`type = 'redeem' AND outcome = 'pass' AND ${d.flagged}`)} AS flagged,
          ${when("agent != ''")} AS agents,
          ${when(`${RESULT} = 'pass'`)} AS passed,
          ${when(`${RESULT} = 'fail'`)} AS rejected,
          ${when("outcome = 'challenge'")} AS challenged,
          avg(CASE WHEN type = 'redeem' AND outcome = 'pass' THEN solve_ms END) AS avg_solve,
          ${distinct("ip")} AS ips,
          ${distinct("fp")} AS clients
        FROM events ${buildWhere(d, ps, ctx)}`,
      );
      const out = {};
      for (const [k, v] of Object.entries(row ?? {})) {
        const n = Number(v);
        out[k] = Number.isFinite(n) ? n : 0;
      }
      out.avg_solve = Math.round(out.avg_solve || 0);
      return out;
    },

    async reliance(ctx) {
      const [row] = await run(
        (ps) => `SELECT
          count(DISTINCT CASE WHEN type = 'redeem' AND outcome = 'pass' THEN site_key END) AS sites,
          count(DISTINCT CASE WHEN type = 'account' AND account != '' AND action LIKE 'login:succeeded%' THEN account END) AS users,
          ${when("type = 'account' AND action LIKE 'login:succeeded%'")} AS logins,
          ${when("type = 'redeem' AND outcome = 'pass'")} AS solves
        FROM events ${buildWhere(d, ps, ctx)}`,
      );
      return {
        logins: Number(row?.logins ?? 0),
        sites: Number(row?.sites ?? 0),
        users: Number(row?.users ?? 0),
        solves: Number(row?.solves ?? 0),
      };
    },

    async bySite({ from, to, bucketMs }) {
      const rows = await run((ps) => {
        const b = bucketMs
          ? `${d.bucket(ps.add(bucketMs, "Int64"))} AS b, `
          : "";
        const where = buildWhere(d, ps, {
          from,
          to,
          filters: [
            { field: "type", value: "redeem" },
            { field: "outcome", value: "pass" },
          ],
        });
        return `SELECT site_key, ${b}count(*) AS solved
          FROM events ${where} GROUP BY site_key${bucketMs ? ", b" : ""}`;
      });
      return rows.map((r) => ({
        site_key: r.site_key,
        ...(bucketMs && { b: Number(r.b) }),
        solved: Number(r.solved),
      }));
    },

    async tops(ctx, dims, limit) {
      if (d.name !== "duckdb") return null;
      const rows = await run(
        (ps) => `SELECT dim, v, label, n, blocked, flagged FROM (
            SELECT CASE ${dims.map((dim) => `WHEN grouping(${dim}) = 0 THEN '${dim}'`).join(" ")} END AS dim,
              coalesce(${dims.join(", ")}, '') AS v,
              ${dims.includes("asn_org") ? "CASE WHEN grouping(asn_org) = 0 THEN max(asn) END" : "NULL"} AS label,
              count(*) AS n, ${when("outcome = 'block'")} AS blocked,
              ${when(`type = 'redeem' AND outcome = 'pass' AND ${d.flagged}`)} AS flagged
            FROM events ${buildWhere(d, ps, ctx)}
            GROUP BY GROUPING SETS (${dims.map((dim) => `(${dim})`).join(", ")})
          ) AS found WHERE v != ''
          QUALIFY row_number() OVER (PARTITION BY dim ORDER BY n DESC, v) <= ${ps.add(limit, "UInt32")}
          ORDER BY dim, n DESC, v`,
      );
      const found = Object.fromEntries(dims.map((dim) => [dim, []]));
      for (const row of rows) found[row.dim].push(topRow(row));
      return found;
    },

    async top(ctx, dim, limit = 10) {
      if (dim === "flag") {
        const rows = await run(
          (
            ps,
          ) => `SELECT ${d.explodeSelect} AS v, count(*) AS n, ${when("outcome = 'block'")} AS blocked
          FROM ${d.explode(buildWhere(d, ps, ctx))}
          GROUP BY v ORDER BY n DESC, v LIMIT ${ps.add(limit, "UInt32")}`,
        );
        return rows.map((r) => ({
          value: r.v,
          n: Number(r.n),
          blocked: Number(r.blocked),
        }));
      }
      const empty = dim === "asn" ? "asn != 0" : `${dim} != ''`;
      const rows = await run((ps) => {
        const where = buildWhere(d, ps, ctx);
        return `SELECT ${columnOf(dim)} AS v, count(*) AS n,
          ${when("outcome = 'block'")} AS blocked,
          ${when(`type = 'redeem' AND outcome = 'pass' AND ${d.flagged}`)} AS flagged
          ${dim === "asn" ? ", max(asn_org) AS label" : dim === "asn_org" ? ", max(asn) AS label" : dim === "city" ? ", country AS label, avg(lat) AS lat, avg(lon) AS lon" : ""}
        FROM events ${where ? `${where} AND ${empty}` : `WHERE ${empty}`}
        GROUP BY v${dim === "city" ? ", country" : ""} ORDER BY n DESC, v${dim === "city" ? ", country" : ""} LIMIT ${ps.add(limit, "UInt32")}`;
      });
      return rows.map((r) => ({
        ...topRow(r),
        ...(dim === "asn" && { value: Number(r.v) }),
        ...(r.lat != null && {
          lat: Math.round(Number(r.lat) * 100) / 100,
          lon: Math.round(Number(r.lon) * 100) / 100,
        }),
      }));
    },

    async accounts(ctx, bucketMs, limit = 20) {
      const where = (ps, extra) => {
        const w = buildWhere(d, ps, ctx);
        return w ? `${w} AND ${extra}` : `WHERE ${extra}`;
      };
      const fail = "action LIKE '%:failed%'";
      const ok = "action LIKE '%:succeeded%'";
      const attempt = "action LIKE '%:attempt%'";
      const named = "type = 'account' AND account != ''";
      const located = "type = 'account' AND ip != ''";
      const [likelyAccounts, likelyIps] = await Promise.all([
        strongestAccounts(
          ctx,
          "account",
          named,
          `ORDER BY ${when(fail)} DESC, approx_count_distinct(asn) DESC, max(ts) DESC`,
        ),
        strongestAccounts(
          ctx,
          "ip",
          located,
          `HAVING min(hash(account)) != max(hash(account))
          ORDER BY approx_count_distinct(account) DESC, ${when(fail)} DESC`,
        ),
      ]);
      const [
        totals,
        accounts,
        networks,
        series,
        reasons,
        failures,
        countries,
        ips,
        recent,
        verdicts,
        methods,
        factors,
      ] = await Promise.all([
        run(
          (ps) => `SELECT
            ${when("action LIKE 'login:attempt%'")} AS logins,
            ${when(`${fail} AND action LIKE 'login:%'`)} AS failed,
            ${when("action LIKE '%unknown_account%'")} AS unknown,
            ${when(`${ok} AND action LIKE 'login:%'`)} AS succeeded,
            ${when("action LIKE 'signup:attempt%'")} AS signups,
            ${when("outcome = 'challenge' AND action LIKE '%:attempt%'")} AS challenged,
            ${when("action LIKE '%:stepup%' AND outcome = 'pass'")} AS stepups,
            count(DISTINCT account) AS accounts
          FROM events ${where(ps, "type = 'account'")}`,
        ),
        run(
          (
            ps,
          ) => `SELECT account AS v, ${when(fail)} AS failed, ${when(ok)} AS succeeded,
            count(DISTINCT asn) AS networks, count(DISTINCT ip) AS ips,
            ${when("outcome = 'challenge'")} AS challenged, max(ts) AS last
          FROM events ${where(ps, named)}${among(ps, "account", likelyAccounts)}
          GROUP BY v ORDER BY failed DESC, networks DESC, last DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        run(
          (
            ps,
          ) => `SELECT asn AS v, max(asn_org) AS label, max(country) AS country,
            count(DISTINCT account) AS accounts, ${when(fail)} AS failed,
            ${when("action LIKE '%unknown_account%'")} AS unknown
          FROM events ${where(ps, "type = 'account' AND asn != 0")}
          GROUP BY v ORDER BY accounts DESC, failed DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
            ${when("action LIKE 'login:attempt%'")} AS logins,
            ${when("action LIKE '%unknown_account%'")} AS unknown,
            ${when("action LIKE '%:stepup%' AND outcome = 'pass'")} AS stepups,
            ${when(`${fail} AND action LIKE 'login:%'`)} AS failed,
            ${when(`${ok} AND action LIKE 'login:%'`)} AS succeeded,
            ${when("action LIKE 'signup:attempt%'")} AS signups,
            ${when("outcome = 'challenge' AND action LIKE '%:attempt%'")} AS challenged
          FROM events ${where(ps, "type = 'account'")}
          GROUP BY b ORDER BY b`,
        ),
        run(
          (ps) => `SELECT reason AS v, count(*) AS n,
            count(DISTINCT account) AS accounts
          FROM events ${where(ps, `type = 'account' AND ${attempt} AND reason != ''`)}
          GROUP BY v ORDER BY n DESC LIMIT ${ps.add(12, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT reason AS v, count(*) AS n,
            count(DISTINCT account) AS accounts
          FROM events ${where(ps, `type = 'account' AND ${fail}`)}
          GROUP BY v ORDER BY n DESC LIMIT ${ps.add(8, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT country AS v, ${when(attempt)} AS attempts,
            ${when(fail)} AS failed, count(DISTINCT account) AS accounts
          FROM events ${where(ps, "type = 'account' AND country != ''")}
          GROUP BY v ORDER BY failed DESC, attempts DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        run(
          (
            ps,
          ) => `SELECT ip AS v, max(country) AS country, max(asn_org) AS label,
            count(DISTINCT account) AS accounts, ${when(fail)} AS failed,
            max(ts) AS last
          FROM events ${where(ps, located)}${among(ps, "ip", likelyIps)}
          GROUP BY v HAVING count(DISTINCT account) > 1
          ORDER BY accounts DESC, failed DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT id, ts, account, action, outcome, reason, country,
            asn, asn_org, ip, flags
          FROM events ${where(
            ps,
            `type = 'account' AND (outcome IN ('challenge', 'block') OR ${fail} OR ${d.flagHas(ps.add("account_observe:challenge"))} OR ${d.flagHas(ps.add("account_observe:deny"))})`,
          )}
          ORDER BY ts DESC LIMIT ${ps.add(25, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT
            ${when("outcome = 'pass'")} AS allowed,
            ${when("outcome = 'challenge'")} AS challenged,
            ${when("outcome = 'block'")} AS denied,
            ${when(`${d.flagHas(ps.add("account_observe:challenge"))} OR ${d.flagHas(ps.add("account_observe:deny"))}`)} AS observed
          FROM events ${where(ps, `type = 'account' AND ${attempt}`)}`,
        ),
        run(
          (ps) => `SELECT ${d.explodeSelect} AS v, ${when(attempt)} AS attempts,
            ${when(ok)} AS succeeded, ${when(fail)} AS failed,
            ${when("outcome = 'challenge'")} AS challenged,
            count(DISTINCT account) AS accounts
          FROM ${d.explode(where(ps, "type = 'account'"))}
          GROUP BY v HAVING v LIKE 'method:%'
          ORDER BY attempts DESC, succeeded DESC LIMIT ${ps.add(12, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT ${d.explodeSelect} AS v,
            count(DISTINCT CASE WHEN token_id != '' THEN token_id ELSE events.id END) AS n,
            ${when("action LIKE '%:stepup%' AND outcome = 'pass'")} AS stepups,
            ${when("action LIKE '%:trusted%'")} AS trusted,
            count(DISTINCT account) AS accounts
          FROM ${d.explode(where(ps, `type = 'account' AND ((action LIKE '%:stepup' AND outcome = 'pass') OR action LIKE '%:trusted' OR ${d.flagHas(ps.add("account:proof"))})`))}
          GROUP BY v HAVING v LIKE 'factor:%'
          ORDER BY n DESC LIMIT ${ps.add(12, "UInt32")}`,
        ),
      ]);
      const num = (row) =>
        Object.fromEntries(
          Object.entries(row ?? {}).map(([k, v]) => [
            k,
            k === "v" && typeof v === "string"
              ? v
              : k === "label" || k === "country"
                ? v
                : Number(v) || 0,
          ]),
        );
      return {
        totals: num(totals[0]),
        accounts: accounts.map(num),
        networks: networks.map(num),
        series: series.map(num),
        reasons: reasons.map(num),
        failures: failures.map(num),
        countries: countries.map(num),
        ips: ips.map(num),
        verdicts: num(verdicts[0]),
        methods: methods.map((r) => ({ ...num(r), v: r.v.slice(7) })),
        factors: factors.map((r) => ({ ...num(r), v: r.v.slice(7) })),
        recent: recent.map((r) => ({
          id: r.id,
          ts: Number(r.ts),
          account: r.account,
          action: r.action,
          outcome: r.outcome,
          reason: r.reason,
          country: r.country,
          asn: Number(r.asn) || 0,
          asn_org: r.asn_org,
          ip: r.ip,
          flags: flagList(r.flags),
        })),
      };
    },

    async accountIds(ctx, limit = 5000) {
      const rows = await run((ps) => {
        const w = buildWhere(d, ps, ctx);
        const extra = "type = 'account' AND account != ''";
        return `SELECT account AS v, max(ts) AS last
          FROM events ${w ? `${w} AND ${extra}` : `WHERE ${extra}`}
          GROUP BY v ORDER BY last DESC LIMIT ${ps.add(limit, "UInt32")}`;
      });
      return rows.map((r) => r.v);
    },

    async accountDirectory(
      ctx,
      { sort = "last", dir = "desc", limit = 50, offset = 0, accounts, since },
    ) {
      const fail = "action LIKE '%:failed%'";
      const ok = "action LIKE '%:succeeded%'";
      const order =
        ACCOUNT_SORTS[Object.hasOwn(ACCOUNT_SORTS, sort) ? sort : "last"];
      const scope = (ps) => {
        const w = buildWhere(d, ps, ctx);
        const parts = ["type = 'account'", "account != ''"];
        if (accounts)
          parts.push(
            `account IN (${accounts.map((a) => ps.add(a)).join(", ")})`,
          );
        const extra = parts.join(" AND ");
        return w ? `${w} AND ${extra}` : `WHERE ${extra}`;
      };
      const [rows, [count]] = await Promise.all([
        run((ps) => {
          const recent = `ts >= ${ps.add(since, "Int64")}`;
          const observed = `(${d.flagHas(ps.add("account_observe:challenge"))} OR ${d.flagHas(ps.add("account_observe:deny"))})`;
          return `SELECT account AS v, max(ts) AS last,
            max(CASE WHEN ${ok} THEN ts ELSE 0 END) AS last_ok,
            max(CASE WHEN outcome = 'challenge' THEN ts ELSE 0 END) AS last_challenge,
            max(CASE WHEN outcome = 'block' THEN ts ELSE 0 END) AS last_block,
            max(CASE WHEN ${observed} THEN ts ELSE 0 END) AS last_observed,
            ${when(`${fail} AND ${recent}`)} AS failed_24h,
            ${when(fail)} AS failed, ${when(ok)} AS succeeded,
            ${when("action LIKE '%:attempt%'")} AS attempts,
            ${when("action LIKE '%:stepup%' AND outcome = 'pass'")} AS confirmed,
            count(DISTINCT asn) AS networks, count(DISTINCT country) AS countries
          FROM events ${scope(ps)}
          GROUP BY v ORDER BY ${order} ${dir === "asc" ? "ASC" : "DESC"}, v ASC
          LIMIT ${ps.add(limit, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`;
        }),
        run(
          (ps) =>
            `SELECT count(DISTINCT account) AS n FROM events ${scope(ps)}`,
        ),
      ]);
      return {
        total: Number(count?.n) || 0,
        rows: rows.map((r) =>
          Object.fromEntries(
            Object.entries(r).map(([k, v]) => [
              k,
              k === "v" ? v : Number(v) || 0,
            ]),
          ),
        ),
      };
    },

    async accountFlags(ctx, accounts) {
      if (!accounts.length) return [];
      const rows = await run((ps) => {
        const w = buildWhere(d, ps, ctx);
        const extra = `type = 'account' AND account IN (${accounts.map((a) => ps.add(a)).join(", ")})`;
        return `SELECT account AS a, ${d.explodeSelect} AS v, count(*) AS n
          FROM ${d.explode(w ? `${w} AND ${extra}` : `WHERE ${extra}`)}
          GROUP BY a, v HAVING v LIKE 'factor:%' OR v LIKE 'method:%'`;
      });
      return rows.map((r) => ({ a: r.a, v: r.v, n: Number(r.n) || 0 }));
    },

    async accountTimeline(ctx, account, limit = 400) {
      const rows = await run((ps) => {
        const w = buildWhere(d, ps, ctx);
        const extra = `type = 'account' AND account = ${ps.add(account)}`;
        return `SELECT id, ts, token_id, action, outcome, reason, rule, ip,
            country, city, asn, asn_org, flags
          FROM events ${w ? `${w} AND ${extra}` : `WHERE ${extra}`}
          ORDER BY ts DESC LIMIT ${ps.add(limit, "UInt32")}`;
      });
      const tokens = [...new Set(rows.map((r) => r.token_id).filter(Boolean))];
      const clients = tokens.length
        ? await run((ps) => {
            const w = buildWhere(d, ps, ctx);
            const extra = `type != 'account' AND token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})`;
            return `SELECT token_id AS t, max(browser) AS browser, max(os) AS os,
                max(platform) AS platform
              FROM events ${w ? `${w} AND ${extra}` : `WHERE ${extra}`}
              GROUP BY t`;
          })
        : [];
      return {
        events: rows.map((r) => ({
          ...r,
          ts: Number(r.ts),
          asn: Number(r.asn) || 0,
          flags: flagList(r.flags),
        })),
        clients: Object.fromEntries(clients.map((c) => [c.t, c])),
      };
    },

    async accountScope(
      ctx,
      bucketMs,
      { accounts: withAccounts = true, brief = false } = {},
    ) {
      const where = (ps, extra) => {
        const w = buildWhere(d, ps, ctx);
        const scoped = `type = 'account'${extra ? ` AND ${extra}` : ""}`;
        return w ? `${w} AND ${scoped}` : `WHERE ${scoped}`;
      };
      const fail = "action LIKE '%:failed%'";
      const ok = "action LIKE 'login:succeeded%'";
      const signup = "action LIKE 'signup:succeeded%'";
      const attempt = "action LIKE '%:attempt%'";
      const stepup = "action LIKE '%:stepup%' AND outcome = 'pass'";
      const full = (build) => (brief ? [] : run(build));
      const [
        totals,
        series,
        accounts,
        countries,
        networks,
        ips,
        agents,
        reasons,
      ] = await Promise.all([
        full(
          (ps) => `SELECT count(*) AS events, ${when(attempt)} AS attempts,
            ${when(fail)} AS failed, ${when(ok)} AS succeeded,
            ${when(`${ok} AND outcome = 'pass'`)} AS allowed, ${when(signup)} AS signups,
            ${when(`outcome = 'challenge' AND ${attempt}`)} AS challenged,
            ${when("outcome = 'block'")} AS blocked, ${when(stepup)} AS stepups,
            ${when("action LIKE '%unknown_account%'")} AS unknown,
            count(DISTINCT account) AS accounts, count(DISTINCT ip) AS ips,
            count(DISTINCT asn) AS networks, min(ts) AS first, max(ts) AS last
          FROM events ${where(ps)}`,
        ),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
            ${when(attempt)} AS attempts, ${when(fail)} AS failed,
            ${when(stepup)} AS stepups
          FROM events ${where(ps)}
          GROUP BY b ORDER BY b`,
        ),
        withAccounts
          ? full(
              (ps) => `SELECT account AS v, ${when(attempt)} AS attempts,
                ${when(fail)} AS failed, ${when(ok)} AS succeeded,
                ${when(`${ok} AND outcome = 'pass'`)} AS allowed, ${when(signup)} AS signups,
                ${when(`outcome = 'challenge' AND ${attempt}`)} AS challenged,
                ${when("outcome = 'block'")} AS blocked, ${when(stepup)} AS stepups,
                ${when("action LIKE '%unknown_account%'")} AS unknown,
                max(ts) AS last
              FROM events ${where(ps, "account != ''")}
              GROUP BY v ORDER BY allowed + stepups DESC, failed DESC, attempts DESC, v ASC
              LIMIT ${ps.add(50, "UInt32")}`,
            )
          : [],
        full(
          (ps) => `SELECT country AS v, count(*) AS n, ${when(fail)} AS failed,
            count(DISTINCT account) AS accounts
          FROM events ${where(ps, "country != ''")}
          GROUP BY v ORDER BY n DESC LIMIT ${ps.add(8, "UInt32")}`,
        ),
        full(
          (
            ps,
          ) => `SELECT asn AS v, max(asn_org) AS label, max(country) AS country,
            count(*) AS n, ${when(fail)} AS failed, count(DISTINCT account) AS accounts,
            max(ts) AS last
          FROM events ${where(ps, "asn != 0")}
          GROUP BY v ORDER BY n DESC LIMIT ${ps.add(8, "UInt32")}`,
        ),
        withAccounts
          ? full(
              (ps) => `SELECT ip AS v, max(country) AS country, count(*) AS n,
                ${when(fail)} AS failed, count(DISTINCT account) AS accounts
              FROM events ${where(ps, "ip != ''")}
              GROUP BY v ORDER BY accounts DESC, n DESC LIMIT ${ps.add(10, "UInt32")}`,
            )
          : [],
        full(
          (ps) => `SELECT ua AS v, browser, os, count(*) AS n,
            count(DISTINCT account) AS accounts
          FROM events ${where(ps, "(ua != '' OR browser != '')")}
          GROUP BY v, browser, os ORDER BY n DESC LIMIT ${ps.add(8, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n,
            count(DISTINCT account) AS accounts
          FROM ${d.explode(where(ps), (x) => `${x} LIKE 'account:%' AND ${x} != 'account:proof'`)}
          GROUP BY v HAVING v LIKE 'account:%' AND v != 'account:proof'
          ORDER BY n DESC LIMIT ${ps.add(20, "UInt32")}`,
        ),
      ]);
      const TEXT = new Set(["v", "label", "country", "browser", "os"]);
      const num = (row) =>
        Object.fromEntries(
          Object.entries(row ?? {}).map(([k, v]) => [
            k,
            TEXT.has(k) && !(k === "v" && typeof v !== "string")
              ? (v ?? "")
              : Number(v) || 0,
          ]),
        );
      return {
        totals: num(totals[0]),
        series: series.map(num),
        accounts: accounts.map(num),
        countries: countries.map(num),
        networks: networks.map(num),
        ips: ips.map(num),
        agents: agents.map(num),
        reasons: reasons.map((r) => ({ ...num(r), v: r.v.slice(8) })),
      };
    },

    async distribution(ctx, column, scale, cap) {
      const extra = `${SCORED} AND ${column} IS NOT NULL`;
      const rows = await run((ps) => {
        const where = buildWhere(d, ps, ctx);
        return `SELECT ${d.bin(column, ps.add(scale, "Float64"), ps.add(cap, "Float64"))} AS b, outcome, count(*) AS n,
          ${when(d.flagged)} AS flagged
        FROM events ${where ? `${where} AND ${extra}` : `WHERE ${extra}`}
        GROUP BY b, outcome`;
      });
      return rows.map((r) => ({
        b: Number(r.b),
        outcome: r.outcome,
        n: Number(r.n),
        flagged: Number(r.flagged),
      }));
    },

    async flow(ctx) {
      const rows = await run(
        (ps) => `SELECT type, ${RESULT} AS result, count(*) AS n
        FROM events ${buildWhere(d, ps, ctx)}
        GROUP BY type, result`,
      );
      return rows.map((r) => ({
        type: r.type,
        outcome: r.result,
        n: Number(r.n),
      }));
    },

    async uncheckedSites({ siteKey, now = Date.now() }) {
      const until = now - 2 * 3_600_000;
      const from = until - 86_400_000;
      const rows = await run((ps) => {
        const solves = buildWhere(d, ps, {
          siteKey,
          from,
          to: until,
          filters: [
            { field: "type", value: "redeem" },
            { field: "outcome", value: "pass" },
          ],
        });
        const checks = buildWhere(d, ps, {
          siteKey,
          from,
          to: now,
          filters: [{ field: "type", value: "siteverify" }],
        });
        return `SELECT origin, count(*) AS solved
          FROM events ${solves} AND origin != '' AND token_id != ''
          GROUP BY origin
          HAVING count(*) >= 20 AND sum(CASE WHEN token_id IN (SELECT token_id FROM events ${checks} AND token_id != '') THEN 1 ELSE 0 END) = 0
          ORDER BY solved DESC, origin LIMIT 5`;
      });
      return rows.map((r) => ({ origin: r.origin, solved: Number(r.solved) }));
    },

    async bots(ctx, historyFrom, limit = 40) {
      const { siteKey, to } = ctx;
      const start = Math.min(ctx.from, historyFrom);
      const rows = await run((ps) => {
        const fields = "ip, country, asn, asn_org, browser, os";
        const marked = (from) =>
          `SELECT mask, ${fields}, 1 AS tries, CASE WHEN outcome = 'pass' THEN 1 ELSE 0 END AS wins, CASE WHEN outcome = 'block' THEN 1 ELSE 0 END AS stops, ts AS since, ts AS until
          FROM ${markedEvents(ps, { siteKey, from, to }, `${fields}, outcome, ts`)} WHERE mask != 0`;
        const since = (from) =>
          `(${d.once ? `SELECT * FROM marked WHERE since >= ${ps.add(from, "Int64")}` : marked(from)}) AS tried`;
        const once = d.once
          ? `WITH marked AS ${d.once} (${marked(start)}) `
          : "";
        const day = d
          .bucket(ps.add(86_400_000, "Int64"))
          .replace("ts", "since");
        return `${once}SELECT * FROM (
          SELECT * FROM (SELECT 'totals' AS part, mask, 0 AS num, '' AS a, '' AS b, sum(tries) AS n, sum(wins) AS passed, sum(stops) AS blocked,
            count(DISTINCT CASE WHEN ip != '' THEN ip END) AS ips,
            count(DISTINCT CASE WHEN country != '' THEN country END) AS countries,
            count(DISTINCT CASE WHEN asn != 0 THEN asn END) AS networks,
            min(since) AS first, max(until) AS last
          FROM ${since(ctx.from)} GROUP BY mask ORDER BY n DESC, mask LIMIT 200) AS totals
          UNION ALL
          SELECT * FROM (SELECT 'networks' AS part, mask, asn AS num, max(asn_org) AS a, '' AS b, sum(tries) AS n, sum(wins) AS passed, 0 AS blocked,
            0 AS ips, 0 AS countries, 0 AS networks, 0 AS first, 0 AS last
          FROM ${since(ctx.from)} WHERE asn != 0 GROUP BY mask, asn ORDER BY n DESC, mask, asn LIMIT 1000) AS homes
          UNION ALL
          SELECT * FROM (SELECT 'guises' AS part, mask, 0 AS num, browser AS a, os AS b, sum(tries) AS n, 0 AS passed, 0 AS blocked,
            0 AS ips, 0 AS countries, 0 AS networks, 0 AS first, 0 AS last
          FROM ${since(ctx.from)} GROUP BY mask, browser, os ORDER BY n DESC, mask, browser, os LIMIT 1000) AS guises
          UNION ALL
          SELECT * FROM (SELECT 'days' AS part, mask, ${day} AS num, '' AS a, '' AS b, sum(tries) AS n, sum(wins) AS passed, sum(stops) AS blocked,
            0 AS ips, 0 AS countries, 0 AS networks, 0 AS first, 0 AS last
          FROM ${since(historyFrom)} GROUP BY mask, num ORDER BY num DESC, mask LIMIT 10000) AS days
          UNION ALL
          SELECT 'seen' AS part, mask, 0 AS num, '' AS a, '' AS b, sum(tries) AS n, sum(wins) AS passed, 0 AS blocked,
            0 AS ips, 0 AS countries, 0 AS networks, min(since) AS first,
            coalesce(max(CASE WHEN since < ${ps.add(ctx.from, "Int64")} THEN until END), 0) AS last
          FROM ${since(historyFrom)} GROUP BY mask
        ) AS found ORDER BY n DESC, mask, num, a, b`;
      });
      const part = (name) => rows.filter((r) => r.part === name);
      const telling = (rows, shape) =>
        rows
          .filter((r) => Number(r.mask) & tellingMask)
          .map((r) => ({ id: Number(r.mask).toString(16), ...shape(r) }));
      return {
        totals: telling(part("totals"), (r) => ({
          n: Number(r.n),
          passed: Number(r.passed),
          ips: Number(r.ips),
          countries: Number(r.countries),
          networkCount: Number(r.networks),
          first: Number(r.first),
          last: Number(r.last),
          blocked: Number(r.blocked),
        }))
          .filter(
            (b) => b.blocked || b.n >= MIN_SOFT_SOLVES || !isSoftBot(b.id),
          )
          .slice(0, limit),
        networks: telling(part("networks"), (r) => ({
          asn: Number(r.num),
          org: r.a,
          n: Number(r.n),
          passed: Number(r.passed),
        })),
        guises: telling(part("guises"), (r) => ({
          browser: r.a || null,
          os: r.b || null,
          n: Number(r.n),
        })),
        days: telling(part("days"), (r) => ({
          day: Number(r.num),
          n: Number(r.n),
          passed: Number(r.passed),
          blocked: Number(r.blocked),
        })),
        seen: telling(part("seen"), (r) => ({
          n: Number(r.n),
          passed: Number(r.passed),
          first: Number(r.first),
          before: Number(r.last) || null,
        })),
      };
    },

    async botBlocks(ctx, blocks) {
      if (!blocks.length) return [];
      const rows = await run((ps) => {
        const rules = new Map();
        const ruleOf = (rule) => {
          if (!rules.has(rule)) rules.set(rule, ps.add(rule));
          return rules.get(rule);
        };
        const pick = (value) =>
          `CASE ${blocks.map((b) => `WHEN mask = ${botMask(b.id)} THEN ${value(b)}`).join(" ")} END`;
        const at = (value) => pick((b) => Math.trunc(value(b)));
        const before = "since >= low AND since < start";
        const after = "since >= start AND since < high";
        const total = (when, n) =>
          `sum(CASE WHEN ${when} THEN ${n} ELSE 0 END)`;
        return `SELECT mask, max(until) AS last,
            ${total("rule = blocker AND since >= start", "stops")} AS stopped,
            ${total(before, "tries")} AS before_n, ${total(before, "wins")} AS before_passed,
            ${total(after, "tries")} AS after_n, ${total(after, "wins")} AS after_passed
          FROM (
            SELECT mask, rule, 1 AS tries, CASE WHEN outcome = 'pass' THEN 1 ELSE 0 END AS wins, CASE WHEN outcome = 'block' THEN 1 ELSE 0 END AS stops, ts AS since, ts AS until, ${pick((b) => ruleOf(b.rule))} AS blocker,
              ${at((b) => b.from)} AS start,
              ${at((b) => b.from - b.days * 86_400_000)} AS low,
              ${at((b) => b.from + b.days * 86_400_000)} AS high
            FROM ${markedEvents(ps, ctx, "rule, outcome, ts")}
            WHERE mask IN (${blocks.map((b) => botMask(b.id)).join(", ")})
          ) AS tried GROUP BY mask`;
      });
      return rows.map((r) => ({
        id: Number(r.mask).toString(16),
        stopped: Number(r.stopped),
        last: Number(r.last),
        before: { n: Number(r.before_n), passed: Number(r.before_passed) },
        after: { n: Number(r.after_n), passed: Number(r.after_passed) },
      }));
    },

    async botNetworks(ctx, ids) {
      if (!ids.length) return [];
      const rows = await run(
        (ps) => `SELECT mask, asn, count(*) AS n
          FROM ${markedEvents(ps, ctx, "asn")}
          WHERE mask IN (${ids.map(botMask).join(", ")}) AND asn != 0
          GROUP BY mask, asn ORDER BY n DESC LIMIT 5000`,
      );
      return rows.map((r) => ({
        id: Number(r.mask).toString(16),
        asn: Number(r.asn),
      }));
    },

    async sharedClients(ctx, limit = 8) {
      const matching = "fp != ''";
      const busiest =
        d.name === "duckdb"
          ? await run((ps) => {
              const range = buildWhere(d, ps, ctx);
              return `SELECT CAST(v AS VARCHAR) AS v FROM (SELECT hash(fp) AS v, hash(ip) AS w, count(*) AS c
                  FROM events ${range ? `${range} AND` : "WHERE"} ${matching} GROUP BY v, w) AS pairs
                GROUP BY pairs.v HAVING count(*) >= 3
                ORDER BY count(*) DESC, sum(c) DESC, pairs.v LIMIT ${ps.add(limit, "UInt32")}`;
            })
          : null;
      if (busiest?.length === 0) return [];
      const rows = await run((ps) => {
        const range = buildWhere(d, ps, ctx);
        const where = `${range ? `${range} AND` : "WHERE"} ${matching}`;
        return `SELECT fp, count(DISTINCT ip) AS ips, count(*) AS n,
          count(DISTINCT asn) AS networks, count(DISTINCT country) AS countries,
          ${when("outcome = 'block'")} AS blocked,
          ${when(`type = 'redeem' AND ${d.flagged}`)} AS flagged,
          max(browser) AS browser, max(os) AS os, min(ts) AS first, max(ts) AS last
        FROM events ${where}${busiest ? ` AND hash(fp) IN (${busiest.map((r) => `${r.v}::UBIGINT`).join(", ")})` : ""}
        GROUP BY fp HAVING count(DISTINCT ip) >= 3
        ORDER BY ips DESC, n DESC, fp LIMIT ${ps.add(limit, "UInt32")}`;
      });
      return rows.map((r) => ({
        fp: r.fp,
        ips: Number(r.ips),
        n: Number(r.n),
        networks: Number(r.networks),
        countries: Number(r.countries),
        blocked: Number(r.blocked),
        flagged: Number(r.flagged),
        browser: r.browser,
        os: r.os,
        first: Number(r.first),
        last: Number(r.last),
      }));
    },

    async list(ctx, { cursor, limit = 50 } = {}) {
      const latest = (range) =>
        run((ps) => {
          let where = buildWhere(d, ps, range);
          if (cursor) {
            const at = ps.add(cursor.ts, "Int64");
            const c = `ts <= ${at} AND (ts < ${at} OR id < ${ps.add(cursor.id)})`;
            where = where ? `${where} AND ${c}` : `WHERE ${c}`;
          }
          return `SELECT ${COLUMN_NAMES.join(", ")} FROM events ${where}
          ORDER BY ts DESC, id DESC LIMIT ${ps.add(limit + 1, "UInt32")}`;
        });
      const end = Math.min(cursor ? cursor.ts + 1 : ctx.to, ctx.to);
      const near = Math.floor(end - (end - ctx.from) / NEAR_SHARE);
      const recent =
        d.name === "duckdb" && end - near >= NEAR_MS
          ? await latest({ ...ctx, from: near })
          : [];
      const rows = recent.length > limit ? recent : await latest(ctx);
      const events = rows.slice(0, limit).map(presentEvent);
      const last = events.at(-1);
      return {
        events,
        next: rows.length > limit && last ? `${last.ts}.${last.id}` : null,
      };
    },

    async get(siteKey, id, ts) {
      const rows = await run(
        (ps) => `SELECT ${COLUMN_NAMES.join(", ")} FROM events
          WHERE ${siteKeyIn(ps, siteKey)} AND id = ${ps.add(id)}${ts == null ? "" : ` AND ts = ${ps.add(ts, "Int64")}`} LIMIT 1`,
      );
      return rows[0] ? presentEvent(rows[0]) : null;
    },

    async dimensionSeries(ctx, dim, bucketMs) {
      const rows = await run((ps) => {
        const where = buildWhere(d, ps, ctx);
        if (dim === "flag")
          return `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, ${d.explodeSelect} AS v, count(*) AS n, ${when("outcome = 'block'")} AS blocked
          FROM ${d.explode(where)}
          GROUP BY b, v`;
        return `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, ${columnOf(dim)} AS v, count(*) AS n, ${when("outcome = 'block'")} AS blocked
          FROM events ${where ? `${where} AND ${dim} != ''` : `WHERE ${dim} != ''`}
          GROUP BY b, v`;
      });
      return rows.map((r) => ({
        b: Number(r.b),
        value: r.v,
        n: Number(r.n),
        blocked: Number(r.blocked),
      }));
    },

    async bounds(ctx) {
      const [row] = await run(
        (
          ps,
        ) => `SELECT min(ts) AS first, max(ts) AS last, count(DISTINCT site_key) AS site_keys
        FROM events ${buildWhere(d, ps, ctx)}`,
      );
      const first = Number(row?.first);
      const last = Number(row?.last);
      return {
        first: first > 0 ? first : null,
        last: last > 0 ? last : null,
        keys: Number(row?.site_keys) || 0,
      };
    },

    async ruleActivity(ctx, bucketMs) {
      const [series, totals, flagSeries, flagTotals] = await Promise.all([
        run((ps) => {
          const where = buildWhere(d, ps, ctx);
          return `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, rule AS r, outcome, count(*) AS n
          FROM events ${where ? `${where} AND rule != ''` : "WHERE rule != ''"}
          GROUP BY b, r, outcome`;
        }),
        run((ps) => {
          const where = buildWhere(d, ps, ctx);
          return `SELECT rule AS r, ${distinct("ip")} AS ips, ${distinct("fp")} AS visitors, min(ts) AS first, max(ts) AS last
          FROM events ${where ? `${where} AND rule != ''` : "WHERE rule != ''"}
          GROUP BY r`;
        }),
        run(
          (
            ps,
          ) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, ${d.explodeSelect} AS v, outcome, count(*) AS n
          FROM ${d.explode(buildWhere(d, ps, ctx), (x) => `${x} LIKE 'rule:%'`)}
          GROUP BY b, v, outcome`,
        ),
        run(
          (
            ps,
          ) => `SELECT ${d.explodeSelect} AS v, ${distinct("ip")} AS ips, ${distinct("fp")} AS visitors, min(ts) AS first, max(ts) AS last
          FROM ${d.explode(buildWhere(d, ps, ctx), (x) => `${x} LIKE 'rule:%'`)}
          GROUP BY v`,
        ),
      ]);
      const flagRule = (v) =>
        typeof v === "string" && v.startsWith("rule:") ? v.slice(5) : null;
      const shapeSeries = (r, id) => ({
        b: Number(r.b),
        rule: id,
        outcome: r.outcome,
        n: Number(r.n),
      });
      const shapeTotal = (r, id) => ({
        rule: id,
        ips: Number(r.ips),
        visitors: Number(r.visitors),
        first: Number(r.first),
        last: Number(r.last),
      });
      return {
        series: series.map((r) => shapeSeries(r, r.r)),
        totals: totals.map((r) => shapeTotal(r, r.r)),
        flagSeries: flagSeries
          .filter((r) => flagRule(r.v))
          .map((r) => shapeSeries(r, flagRule(r.v))),
        flagTotals: flagTotals
          .filter((r) => flagRule(r.v))
          .map((r) => shapeTotal(r, flagRule(r.v))),
      };
    },

    async rollups(siteKey, from, to) {
      const rows = await run(
        (ps) => `SELECT hour, verified, failed, ratelimited
          FROM rollup${d.final} WHERE ${siteKeyIn(ps, siteKey)} AND hour >= ${ps.add(from ?? 0, "Int64")} AND hour < ${ps.add(to ?? 8e15, "Int64")}`,
      );
      return rows.map((r) => ({
        hour: Number(r.hour),
        verified: Number(r.verified),
        failed: Number(r.failed),
        ratelimited: Number(r.ratelimited),
      }));
    },

    async exploreCount(ctx, filter, lists) {
      const [row] = await scan(ctx, (ps) => {
        const filters = [
          ...(ctx.filters ?? []),
          ...(filter ? [{ tree: filter, lists }] : []),
        ];
        return `SELECT count(*) AS n FROM events ${buildWhere(d, ps, { ...ctx, filters })}`;
      });
      return Number(row?.n) || 0;
    },

    async botSources(ctx, column, { limit, offset = 0 }) {
      if (!["ip", "asn", "country"].includes(column))
        bad(`Can't list ${column}`);
      const where = (ps) =>
        `${buildWhere(d, ps, ctx)} AND ${column === "asn" ? "asn != 0" : `${column} != ''`}`;
      const [rows, [total]] = await Promise.all([
        scan(
          ctx,
          (
            ps,
          ) => `SELECT ${column} AS v, count(*) AS n, ${when("outcome = 'pass'")} AS passed,
              max(country) AS home, max(asn_org) AS org
            FROM events ${where(ps)}
            GROUP BY v ORDER BY n DESC, v LIMIT ${ps.add(limit, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`,
        ),
        scan(
          ctx,
          (ps) =>
            `SELECT count(DISTINCT ${column}) AS n FROM events ${where(ps)}`,
        ),
      ]);
      return {
        total: Number(total?.n) || 0,
        rows: rows.map((r) => ({
          value: String(r.v),
          n: Number(r.n),
          passed: Number(r.passed),
          country: column === "asn" ? null : r.home || null,
          org: column === "country" ? null : r.org || null,
        })),
      };
    },

    async exploreDistinct(ctx, filter, lists, column, limit) {
      if (!["account", "fp", "ip"].includes(column))
        bad(`Can't list ${column}`);
      const where = (ps) => {
        const filters = filter ? [{ tree: filter, lists }] : [];
        return `${buildWhere(d, ps, { ...ctx, filters })} AND ${column} != ''`;
      };
      const [rows, [total]] = await Promise.all([
        scan(
          ctx,
          (
            ps,
          ) => `SELECT ${column} AS v, max(ts) AS last FROM events ${where(ps)}
            GROUP BY v ORDER BY last DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        scan(
          ctx,
          (ps) =>
            `SELECT count(*) AS n FROM (SELECT ${column} FROM events ${where(ps)} GROUP BY ${column}) AS seen`,
        ),
      ]);
      return { count: Number(total?.n) || 0, values: rows.map((r) => r.v) };
    },

    async explore(
      ctx,
      {
        filter,
        groupBy,
        split,
        page = 0,
        pageSize = 50,
        sort = "events",
        bucket,
        chart = "series",
        tz,
        lists,
      },
    ) {
      if (groupBy && !EXPLORE_GROUPS.includes(groupBy))
        bad(`Can't group by ${groupBy}`);
      if (split?.field && !SPLIT_FIELDS.has(split.field))
        bad(`Can't split by ${split.field}`);
      if (!EXPLORE_CHARTS.includes(chart)) bad(`Unknown chart ${chart}`);
      let zone = null;
      if (chart === "heatmap")
        try {
          zone = new Intl.DateTimeFormat("en-US", {
            timeZone: tz || "UTC",
            weekday: "short",
            hour: "numeric",
            hourCycle: "h23",
          });
        } catch {
          bad("Unknown time zone");
        }
      const topField = split?.field || groupBy || "action";
      const filters = filter ? [{ tree: filter, lists }] : [];
      const where = (ps, extra) => {
        const base = buildWhere(d, ps, { ...ctx, filters });
        return extra ? `${base} AND ${extra}` : base;
      };
      compileFilter(d, new Params(d), filter, lists);
      const offset = page * pageSize;
      const latest = (c, scale = 1) =>
        `(max(CASE WHEN ${c} IS NOT NULL THEN ts * 1000 + round(${c} * ${scale}) END) % 1000)`;
      const riskExprs = {
        bot: latest("score", 100),
        ato: hasColumn("risk_ato") ? latest("risk_ato") : "NULL",
        abuse: hasColumn("risk_abuse") ? latest("risk_abuse") : "NULL",
      };

      const totalsJob = scan(ctx, (ps) => {
        const w = where(ps);
        return `SELECT count(*) AS events, ${counted(w, "account")} AS users,
          ${counted(w, "fp")} AS devices, ${counted(w, "ip")} AS ips,
          ${counted(w, "country")} AS countries
        FROM events ${w}`;
      });

      const groupExprs = groupBy && {
        events: "count(*)",
        users: distinct("account"),
        devices: distinct("fp"),
        ips: distinct("ip"),
        [{ account: "users", fp: "devices", ip: "ips" }[groupBy]]: "1",
        first: "min(ts)",
        last: "max(ts)",
        ...Object.fromEntries(
          ["pass", "fail", "block", "limit", "challenge"].map((o) => [
            `o_${o}`,
            when(`${RESULT} = '${o}'`),
          ]),
        ),
        ...riskExprs,
      };
      const by = Object.hasOwn(GROUP_SORTS, sort) ? sort : "events";
      const groupOrder = `${GROUP_SORTS[by]} DESC, v ASC`;
      const spread = { users: "account", devices: "fp", ips: "ip" }[by];
      const pairwise = groupBy && spread && groupExprs[by] !== "1";
      const pickGroups = (ps) => {
        const page = `LIMIT ${ps.add(pageSize, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`;
        if (pairwise)
          return `SELECT v, sum(c) AS events,
              sum(CASE WHEN w != '' THEN 1 ELSE 0 END) AS ${by}
            FROM (SELECT ${columnOf(groupBy)} AS v, ${spread} AS w, count(*) AS c
              FROM events ${where(ps, nonEmpty(groupBy))} GROUP BY v, w) AS pairs
            GROUP BY v ORDER BY ${groupOrder} ${page}`;
        const used = Object.keys(groupExprs).filter((a) =>
          new RegExp(`\\b${a}\\b`).test(groupOrder),
        );
        return `SELECT ${columnOf(groupBy)} AS v${used.map((a) => `, ${groupExprs[a]} AS ${a}`).join("")}
          FROM events ${where(ps, nonEmpty(groupBy))}
          GROUP BY v ORDER BY ${groupOrder} ${page}`;
      };
      const groupTotal = {
        account: "users",
        fp: "devices",
        ip: "ips",
        country: "countries",
      }[groupBy];
      const rowsJob = groupBy
        ? Promise.all([
            totalsJob
              .then(() => scan(ctx, pickGroups))
              .then(async (picked) => {
                if (!picked.length) return [];
                const type = groupBy === "asn" ? "Int64" : "String";
                const size = d.name === "d1" ? D1_VALUES : picked.length;
                const chunks = [];
                for (let i = 0; i < picked.length; i += size)
                  chunks.push(picked.slice(i, i + size));
                const full = await Promise.all(
                  chunks.map((chunk) =>
                    scan(
                      ctx,
                      (
                        ps,
                      ) => `SELECT ${columnOf(groupBy)} AS v, ${Object.entries(
                        groupExprs,
                      )
                        .map(([a, x]) => `${x} AS ${a}`)
                        .join(
                          ", ",
                        )}${GROUP_EXTRA[groupBy] ? `, ${GROUP_EXTRA[groupBy]}` : ""}
                FROM events ${where(ps, `${nonEmpty(groupBy)} AND ${columnOf(groupBy)} IN (${chunk.map((r) => ps.add(r.v, type)).join(", ")})`)}
                GROUP BY v`,
                    ),
                  ),
                );
                const byKey = new Map(full.flat().map((r) => [String(r.v), r]));
                return picked.map((r) => byKey.get(String(r.v)));
              }),
            groupTotal
              ? totalsJob.then(([t]) => [{ n: t?.[groupTotal] }])
              : scan(ctx, (ps) => {
                  const w = where(ps, nonEmpty(groupBy));
                  return `SELECT ${counted(w, columnOf(groupBy), false)} AS n`;
                }),
          ])
        : scan(
            ctx,
            (ps) => `SELECT ${COLUMN_NAMES.join(", ")} FROM events ${where(ps)}
              ORDER BY ts DESC, id DESC
              LIMIT ${ps.add(pageSize, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`,
          );

      const seriesJob = (async () => {
        if (!bucket) return null;
        const b = (ps) => d.bucket(ps.add(bucket, "Int64"));
        const totals = await scan(
          ctx,
          (ps) => `SELECT ${b(ps)} AS b, count(*) AS n
            FROM events ${where(ps)} GROUP BY b`,
        );
        if (!split?.field) return { keys: [], totals, parts: [] };
        const limit = Math.min(10, Math.max(1, Number(split.limit) || 5));
        const flags = split.field === "flag" || split.field === "signal";
        const only = split.field === "signal" ? "v LIKE 'signal:%'" : null;
        const tops = flags
          ? await scan(
              ctx,
              (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n
                FROM ${d.explode(where(ps), only && ((x) => `${x} LIKE 'signal:%'`))}
                GROUP BY v${only ? ` HAVING ${only}` : ""}
                ORDER BY n DESC, v ASC LIMIT ${ps.add(limit, "UInt32")}`,
            )
          : await scan(
              ctx,
              (ps) => `SELECT ${columnOf(split.field)} AS v, count(*) AS n
                FROM events ${where(ps, nonEmpty(split.field))}
                GROUP BY v ORDER BY n DESC, v ASC LIMIT ${ps.add(limit, "UInt32")}`,
            );
        const keys = tops.map((r) =>
          split.field === "asn" ? Number(r.v) : r.v,
        );
        if (!keys.length) return { keys, totals, parts: [] };
        const type = split.field === "asn" ? "Int64" : "String";
        const parts = flags
          ? await scan(ctx, (ps) => {
              const listed = keys.map((k) => ps.add(k)).join(", ");
              return `SELECT ${b(ps)} AS b, ${d.explodeSelect} AS v, count(*) AS n
                FROM ${d.explode(where(ps), (x) => `${x} IN (${listed})`)}
                GROUP BY b, v HAVING v IN (${listed})`;
            })
          : await scan(
              ctx,
              (
                ps,
              ) => `SELECT ${b(ps)} AS b, ${columnOf(split.field)} AS v, count(*) AS n
                FROM events ${where(ps, `${columnOf(split.field)} IN (${keys.map((k) => ps.add(k, type)).join(", ")})`)}
                GROUP BY b, v`,
            );
        return { keys, totals, parts };
      })();

      const chartJob = (async () => {
        if (chart === "geo")
          return scan(
            ctx,
            (ps) => `SELECT country AS v, count(*) AS n
              FROM events ${where(ps, "country != ''")}
              GROUP BY v ORDER BY n DESC LIMIT 300`,
          );
        if (chart === "heatmap")
          return scan(
            ctx,
            (
              ps,
            ) => `SELECT ${d.bucket(ps.add(3_600_000, "Int64"))} AS b, count(*) AS n
              FROM events ${where(ps)} GROUP BY b`,
          );
        if (chart !== "top") return null;
        if (topField === "flag" || topField === "signal")
          return scan(
            ctx,
            (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n
              FROM ${d.explode(where(ps), topField === "signal" && ((x) => `${x} LIKE 'signal:%'`))}
              GROUP BY v${topField === "signal" ? " HAVING v LIKE 'signal:%'" : ""}
              ORDER BY n DESC, v ASC LIMIT 12`,
          );
        return scan(
          ctx,
          (
            ps,
          ) => `SELECT ${columnOf(topField)} AS v, count(*) AS n${topField === "asn" ? ", max(asn_org) AS label" : ""}
            FROM events ${where(ps, nonEmpty(topField))}
            GROUP BY v ORDER BY n DESC, v ASC LIMIT 12`,
        );
      })();

      const [[totals], rowsOut, series, chartRows] = await Promise.all([
        totalsJob,
        rowsJob,
        seriesJob,
        chartJob,
      ]);

      const num = (v) => Number(v) || 0;
      const opt = (v) => (v == null ? null : Number(v));
      const out = {
        totals: {
          events: num(totals?.events),
          users: num(totals?.users),
          devices: num(totals?.devices),
          ips: num(totals?.ips),
          countries: num(totals?.countries),
        },
        series: null,
        rows: [],
        total: 0,
      };

      if (groupBy) {
        const [rows, [count]] = rowsOut;
        out.total = num(count?.n);
        out.rows = rows.map((r) => {
          const outcomes = Object.fromEntries(
            ["pass", "fail", "block", "limit", "challenge"].map((o) => [
              o,
              num(r[`o_${o}`]),
            ]),
          );
          const top = Object.entries(outcomes).sort((a, b) => b[1] - a[1])[0];
          return {
            value: groupBy === "asn" ? num(r.v) : r.v,
            events: num(r.events),
            users: num(r.users),
            devices: num(r.devices),
            ips: num(r.ips),
            first: num(r.first),
            last: num(r.last),
            outcomes,
            outcome: top?.[1] ? top[0] : null,
            scores: {
              bot: opt(r.bot),
              ato: opt(r.ato),
              abuse: opt(r.abuse),
            },
            ...(r.label != null && r.label !== "" && { label: r.label }),
            ...(r.g_country && { country: r.g_country }),
            ...(r.g_browser && { browser: r.g_browser }),
            ...(r.g_os && { os: r.g_os }),
          };
        });
      } else {
        out.total = out.totals.events;
        out.rows = rowsOut.map(presentEvent);
      }

      if (series) {
        const from = Math.floor(ctx.from / bucket) * bucket;
        const index = new Map();
        const points = [];
        for (let t = from; t < ctx.to && points.length < 2000; t += bucket) {
          const p = { b: t, n: 0, parts: {}, other: 0 };
          index.set(t, p);
          points.push(p);
        }
        for (const r of series.totals) {
          const p = index.get(Number(r.b));
          if (p) p.n += num(r.n);
        }
        for (const r of series.parts) {
          const p = index.get(Number(r.b));
          const key = split.field === "asn" ? num(r.v) : r.v;
          if (p) p.parts[key] = (p.parts[key] ?? 0) + num(r.n);
        }
        if (split?.field && split.field !== "flag" && split.field !== "signal")
          for (const p of points)
            p.other = Math.max(
              0,
              p.n - Object.values(p.parts).reduce((a, v) => a + v, 0),
            );
        out.series = { bucket, keys: series.keys, points };
      }

      if (chart === "geo")
        out.chart = {
          kind: "geo",
          countries: chartRows.map((r) => ({ v: r.v, n: num(r.n) })),
        };
      if (chart === "heatmap") {
        const cells = Array(168).fill(0);
        const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        for (const r of chartRows) {
          const parts = Object.fromEntries(
            zone
              .formatToParts(new Date(Number(r.b)))
              .map((p) => [p.type, p.value]),
          );
          cells[days.indexOf(parts.weekday) * 24 + (Number(parts.hour) % 24)] +=
            num(r.n);
        }
        out.chart = {
          kind: "heatmap",
          tz: zone.resolvedOptions().timeZone,
          cells,
        };
      }
      if (chart === "top") {
        const rows = chartRows.map((r) => ({
          value: topField === "asn" ? num(r.v) : r.v,
          n: num(r.n),
          ...(r.label && { label: r.label }),
        }));
        const flags = topField === "flag" || topField === "signal";
        out.chart = {
          kind: "top",
          field: topField,
          rows,
          other: flags
            ? 0
            : Math.max(
                0,
                out.totals.events - rows.reduce((a, r) => a + r.n, 0),
              ),
        };
      }
      return out;
    },

    async firstEventTs(siteKey) {
      const [row] = await run((ps) =>
        d.name === "duckdb"
          ? `SELECT ts AS t FROM events WHERE ${siteKeyIn(ps, siteKey)} ORDER BY ts LIMIT 1`
          : `SELECT min(ts) AS t FROM events WHERE ${siteKeyIn(ps, siteKey)}`,
      );
      const t = Number(row?.t);
      return t > 0 ? t : null;
    },
  };
}
