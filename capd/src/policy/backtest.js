import { RE2JS } from "re2js";
import { accountConfig, REASONS } from "../account/policy.js";
import { labels } from "../account/profiles.js";
import { keysOf, projectAccount, scopeOf } from "../account/scope.js";
import { resolveRange } from "../events/analytics.js";
import { getPublicSettings, getStore } from "../events/index.js";
import { scanEvents } from "../events/queries.js";
import { checkBudget } from "../events/query-engine.js";
import { liveEntries, splitEntry } from "./lists.js";
import { isAccountFlag, ruleConditions } from "./rule-order.js";
import { compileRules, fieldSpec, getRules } from "./rules.js";

const DAY = 86_400_000;
const SAMPLE_EVENTS = 20;
const SAMPLE_USERS = 12;
const LIST_CAP = { d1: 500, other: 5000 };
const UA_CAP = 50;
const MATCH_CHUNK = 90;
const OUTCOMES = ["allow", "challenge", "deny"];

const TEXT_COLUMNS = {
  ip: "ip",
  country: "country",
  asn_org: "asn_org",
  ua: "ua",
  browser: "browser",
  os: "os",
  platform: "platform",
  lang: "lang",
  visitor: "fp",
};
const NUMBER_COLUMNS = {
  asn: "asn",
  risk_ato: "risk_ato",
  risk_abuse: "risk_abuse",
};
const NULLABLE = new Set(["risk_ato", "risk_abuse"]);
const SIGNAL_BOOLS = { account_new_device: "signal:new_device" };
const UNSTORED_KINDS = new Set(["email_domain", "origin"]);
const LIST_FIELDS = new Set(["list", "account_list"]);

const SKIP_REASONS = {
  live: "needs counts or account state from the moment of the event",
  unstored: "isn't stored with account events",
  masked: "IPs are masked in stored events",
  pattern: "regular expressions don't run on this storage",
  range: "IP ranges that don't end on a whole byte can't be replayed",
  size: "the list is too large to replay",
  missing: "the list doesn't exist",
};

const quote = (d, s) =>
  d.name === "clickhouse"
    ? `'${String(s).replace(/[\\']/g, "\\$&")}'`
    : `'${String(s).replaceAll("'", "''")}'`;

const dialectFns = (d) => {
  const ch = d.name === "clickhouse";
  const d1 = d.name === "d1";
  return {
    contains: (c, p, low = `lower(${c})`) =>
      ch
        ? `positionCaseInsensitive(${c}, ${p}) > 0`
        : `instr(${low}, lower(${p})) > 0`,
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
    head: (c) =>
      ch
        ? `splitByChar(':', ${c})[1]`
        : d1
          ? `substr(${c}, 1, instr(${c} || ':', ':') - 1)`
          : `split_part(${c}, ':', 1)`,
  };
};

const octetPrefix = (cidr) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(
    cidr,
  );
  if (!m) return null;
  const bits = Number(m[5]);
  if (bits % 8 || bits > 32) return null;
  if (bits === 32) return { exact: m.slice(1, 5).join(".") };
  if (!bits) return { prefix: "" };
  return { prefix: `${m.slice(1, 1 + bits / 8).join(".")}.` };
};

async function loadLists(ids, cap) {
  const out = {};
  await Promise.all(
    [...ids].map(async (id) => {
      const entries = await liveEntries(id).catch(() => null);
      if (!entries) return;
      const all = entries.map(splitEntry);
      const kept = all.filter((e) => !UNSTORED_KINDS.has(e.kind));
      const unstored = all.length - kept.length;
      out[id] = kept.length > cap ? { unstored } : { entries: kept, unstored };
    }),
  );
  return out;
}

function compileCondition(c, env) {
  const { d, fx, add, once, config, ipMasked } = env;
  const spec = fieldSpec(c.field);
  const lower = (v) => String(v).toLowerCase();

  if (LIST_FIELDS.has(c.field)) {
    const list = env.lists[c.value];
    if (!list) return { skip: "missing" };
    if (!list.entries) return { skip: "size" };
    if (!list.entries.length && list.unstored) return { skip: "unstored" };
    const by = {};
    for (const { kind, value } of list.entries) {
      by[kind] ??= [];
      by[kind].push(value);
    }
    const partial = [];
    const parts = [];
    const lits = (vs) => vs.map((v) => quote(d, v)).join(", ");
    const ips = [...(by.ip ?? [])];
    const prefixes = [];
    for (const cidr of by.cidr ?? []) {
      const p = octetPrefix(cidr);
      if (!p) {
        if (!partial.includes("range")) partial.push("range");
        continue;
      }
      if (p.exact) ips.push(p.exact);
      else prefixes.push(p.prefix);
    }
    if ((ips.length || prefixes.length) && ipMasked) partial.push("masked");
    else {
      if (ips.length)
        parts.push(`${once("lower(ip)")} IN (${lits(ips.map(lower))})`);
      for (const p of prefixes)
        parts.push(p ? d.startsWith("ip", quote(d, p)) : "ip != ''");
    }
    if (by.asn?.length)
      parts.push(
        `asn IN (${by.asn.map(Number).filter(Number.isFinite).join(", ")})`,
      );
    if (by.org?.length)
      parts.push(`${once("lower(asn_org)")} IN (${lits(by.org.map(lower))})`);
    if (by.country?.length)
      parts.push(
        `${once("upper(country)")} IN (${lits(by.country.map((v) => v.toUpperCase()))})`,
      );
    for (const ua of (by.ua ?? []).slice(0, UA_CAP))
      parts.push(fx.contains("ua", quote(d, ua), once("lower(ua)")));
    if (by.visitor?.length) parts.push(`fp IN (${lits(by.visitor)})`);
    if (by.account?.length)
      parts.push(`account IN (${lits(by.account.map((a) => a.slice(0, 16)))})`);
    if (by.lang?.length) {
      const lang = once("lower(lang)");
      parts.push(`${lang} IN (${lits(by.lang)})`);
      for (const l of by.lang)
        parts.push(d.startsWith(lang, quote(d, `${l}-`)));
    }
    if (list.unstored) partial.push("unstored");
    const any = parts.length ? `(${parts.join(" OR ")})` : "1 = 0";
    return { sql: c.op === "not_in_list" ? `NOT (${any})` : any, partial };
  }

  if (c.field === "ip" && ipMasked) return { skip: "masked" };

  if (c.field in TEXT_COLUMNS || c.field === "account_event") {
    const col =
      c.field === "account_event"
        ? once(fx.head("action"))
        : TEXT_COLUMNS[c.field];
    const low = once(
      c.field === "account_event"
        ? `lower(${fx.head("action")})`
        : `lower(${col})`,
    );
    const known = c.strict ? `${col} != '' AND ` : "";
    if (c.op === "eq") return { sql: `${low} = ${add(lower(c.value))}` };
    if (c.op === "neq")
      return { sql: `${known}${low} != ${add(lower(c.value))}` };
    if (c.op === "contains" || c.op === "not_contains") {
      const hit = fx.contains(col, add(lower(c.value)), low);
      return { sql: c.op === "contains" ? hit : `${known}NOT (${hit})` };
    }
    if (c.op === "starts_with")
      return {
        sql: `${col} != '' AND ${d.startsWith(low, add(lower(c.value)))}`,
      };
    if (c.op === "matches") {
      if (!fx.regex) return { skip: "pattern" };
      const pattern = `(?i)${RE2JS.translateRegExp(String(c.value))}`;
      return { sql: `${col} != '' AND ${fx.regex(col, add(pattern))}` };
    }
    if (c.op === "in" || c.op === "not_in") {
      const values = [];
      const parts = [];
      for (const v of c.value) {
        if (c.field !== "ip" || !v.includes("/")) {
          values.push(lower(v));
          continue;
        }
        const p = octetPrefix(v);
        if (!p) return { skip: "range" };
        if (p.exact) values.push(p.exact);
        else
          parts.push(p.prefix ? d.startsWith("ip", add(p.prefix)) : "ip != ''");
      }
      if (values.length)
        parts.unshift(`${low} IN (${values.map(add).join(", ")})`);
      const any = parts.length > 1 ? `(${parts.join(" OR ")})` : parts[0];
      return { sql: c.op === "in" ? any : `${known}NOT (${any})` };
    }
    return { skip: "unstored" };
  }

  if (c.field in NUMBER_COLUMNS) {
    const col = NUMBER_COLUMNS[c.field];
    const n = Number(c.value);
    if (!Number.isFinite(n)) return { skip: "unstored" };
    const missing = NULLABLE.has(c.field) ? `${col} IS NULL` : `${col} = 0`;
    const sym = { eq: "=", gt: ">", gte: ">=", lt: "<", lte: "<=" }[c.op];
    if (c.op === "neq") return { sql: `(${missing} OR ${col} != ${n})` };
    if (!sym) return { skip: "unstored" };
    return { sql: `NOT (${missing}) AND ${col} ${sym} ${n}` };
  }

  if (c.field === "account_signal" || isAccountFlag(c)) {
    const v = c.field === "flag" ? String(c.value) : `signal:${c.value}`;
    const hit = v.endsWith("*")
      ? fx.anyFlag((x) => d.startsWith(x, add(v.slice(0, -1))))
      : d.flagHas(add(v));
    return { sql: c.op === "has" ? hit : `NOT (${hit})` };
  }

  if (c.field === "account_method") {
    const one = (v) => d.flagHas(add(`method:${lower(v)}`));
    if (c.op === "eq") return { sql: one(c.value) };
    const not = (hit) =>
      c.strict
        ? `${fx.anyFlag((x) => d.startsWith(x, add("method:")))} AND NOT (${hit})`
        : `NOT (${hit})`;
    if (c.op === "neq") return { sql: not(one(c.value)) };
    if (c.op === "in" || c.op === "not_in") {
      const any = `(${c.value.map(one).join(" OR ")})`;
      return { sql: c.op === "in" ? any : not(any) };
    }
    if (c.op === "starts_with")
      return {
        sql: fx.anyFlag((x) =>
          d.startsWith(x, add(`method:${lower(c.value)}`)),
        ),
      };
    if (c.op === "contains" || c.op === "not_contains") {
      const pre = add("method:");
      const needle = add(lower(c.value));
      const hit = fx.anyFlag(
        (x) => `${d.startsWith(x, pre)} AND ${fx.contains(x, needle)}`,
      );
      return { sql: c.op === "contains" ? hit : not(hit) };
    }
    return { skip: "pattern" };
  }

  if (c.field === "account_sensitive") {
    const events = config.sensitiveEvents;
    const hit = events.length
      ? `${once(fx.head("action"))} IN (${events.map((e) => quote(d, e)).join(", ")})`
      : "1 = 0";
    return { sql: c.op === "is_true" ? hit : `NOT (${hit})` };
  }

  if (c.field in SIGNAL_BOOLS) {
    const hit = d.flagHas(add(SIGNAL_BOOLS[c.field]));
    return { sql: c.op === "is_true" ? hit : `NOT (${hit})` };
  }

  return {
    skip: ["number", "bool", "metric"].includes(spec?.type)
      ? "live"
      : "unstored",
  };
}

const PARTIAL_LABELS = {
  unstored: "Email domains and websites on the list",
  masked: "IPs on the list",
  range: "IP ranges on the list",
};

const conditionLabel = (c) =>
  c.field.startsWith("metric:")
    ? `The ${c.field.slice(7).replaceAll("_", " ")} metric`
    : (fieldSpec(c.field)?.label ?? c.field);

function compileRuleSql(rule, env) {
  const parts = [];
  const skipped = [];
  const compile = (c) => {
    const out = compileCondition(c, env);
    for (const why of out.partial ?? [])
      skipped.push({
        field: c.field,
        label: PARTIAL_LABELS[why],
        why,
        partial: true,
      });
    return out;
  };
  for (const c of rule.conditions) {
    const out = compile(c);
    if (out.skip) {
      skipped.push({ field: c.field, label: conditionLabel(c), why: out.skip });
      continue;
    }
    parts.push(`(${out.sql})`);
  }
  const exceptions = (rule.unless ?? []).flatMap(({ match, conditions }) => {
    const tests = conditions.map((c) => [c, compile(c)]);
    const missed = tests.filter(([, out]) => out.skip);
    for (const [c, { skip: why }] of missed)
      skipped.push({ field: c.field, label: conditionLabel(c), why });
    if (match === "all" ? missed.length : missed.length === tests.length)
      return [];
    const sql = tests
      .filter(([, out]) => !out.skip)
      .map(([, out]) => `(${out.sql})`)
      .join(match === "any" ? " OR " : " AND ");
    return [`CASE WHEN ${sql} THEN 0 ELSE 1 END = 1`];
  });
  const main = parts.join(rule.match === "any" ? " OR " : " AND ");
  return {
    sql: main ? [`(${main})`, ...exceptions].join(" AND ") : null,
    skipped: skipped.map((s) => ({ ...s, reason: SKIP_REASONS[s.why] })),
  };
}

const ruleKey = (r) =>
  JSON.stringify(
    [r, ...(r.unless ?? [])].map(({ match, conditions }) => [
      match,
      conditions.map(({ re, cidrs, ...c }) => c),
    ]),
  );

export async function runBacktest(
  store,
  { siteKey, from, to, draft, saved, lists, config, ipMasked },
) {
  const started = performance.now();
  const d = store.dialect;
  const fx = dialectFns(d);
  const values = {};
  const names = new Map();
  const add = (v) => {
    if (d.name === "d1") return quote(d, v);
    const text = String(v);
    if (!names.has(text)) {
      const name = `p${names.size}`;
      names.set(text, name);
      values[name] = text;
    }
    return d.param(names.get(text), "String");
  };
  const derived = new Map();
  const once = (sql) => {
    if (!derived.has(sql)) derived.set(sql, `e${derived.size}`);
    return derived.get(sql);
  };
  const env = { d, fx, add, once, lists, config, ipMasked };
  const columns = new Map();
  const prep = (set) =>
    set
      .filter((r) => r.accountStage)
      .map((rule, i) => {
        const key = ruleKey(rule);
        if (!columns.has(key))
          columns.set(key, {
            name: `m${columns.size}`,
            ...compileRuleSql(rule, env),
          });
        return { rule, i, col: columns.get(key) };
      });
  const draftSet = prep(draft);
  const savedSet = prep(saved);

  const live = (set) => set.filter((x) => x.rule.enabled && x.col.sql);
  const OUTCOME = { allow: 0, challenge: 1, block: 2 };
  const outcomeOf = (set, at, base) => OUTCOME[set[at]?.rule.action] ?? base;
  const outcomeSql = (set, at) => {
    const cases = Object.entries(OUTCOME).flatMap(([action, outcome]) => {
      const ids = live(set).filter((x) => x.rule.action === action);
      return ids.length
        ? `WHEN ${at} IN (${ids.map((x) => x.i).join(", ")}) THEN ${outcome}`
        : [];
    });
    return cases.length ? `CASE ${cases.join(" ")} ELSE base END` : "base";
  };
  const inline = d.name === "duckdb";
  const test = ({ col }) => (inline ? col.sql : `${col.name} = 1`);
  const decider = (set) => {
    const on = live(set);
    const order = [
      ...on.filter(
        (x) => x.rule.action === "block" || x.rule.action === "allow",
      ),
      ...on.filter((x) => x.rule.action === "challenge"),
      ...on.filter((x) => x.rule.action === "flag"),
    ];
    return order.length
      ? `CASE ${order.map((x) => `WHEN ${test(x)} THEN ${x.i}`).join(" ")} ELSE -1 END`
      : "-1";
  };

  const reasons = Object.keys(REASONS)
    .map((r) => quote(d, `account:${r}`))
    .join(", ");
  const base = `CASE WHEN rule = '' THEN (CASE WHEN outcome = 'challenge' THEN 1 ELSE 0 END) WHEN ${fx.anyFlag((x) => d.startsWith(x, "'account_observe:'"))} THEN 0 WHEN ${config.mode === "enforce" ? fx.anyFlag((x) => `${x} IN (${reasons})`) : "1 = 0"} THEN 1 ELSE 0 END`;
  const mcols = (inline ? [] : [...columns.values()])
    .map(
      (c) =>
        `${c.sql ? `CASE WHEN ${c.sql} THEN 1 ELSE 0 END` : "0"} AS ${c.name}`,
    )
    .join(", ");
  const scope = `site_key IN (${[siteKey].flat().map(add).join(", ")}) AND ts >= ${Math.trunc(from)} AND ts < ${Math.trunc(to)} AND type = 'account'
    AND (${fx.ends("action", "':attempt'")} OR ${fx.ends("action", "':succeeded'")})`;
  const reduced = [...derived].map(([sql, name]) => `, ${sql} AS ${name}`);
  const source = `(SELECT *${reduced.join("")} FROM events WHERE ${scope}) AS events`;
  const inner = `(SELECT *, ${d.bucket(DAY)} AS day, ${base} AS base${mcols ? `, ${mcols}` : ""} FROM ${source}) AS events`;
  const judged = `(SELECT ts, id, account, ip, country, asn_org, action, day, base, ${decider(draftSet)} AS dr, ${decider(savedSet)} AS sr FROM ${inner}) AS y`;
  const moved = `(SELECT *, ${outcomeSql(savedSet, "sr")} AS b4, ${outcomeSql(draftSet, "dr")} AS af FROM ${judged}) AS z`;
  const usedBy = (sql) =>
    Object.fromEntries(
      (sql.match(/[${]p\d+\b/g) ?? []).map((p) => [
        p.slice(1),
        values[p.slice(1)],
      ]),
    );
  const scan = (sql) => scanEvents(store, sql, usedBy(sql), siteKey);

  const num = (v) => Number(v) || 0;
  const matches = {};
  const matchable = [...new Set(draftSet.map((x) => x.col))].filter(
    (c) => c.sql,
  );
  const countMatches = async () => {
    for (let i = 0; i < matchable.length; i += MATCH_CHUNK) {
      const [row] = await scan(
        `SELECT ${matchable
          .slice(i, i + MATCH_CHUNK)
          .map((c) => `sum(CASE WHEN ${c.sql} THEN 1 ELSE 0 END) AS ${c.name}`)
          .join(", ")} FROM ${source}`,
      );
      Object.assign(matches, row);
    }
  };
  const [rows] = await Promise.all([
    scan(
      `SELECT day, base, dr, sr, count(*) AS n FROM ${judged} GROUP BY day, base, dr, sr`,
    ),
    countMatches(),
  ]);
  const empty = () => ({ allow: 0, challenge: 0, deny: 0 });
  const before = empty();
  const after = empty();
  const moves = new Map();
  const byDay = new Map();
  const decided = {};
  const altered = {};
  const was = {};
  const bump = (counts, key, k) => {
    counts[key] = (counts[key] ?? 0) + k;
  };
  let events = 0;
  let changed = 0;
  for (const row of rows) {
    const k = num(row.n);
    const at = num(row.day);
    const a = outcomeOf(savedSet, num(row.sr), num(row.base));
    const b = outcomeOf(draftSet, num(row.dr), num(row.base));
    if (!byDay.has(at))
      byDay.set(at, { day: at, before: empty(), after: empty(), changed: 0 });
    const day = byDay.get(at);
    events += k;
    bump(day.before, OUTCOMES[a], k);
    bump(day.after, OUTCOMES[b], k);
    bump(before, OUTCOMES[a], k);
    bump(after, OUTCOMES[b], k);
    bump(decided, num(row.dr), k);
    bump(was, num(row.sr), k);
    if (a === b) continue;
    day.changed += k;
    changed += k;
    bump(altered, num(row.dr), k);
    moves.set(`${a}${b}`, (moves.get(`${a}${b}`) ?? 0) + k);
  }
  const series = [];
  for (let t = Math.floor(from / DAY) * DAY; t < to; t += DAY)
    series.push(
      byDay.get(t) ?? { day: t, before: empty(), after: empty(), changed: 0 },
    );

  const savedById = new Map(savedSet.map((x) => [x.rule.id, x]));
  const draftIds = new Set(draftSet.map((x) => x.rule.id));
  const present = (x) => ({
    id: x.rule.id,
    name: x.rule.name,
    action: x.rule.action,
    enabled: x.rule.enabled,
    replayed: !!x.col.sql,
    skipped: x.col.skipped,
  });

  const [users, samples] = changed
    ? await Promise.all([
        scan(
          `SELECT account, count(*) AS n, max(ts) AS last, max(b4) AS hb, max(af) AS ha, count(*) OVER () AS total
            FROM ${moved} WHERE b4 != af AND account != '' GROUP BY account ORDER BY n DESC, last DESC LIMIT ${SAMPLE_USERS}`,
        ),
        scan(
          `SELECT ts, id, account, ip, country, asn_org, action, b4, af, dr FROM ${moved} WHERE b4 != af ORDER BY ts DESC LIMIT ${SAMPLE_EVENTS}`,
        ),
      ])
    : [[], []];

  return {
    range: { from, to },
    events,
    changed,
    users: num(users[0]?.total),
    before,
    after,
    moves: [...moves]
      .filter(([, k]) => k)
      .map(([key, k]) => ({
        from: OUTCOMES[key[0]],
        to: OUTCOMES[key[1]],
        n: k,
      }))
      .sort((a, b) => b.n - a.n),
    series,
    rules: draftSet.map((x) => ({
      ...present(x),
      matched: num(matches[x.col.name]),
      decided: num(decided[x.i]),
      changed: num(altered[x.i]),
      was: savedById.has(x.rule.id)
        ? num(was[savedById.get(x.rule.id).i])
        : null,
    })),
    removed: savedSet
      .filter((x) => !draftIds.has(x.rule.id))
      .map((x) => ({ ...present(x), was: num(was[x.i]) })),
    samples: {
      users: users.map((u) => ({
        account: u.account,
        n: num(u.n),
        last: num(u.last),
        from: OUTCOMES[num(u.hb)],
        to: OUTCOMES[num(u.ha)],
      })),
      events: samples.map((e) => ({
        id: e.id,
        ts: num(e.ts),
        account: e.account,
        ip: e.ip,
        country: e.country,
        asn_org: e.asn_org,
        action: e.action,
        from: OUTCOMES[num(e.b4)],
        to: OUTCOMES[num(e.af)],
        rule: draftSet[num(e.dr)]?.rule.id ?? null,
      })),
    },
    ipMasked,
    ms: Math.round(performance.now() - started),
  };
}

export async function backtestAccountRules(
  siteKey,
  rules,
  { range = "7d" } = {},
) {
  const store = getStore();
  if (!store?.dialect) return null;
  const pid = await scopeOf(siteKey);
  const [saved, account] = await Promise.all([
    getRules(siteKey),
    projectAccount(pid),
  ]);
  const keyConfig = { account };
  const draft = compileRules(rules);
  const ids = new Set(
    [...draft, ...saved]
      .filter((r) => r.accountStage)
      .flatMap(ruleConditions)
      .filter((c) => LIST_FIELDS.has(c.field))
      .map((c) => c.value),
  );
  const r = resolveRange({ range });
  const keys = await keysOf(pid);
  await checkBudget(store, { siteKey: keys, from: r.from, to: r.to });
  const out = await runBacktest(store, {
    siteKey: keys,
    from: r.from,
    to: r.to,
    draft,
    saved,
    lists: await loadLists(ids, LIST_CAP[store.kind] ?? LIST_CAP.other),
    config: accountConfig(keyConfig),
    ipMasked: getPublicSettings().ipMode !== "full",
  });
  const names = await labels(pid, [
    ...out.samples.users.map((u) => u.account),
    ...out.samples.events.map((e) => e.account),
  ]);
  for (const x of [...out.samples.users, ...out.samples.events])
    if (names[x.account]) x.label = names[x.account];
  return out;
}
