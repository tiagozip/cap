import { READ_LIMITS } from "./queries.js";
import { COLUMN_NAMES, siteKeyIn } from "./schema.js";

const FAIL = "action LIKE '%:failed%'";
const OK = "action LIKE '%:succeeded%'";
const ATTEMPT = "action LIKE '%:attempt%'";
const STEPUP = "action LIKE '%:stepup%' AND outcome = 'pass'";
const PROOF = `((${STEPUP}) OR action LIKE '%:trusted%')`;
const RISKS = ["risk_ato", "risk_abuse"];
const ATTACK_FLAGS = ["account:site_under_attack", "account:site_stuffing"];
const ATTACK_NOW = 15 * 60_000;
const NAMED = (x) =>
  `(${x} LIKE 'signal:%' OR ${x} LIKE 'account:%') AND ${x} != 'account:proof'`;
const ENTITY_KEYS = { user: "account", device: "fp", ip: "ip" };
const HEX16 = /^[0-9a-f]{16}$/;
const IP_TEXT = /^[0-9a-f.:]{2,45}$/i;
const INFRA_FLAGS = ["signal:datacenter_ip", "signal:proxy_ip"];
const literalIn = (col, values) =>
  `${col} IN (${values.map((v) => `'${v}'`).join(", ")})`;
const ENTITY_SORTS = {
  last: "last DESC",
  first: "first DESC",
  risk: "shown DESC, last DESC",
  ato: "now_risk_ato DESC NULLS LAST, last DESC",
  abuse: "now_risk_abuse DESC NULLS LAST, last DESC",
  bot: "now_score DESC NULLS LAST, last DESC",
  events: "n DESC",
  users: "users DESC, n DESC",
  devices: "devices DESC, n DESC",
  ips: "ips DESC, n DESC",
};
const TEXT = new Set([
  "v",
  "fp",
  "ip",
  "account",
  "browser",
  "os",
  "platform",
  "org",
  "label",
  "country",
  "city",
  "rule",
  "token_id",
  "k",
  "f",
  "event_id",
  "event_action",
  "event_outcome",
  "event_type",
  "fl",
]);
const FLOAT = new Set([
  "top_score",
  "lat",
  "lon",
  "score",
  "risk_ato",
  "risk_abuse",
  "top_risk_ato",
  "top_risk_abuse",
  "now_score",
  "now_risk_ato",
  "now_risk_abuse",
]);

class Params {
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

const when = (cond, value = "1") =>
  `sum(CASE WHEN ${cond} THEN ${value} ELSE 0 END)`;

const shape = (row) =>
  Object.fromEntries(
    Object.entries(row ?? {}).map(([k, v]) => [
      k,
      TEXT.has(k)
        ? (v ?? "")
        : FLOAT.has(k)
          ? v == null
            ? null
            : Number(v)
          : Number(v) || 0,
    ]),
  );

const cache = new WeakMap();
export const D1_KEYS = 25;

export function profileQueries(store) {
  if (!store?.dialect || !store.query) return null;
  const hit = cache.get(store);
  if (hit) return hit;
  const d = store.dialect;
  const risks = RISKS.filter((c) => COLUMN_NAMES.includes(c));
  const lastOf = (c, scale = 1, cond = "") =>
    `(max(CASE WHEN ${c} IS NOT NULL${cond ? ` AND ${cond}` : ""} THEN ts * 1000 + round(${c} * ${scale}) END) % 1000)`;
  const current = (cond) =>
    risks.length
      ? d.greatest(risks.map((c) => `coalesce(${lastOf(c, 1, cond)}, 0)`))
      : "0";

  const run = async (build) => {
    const ps = new Params(d);
    const sql = build(ps);
    return (await store.query(sql, ps.values, READ_LIMITS)).map(shape);
  };

  const inWaves = async (jobs) => {
    const out = await Promise.all(
      jobs.map((j) => (typeof j === "function" ? null : j)),
    );
    for (const [i, j] of jobs.entries())
      if (typeof j === "function") out[i] = await j();
    return out;
  };

  const where = (ps, ctx, ...extra) => {
    const parts = [siteKeyIn(ps, ctx.siteKey)];
    if (ctx.from != null)
      parts.push(`events.ts >= ${ps.add(ctx.from, "Int64")}`);
    if (ctx.to != null) parts.push(`events.ts < ${ps.add(ctx.to, "Int64")}`);
    if (ctx.field)
      parts.push(`${ctx.field} = ${ps.add(String(ctx.value ?? ""))}`);
    if (ctx.account) parts.push("type = 'account'");
    parts.push(...extra.filter(Boolean));
    return `WHERE ${parts.join(" AND ")}`;
  };

  const queries = {
    async entity(ctx, { limit = 50 } = {}) {
      const byAccount = ctx.field === "account";
      const scope = { ...ctx, account: byAccount };
      const top = (ps) => `LIMIT ${ps.add(limit, "UInt32")}`;
      const [
        [totals],
        devices,
        ips,
        networks,
        countries,
        locations,
        accounts,
        proofs,
        tokens,
        latest,
        peaks,
      ] = await Promise.all([
        run(
          (ps) => `SELECT count(*) AS events, min(ts) AS first, max(ts) AS last,
            count(DISTINCT ip) AS ips,
            count(DISTINCT CASE WHEN country != '' THEN country END) AS countries,
            count(DISTINCT CASE WHEN asn != 0 THEN asn END) AS networks,
            count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices,
            count(DISTINCT CASE WHEN type = 'account' AND account != '' THEN account END) AS accounts,
            ${when(FAIL)} AS failed, ${when("outcome = 'challenge'")} AS challenged,
            ${when("outcome = 'block'")} AS blocked,
            max(browser) AS browser, max(os) AS os, max(platform) AS platform
          FROM events ${where(ps, scope)}`,
        ),
        ctx.field !== "fp"
          ? run(
              (ps) => `SELECT fp, max(browser) AS browser, max(os) AS os,
                max(platform) AS platform, count(*) AS n, ${when(FAIL)} AS failed,
                ${when("outcome = 'challenge'")} AS challenged,
                ${when("outcome = 'block'")} AS blocked,
                min(ts) AS first, max(ts) AS last
              FROM events ${where(ps, scope, "fp != ''")}
              GROUP BY fp ORDER BY last DESC ${top(ps)}`,
            )
          : [],
        run(
          (ps) => `SELECT ip, max(asn) AS asn, max(asn_org) AS org,
            max(country) AS country, count(*) AS n, ${when(FAIL)} AS failed,
            min(ts) AS first, max(ts) AS last
          FROM events ${where(ps, scope, "ip != ''")}
          GROUP BY ip ORDER BY last DESC ${top(ps)}`,
        ),
        run(
          (
            ps,
          ) => `SELECT asn AS v, max(asn_org) AS label, max(country) AS country,
            count(*) AS n, ${when(FAIL)} AS failed, min(ts) AS first, max(ts) AS last
          FROM events ${where(ps, scope, "asn != 0")}
          GROUP BY v ORDER BY last DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT country AS v, count(*) AS n, ${when(FAIL)} AS failed,
            min(ts) AS first, max(ts) AS last
          FROM events ${where(ps, scope, "country != ''")}
          GROUP BY v ORDER BY n DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT city, country, avg(lat) AS lat, avg(lon) AS lon,
            count(*) AS n, max(ts) AS last
          FROM events ${where(ps, scope, "events.lat IS NOT NULL", "events.lon IS NOT NULL")}
          GROUP BY city, country ORDER BY n DESC ${top(ps)}`,
        ),
        byAccount
          ? []
          : run(
              (
                ps,
              ) => `SELECT account, count(*) AS n, ${when(ATTEMPT)} AS attempts,
                ${when(FAIL)} AS failed, ${when(OK)} AS succeeded,
                ${when(`outcome = 'challenge' AND ${ATTEMPT}`)} AS challenged,
                ${when("outcome = 'block'")} AS blocked, ${when(STEPUP)} AS stepups,
                min(ts) AS first, max(ts) AS last
              FROM events ${where(ps, scope, "type = 'account'", "account != ''")}
              GROUP BY account ORDER BY last DESC ${top(ps)}`,
            ),
        run(
          (ps) => `SELECT account, fp, asn, country, max(ts) AS ts
          FROM events ${where(ps, scope, "type = 'account'", "account != ''", PROOF)}
          GROUP BY account, fp, asn, country ORDER BY ts DESC ${top(ps)}`,
        ),
        byAccount
          ? run(
              (ps) => `SELECT token_id, max(ts) AS ts
              FROM events ${where(ps, scope, "token_id != ''")}
              GROUP BY token_id ORDER BY ts DESC LIMIT ${ps.add(200, "UInt32")}`,
            )
          : [],
        risks.length
          ? run(
              (ps) => `SELECT ts, ${risks.join(", ")}
              FROM events ${where(ps, scope, `(${risks.map((c) => `${c} IS NOT NULL`).join(" OR ")})`)}
              ORDER BY ts DESC LIMIT ${ps.add(1, "UInt32")}`,
            )
          : [],
        risks.length
          ? run(
              (
                ps,
              ) => `SELECT ${risks.map((c) => `max(${c}) AS ${c}`).join(", ")}
              FROM events ${where(ps, scope)}`,
            )
          : [],
      ]);
      const bot = await queries.botScores(
        ctx,
        byAccount ? tokens.map((t) => t.token_id) : null,
      );
      return {
        totals: totals ?? {},
        devices,
        ips,
        networks,
        countries,
        locations,
        accounts,
        proofs,
        scores: {
          latest: { ...(latest[0] ?? {}), score: bot.latest },
          max: { ...(peaks[0] ?? {}), score: bot.max },
        },
        tokenScores: bot.byToken,
      };
    },

    async botScores(ctx, tokens) {
      if (tokens && !tokens.length)
        return { latest: null, max: null, byToken: {} };
      const rows = await run((ps) => {
        const parts = [
          siteKeyIn(ps, ctx.siteKey),
          "type IN ('redeem', 'account')",
          "score IS NOT NULL",
        ];
        if (ctx.from != null) parts.push(`ts >= ${ps.add(ctx.from, "Int64")}`);
        if (ctx.to != null) parts.push(`ts < ${ps.add(ctx.to, "Int64")}`);
        if (tokens)
          parts.push(
            `token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})`,
          );
        else parts.push(`${ctx.field} = ${ps.add(String(ctx.value))}`);
        return `SELECT token_id, ts, score FROM events WHERE ${parts.join(" AND ")}
          ORDER BY ts DESC LIMIT ${ps.add(500, "UInt32")}`;
      });
      return {
        latest: rows[0]?.score ?? null,
        max: rows.length ? Math.max(...rows.map((r) => r.score)) : null,
        byToken: Object.fromEntries(
          rows.filter((r) => r.token_id).map((r) => [r.token_id, r.score]),
        ),
      };
    },

    async tokenScores(siteKey, tokens) {
      if (!tokens.length) return {};
      const rows = await run(
        (ps) => `SELECT token_id, max(score) AS score FROM events
          WHERE ${siteKeyIn(ps, siteKey)} AND type = 'redeem' AND events.score IS NOT NULL
          AND token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})
          GROUP BY token_id`,
      );
      return Object.fromEntries(rows.map((r) => [r.token_id, r.score]));
    },

    async insight(ctx, event, bucketMs) {
      const prefix = `${event}:`;
      const span = ctx.to - ctx.from;
      const scoped = (ps, c, ...extra) =>
        where(ps, c, "type = 'account'", ...extra);
      const isEvent = (ps) => d.startsWith("action", ps.add(prefix));
      const totals = (c) =>
        run(
          (ps) => `SELECT
            ${when(`${isEvent(ps)} AND ${ATTEMPT}`)} AS attempts,
            ${when(`${isEvent(ps)} AND ${FAIL}`)} AS failed,
            ${when(`${isEvent(ps)} AND ${OK}`)} AS succeeded,
            ${when(`${isEvent(ps)} AND ${ATTEMPT} AND outcome = 'pass'`)} AS allowed,
            ${when(`${isEvent(ps)} AND ${ATTEMPT} AND outcome = 'challenge'`)} AS challenged,
            ${when(`${isEvent(ps)} AND ${ATTEMPT} AND outcome = 'block'`)} AS denied,
            ${when(`${isEvent(ps)} AND ${STEPUP}`)} AS stepups,
            (SELECT count(*) FROM (SELECT account FROM events
              ${scoped(ps, c, isEvent(ps))} GROUP BY account) AS seen) AS accounts
          FROM events ${scoped(ps, c)}`,
        );
      const waved = (ps) =>
        `${ATTEMPT} AND (${ATTACK_FLAGS.map((f) => d.flagHas(ps.add(f))).join(" OR ")})`;
      const [
        [current],
        [previous],
        series,
        actions,
        rules,
        signals,
        reasons,
        methods,
        [wave],
        waves,
      ] = await inWaves([
        totals(ctx),
        totals({ ...ctx, from: ctx.from - span, to: ctx.from }),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
              ${when(ATTEMPT)} AS attempts, ${when(FAIL)} AS failed,
              ${when(OK)} AS succeeded,
              ${when(`${ATTEMPT} AND outcome = 'pass'`)} AS allowed,
              ${when(`${ATTEMPT} AND outcome = 'challenge'`)} AS challenged,
              ${when(`${ATTEMPT} AND outcome = 'block'`)} AS denied
            FROM events ${scoped(ps, ctx, isEvent(ps))}
            GROUP BY b ORDER BY b`,
        ),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
              ${when("outcome = 'pass'")} AS allowed,
              ${when("outcome = 'challenge'")} AS challenged,
              ${when("outcome = 'block'")} AS denied
            FROM events ${scoped(ps, ctx, ATTEMPT, isEvent(ps))}
            GROUP BY b ORDER BY b`,
        ),
        () =>
          run(
            (ps) => `SELECT v, sum(n) AS n, sum(allowed) AS allowed,
              sum(challenged) AS challenged, sum(denied) AS denied,
              count(*) AS accounts, max(last) AS last
            FROM (SELECT rule AS v, account, count(*) AS n,
                ${when("outcome = 'pass'")} AS allowed,
                ${when("outcome = 'challenge'")} AS challenged,
                ${when("outcome = 'block'")} AS denied, max(ts) AS last
              FROM events ${scoped(ps, ctx, "rule != ''", ATTEMPT, isEvent(ps))}
              GROUP BY rule, account) AS pairs
            GROUP BY v ORDER BY n DESC LIMIT ${ps.add(10, "UInt32")}`,
          ),
        () =>
          run(
            (ps) => `SELECT v, sum(n) AS n, count(*) AS accounts
            FROM (SELECT ${d.explodeSelect} AS v, account, count(*) AS n
              FROM ${d.explode(scoped(ps, ctx, ATTEMPT, isEvent(ps)), NAMED)}
              GROUP BY v, account
              HAVING (v LIKE 'signal:%' OR v LIKE 'account:%') AND v != 'account:proof') AS pairs
            GROUP BY v ORDER BY n DESC LIMIT ${ps.add(12, "UInt32")}`,
          ),
        () =>
          run(
            (ps) => `SELECT v, sum(n) AS n, count(*) AS accounts
            FROM (SELECT reason AS v, account, count(*) AS n
              FROM events ${scoped(ps, ctx, FAIL, isEvent(ps))}
              GROUP BY reason, account) AS pairs
            GROUP BY v ORDER BY n DESC LIMIT ${ps.add(8, "UInt32")}`,
          ),
        () =>
          run(
            (
              ps,
            ) => `SELECT v, sum(attempts) AS attempts, sum(succeeded) AS succeeded,
              sum(failed) AS failed, count(*) AS accounts
            FROM (SELECT ${d.explodeSelect} AS v, account, ${when(ATTEMPT)} AS attempts,
                ${when(OK)} AS succeeded, ${when(FAIL)} AS failed
              FROM ${d.explode(scoped(ps, ctx, isEvent(ps)), (x) => `${x} LIKE 'method:%'`)}
              GROUP BY v, account HAVING v LIKE 'method:%') AS pairs
            GROUP BY v ORDER BY attempts DESC, succeeded DESC LIMIT ${ps.add(8, "UInt32")}`,
          ),
        run(
          (ps) => `SELECT
              ${when(`ts >= ${ps.add(ctx.from, "Int64")}`)} AS n,
              ${when(`ts < ${ps.add(ctx.from, "Int64")}`)} AS previous,
              ${when(`ts >= ${ps.add(Date.now() - ATTACK_NOW, "Int64")}`)} AS now,
              max(ts) AS last
            FROM events ${scoped(ps, { ...ctx, from: ctx.from - span }, d.startsWith("action", ps.add("login:")), waved(ps))}`,
        ),
        run(
          (
            ps,
          ) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b, count(*) AS n
            FROM events ${scoped(ps, ctx, d.startsWith("action", ps.add("login:")), waved(ps))}
            GROUP BY b ORDER BY b`,
        ),
      ]);
      return {
        current: current ?? {},
        previous: previous ?? {},
        series,
        actions,
        rules,
        signals,
        reasons,
        methods: methods.map((m) => ({ ...m, v: m.v.slice(7) })),
        attack: {
          n: wave?.n ?? 0,
          previous: wave?.previous ?? 0,
          now: wave?.now ?? 0,
          last: wave?.last || null,
          series: waves,
        },
      };
    },

    async risk(ctx, { threshold = 70, limit = 8, bucketMs } = {}) {
      const span = ctx.to - ctx.from;
      const prev = { ...ctx, from: ctx.from - span };
      const peak = current();
      const periods = (ps, w) => {
        const cur = `ts >= ${ps.add(ctx.from, "Int64")}`;
        const both = (name, cond) =>
          `${when(`${cur} AND ${cond}`)} AS ${name}, ${when(`NOT (${cur}) AND ${cond}`)} AS prev_${name}`;
        const users = (name, cond) =>
          `(SELECT count(*) FROM (SELECT account FROM events ${w} AND ${cond}
            AND account != '' GROUP BY account) AS seen) AS ${name}`;
        return [
          both("logins", "action LIKE 'login:attempt%'"),
          both("succeeded", `action LIKE 'login:%' AND ${OK}`),
          both("failed", `action LIKE 'login:%' AND ${FAIL}`),
          both("challenged", `${ATTEMPT} AND outcome = 'challenge'`),
          both("denied", `${ATTEMPT} AND outcome = 'block'`),
          users("users", cur),
          users("prev_users", `NOT (${cur})`),
        ].join(",\n");
      };
      const top = (key, extra, choose) =>
        (
          choose ??
          run((ps) => {
            const t = ps.add(threshold, "Float64");
            return `SELECT ${key}, ${peak} AS peak, max(ts) AS last
            FROM events ${where(ps, ctx, "type = 'account'", `${key} != ''`)}
            GROUP BY ${key} HAVING ${peak} >= ${t}
            ORDER BY peak DESC, last DESC LIMIT ${ps.add(limit, "UInt32")}`;
          })
        ).then((picked) =>
          picked.length
            ? run(
                (ps) => `SELECT ${key}, ${extra}
                  ${risks.map((c) => `${lastOf(c)} AS top_${c}`).join(", ")},
                  ${peak} AS peak, count(*) AS n, ${when(FAIL)} AS failed,
                  ${when("outcome = 'challenge'")} AS challenged,
                  ${when("outcome = 'block'")} AS blocked, max(ts) AS last
                FROM events ${where(ps, ctx, "type = 'account'", `${key} IN (${picked.map((r) => ps.add(r[key])).join(", ")})`)}
                GROUP BY ${key}`,
              ).then((full) => {
                const byKey = new Map(full.map((r) => [r[key], r]));
                return picked.map((r) => byKey.get(r[key]));
              })
            : [],
        );
      const rankDevices = () =>
        run((ps) => {
          const cur = `events.ts >= ${ps.add(ctx.from, "Int64")}`;
          const t = ps.add(threshold, "Float64");
          const hit = `last IS NOT NULL AND now >= ${t}`;
          return `SELECT fp, now AS peak, last, CASE WHEN ${hit} THEN 1 ELSE 0 END AS hit,
                sum(CASE WHEN now >= ${t} THEN 1 ELSE 0 END) OVER () AS risky,
                sum(CASE WHEN old >= ${t} THEN 1 ELSE 0 END) OVER () AS prev_risky
              FROM (SELECT fp, ${current(cur)} AS now, ${current(`NOT (${cur})`)} AS old,
                max(CASE WHEN ${cur} THEN ts END) AS last
                FROM events ${where(ps, prev, "type = 'account'", "fp != ''")}
                GROUP BY fp) AS latest
              ORDER BY CASE WHEN ${hit} THEN 0 ELSE 1 END, now DESC, last DESC
              LIMIT ${ps.add(limit, "UInt32")}`;
        });
      const [[totals], byAccount] = await Promise.all([
        run((ps) => {
          const w = where(ps, prev, "type = 'account'");
          return `SELECT ${periods(ps, w)} FROM events ${w}`;
        }),
        run((ps) => {
          const start = ps.add(ctx.from, "Int64");
          const before = ps.add(prev.from, "Int64");
          const t = ps.add(threshold, "Float64");
          const cur = `events.ts >= ${start}`;
          const old = `events.ts >= ${before} AND events.ts < ${start}`;
          return `SELECT ${bucketMs ? d.bucket(ps.add(bucketMs, "Int64")) : "NULL"} AS b,
              ${when(`seen = 1 AND now >= ${t}`)} AS risky,
              ${when(`seen = 1 AND old >= ${t}`)} AS prev_risky,
              ${when(`first >= ${start}`)} AS users,
              ${when(`first >= ${before} AND first < ${start}`)} AS prev_users
            FROM (SELECT seen, now, old, first, last AS ts FROM (SELECT account,
                min(ts) AS first, max(CASE WHEN ${cur} THEN ts END) AS last,
                max(CASE WHEN events.ts >= ${before} THEN 1 ELSE 0 END) AS seen,
                ${current(cur)} AS now, ${current(old)} AS old
              FROM events ${where(ps, { siteKey: ctx.siteKey, to: ctx.to }, "type = 'account'", "account != ''")}
              GROUP BY account) AS grouped) AS latest
            GROUP BY b`;
        }),
      ]);
      const ranking = rankDevices();
      const [users, [ranked], devices] = await Promise.all([
        risks.length
          ? top(
              "account",
              "count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices, max(country) AS country,",
            )
          : [],
        ranking,
        risks.length
          ? top(
              "fp",
              "count(DISTINCT account) AS accounts, max(browser) AS browser, max(os) AS os, max(country) AS country,",
              ranking.then((rows) => rows.filter((r) => r.hit)),
            )
          : [],
      ]);
      const flaggedDevices = {
        risky: ranked?.risky ?? 0,
        prev_risky: ranked?.prev_risky ?? 0,
      };
      const sum = (k) => byAccount.reduce((a, r) => a + r[k], 0);
      const flagged = { risky: sum("risky"), prev_risky: sum("prev_risky") };
      const fresh = { users: sum("users"), prev_users: sum("prev_users") };
      const riskySeries = bucketMs
        ? byAccount
            .filter((r) => r.b && r.risky > 0)
            .map((r) => ({ b: r.b, risky: r.risky }))
            .sort((a, z) => a.b - z.b)
        : [];
      Object.assign(totals ?? {}, {
        risky: flagged?.risky ?? 0,
        prev_risky: flagged?.prev_risky ?? 0,
        riskyDevices: flaggedDevices?.risky ?? 0,
        prev_riskyDevices: flaggedDevices?.prev_risky ?? 0,
      });
      const scored = (row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k.replace(/^top_/, ""), v]),
        );
      const split = (prefix) =>
        Object.fromEntries(
          Object.entries(totals ?? {})
            .filter(([k]) => k.startsWith("prev_") === !!prefix)
            .map(([k, v]) => [prefix ? k.slice(5) : k, v]),
        );
      return {
        threshold,
        current: { ...split(""), newUsers: fresh?.users ?? 0 },
        previous: { ...split("prev_"), newUsers: fresh?.prev_users ?? 0 },
        users: users.map(scored),
        devices: devices.map(scored),
        series: await riskySeries,
      };
    },

    async entities(
      ctx,
      {
        kind = "user",
        preset = "all",
        sort = "last",
        limit = 50,
        offset = 0,
        keys,
        exclude,
        prefix,
        paw,
        threshold = 70,
      } = {},
    ) {
      const d1 = d.name === "d1";
      if (d1) {
        keys = keys?.slice(0, D1_KEYS);
        exclude = exclude?.slice(0, D1_KEYS);
      }
      const key = Object.hasOwn(ENTITY_KEYS, kind)
        ? ENTITY_KEYS[kind]
        : "account";
      const peak = current();
      const scope = (ps, all, ...more) => {
        const extra = ["type = 'account'", `${key} != ''`, ...more];
        if (keys)
          extra.push(`${key} IN (${keys.map((k) => ps.add(k)).join(", ")})`);
        if (exclude?.length)
          extra.push(
            `${key} NOT IN (${exclude.map((k) => ps.add(k)).join(", ")})`,
          );
        if (prefix) extra.push(d.startsWith(key, ps.add(prefix)));
        if (paw)
          extra.push(
            `substring(${key}, 5, 4) = ${ps.add(paw.tail)} AND substring(${key}, 4, 1) IN (${paw.nibbles.map((n) => ps.add(n)).join(", ")})`,
          );
        return where(
          ps,
          all ? { siteKey: ctx.siteKey, to: ctx.to } : ctx,
          ...extra,
        );
      };
      const having = (ps) => {
        const presets = {
          risky: () => `${peak} >= ${ps.add(threshold, "Float64")}`,
          new: () => `min(ts) >= ${ps.add(ctx.from, "Int64")}`,
          challenged: () => `${when("outcome = 'challenge'")} > 0`,
          denied: () => `${when("outcome = 'block'")} > 0`,
          failed: () => `${when(FAIL)} > 0`,
          review: () => `${peak} >= ${ps.add(threshold, "Float64")}`,
        };
        return Object.hasOwn(presets, preset) ? presets[preset]() : null;
      };
      const by = Object.hasOwn(ENTITY_SORTS, sort) ? sort : "last";
      const order = ENTITY_SORTS[by];
      const fresh = preset === "new";
      const exprs = {
        n: "count(*)",
        first: "min(ts)",
        last: "max(ts)",
        ...Object.fromEntries(risks.map((c) => [`now_${c}`, lastOf(c)])),
        now_score: lastOf("score", 100),
        peak,
        shown: `CASE WHEN ${peak} > 0 THEN ${peak} ELSE coalesce(${lastOf("score", 100)}, 0) END`,
        users: "count(DISTINCT CASE WHEN account != '' THEN account END)",
        devices: "count(DISTINCT CASE WHEN fp != '' THEN fp END)",
        ips: "count(DISTINCT ip)",
        [{ account: "users", fp: "devices", ip: "ips" }[key]]: "1",
        countries: "count(DISTINCT CASE WHEN country != '' THEN country END)",
        allowed: when("outcome = 'pass'"),
        challenged: when("outcome = 'challenge'"),
        blocked: when("outcome = 'block'"),
        failed: when(FAIL),
        succeeded: when(OK),
      };
      const sorted = Object.keys(exprs).filter((a) =>
        new RegExp(`\\b${a}\\b`).test(order),
      );
      const spread = { users: "account", devices: "fp", ips: "ip" }[by];
      const pairwise = spread && exprs[by] !== "1" && !having(new Params(d));
      const pick = () =>
        run((ps) => {
          const page = `LIMIT ${ps.add(limit, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`;
          if (pairwise)
            return `SELECT v, sum(c) AS n,
                ${by === "ips" ? "count(*)" : "sum(CASE WHEN w != '' THEN 1 ELSE 0 END)"} AS ${by}
              FROM (SELECT ${key} AS v, ${spread} AS w, count(*) AS c
                FROM events ${scope(ps, fresh)} GROUP BY ${key}, ${spread}) AS pairs
              GROUP BY v ORDER BY ${order}, v ASC ${page}`;
          const h = having(ps);
          return `SELECT ${key} AS v${sorted.map((a) => `, ${exprs[a]} AS ${a}`).join("")}
          FROM events ${scope(ps, fresh)}
          GROUP BY ${key}${h ? ` HAVING ${h}` : ""}
          ORDER BY ${order}, v ASC ${page}`;
        });
      const tally = run((ps) => {
        const t = ps.add(threshold, "Float64");
        const start = ps.add(ctx.from, "Int64");
        const cur = `events.ts >= ${start}`;
        return `SELECT ${when("inside = 1")} AS total,
            ${when(`inside = 1 AND peak >= ${t}`)} AS risky,
            ${when("challenged > 0")} AS challenged, ${when("blocked > 0")} AS denied,
            ${when("failed > 0")} AS failed, ${when(`first >= ${start}`)} AS fresh,
            ${when(`inside = 1 AND peak >= ${t}`)} AS review
          FROM (SELECT ${key}, max(CASE WHEN ${cur} THEN 1 ELSE 0 END) AS inside,
            ${current(cur)} AS peak, ${when(`${cur} AND outcome = 'challenge'`)} AS challenged,
            ${when(`${cur} AND outcome = 'block'`)} AS blocked,
            ${when(`${cur} AND ${FAIL}`)} AS failed, min(ts) AS first
            FROM events ${scope(ps, true)} GROUP BY ${key}) AS grouped`;
      });
      const [picked, [counts]] = await Promise.all([
        pairwise ? tally.then(pick) : pick(),
        tally,
      ]);
      const news = { total: counts?.fresh ?? 0 };
      const ids = picked.map((r) => r.v);
      const chunks = [];
      for (let i = 0; i < ids.length; i += d1 ? D1_KEYS : ids.length)
        chunks.push(ids.slice(i, i + (d1 ? D1_KEYS : ids.length)));
      const [full, recent, flags] = (
        await Promise.all(
          chunks.map((chunk) =>
            Promise.all([
              run(
                (ps) => `SELECT ${key} AS v, ${Object.entries(exprs)
                  .map(([a, x]) => `${x} AS ${a}`)
                  .join(", ")}
              FROM events ${scope(ps, fresh, `${key} IN (${chunk.map((k) => ps.add(k)).join(", ")})`)}
              GROUP BY ${key}`,
              ),
              run(
                (
                  ps,
                ) => `SELECT ${key} AS v, ts, account, fp, ip, country, city, asn,
                asn_org AS org, browser, os, platform
              FROM events ${where(ps, ctx, "type = 'account'", `${key} IN (${chunk.map((k) => ps.add(k)).join(", ")})`)}
              ORDER BY ts DESC LIMIT ${ps.add(Math.min(chunk.length * 40, 4000), "UInt32")}`,
              ),
              run(
                (
                  ps,
                ) => `SELECT ${key} AS k, ${d.explodeSelect} AS f, count(*) AS n
              FROM ${d.explode(where(ps, ctx, "type = 'account'", `${key} IN (${chunk.map((k) => ps.add(k)).join(", ")})`), NAMED)}
              GROUP BY k, f`,
              ),
            ]),
          ),
        )
      ).reduce(
        (all, part) => all.map((rows, i) => rows.concat(part[i])),
        [[], [], []],
      );
      const byKey = new Map(full.map((r) => [r.v, r]));
      const rows = ids.map((v) => byKey.get(v));
      const latest = {};
      const people = {};
      const groups = [
        ["account", ["account"]],
        ["country", ["country", "city"]],
        ["ip", ["ip", "asn", "org"]],
        ["browser", ["fp", "browser", "os", "platform"]],
        ["fp", ["fp"]],
      ];
      for (const e of recent) {
        latest[e.v] ??= { ts: e.ts };
        const row = latest[e.v];
        for (const [lead, fields] of groups)
          if (e[lead] && row[lead] == null)
            for (const field of fields)
              if (row[field] == null) row[field] = e[field] || null;
        if (e.account) {
          people[e.v] ??= new Map();
          const seen = people[e.v];
          seen.set(e.account, (seen.get(e.account) ?? 0) + 1);
        }
      }
      const unnamed = (org) => !org || /^AS\d+$/i.test(org);
      const nameless = [
        ...new Set(
          Object.values(latest)
            .filter((l) => l.asn && unnamed(l.org))
            .map((l) => Number(l.asn)),
        ),
      ];
      if (nameless.length) {
        const best = await queries.asnNames(ctx, nameless);
        for (const l of Object.values(latest))
          if (l.asn && unnamed(l.org)) l.org = best[Number(l.asn)] ?? null;
      }
      const signals = {};
      for (const f of flags) {
        const name = String(f.f ?? "");
        const signal = name.startsWith("signal:")
          ? name.slice(7)
          : name.startsWith("account:") && name !== "account:proof"
            ? name
            : null;
        if (!signal) continue;
        signals[f.k] ??= [];
        signals[f.k].push([signal, Number(f.n) || 0]);
      }
      return {
        total:
          preset === "all"
            ? (counts?.total ?? 0)
            : fresh
              ? (news?.total ?? 0)
              : (counts?.[preset] ?? 0),
        counts: {
          all: counts?.total ?? 0,
          risky: counts?.risky ?? 0,
          new: news?.total ?? 0,
          challenged: counts?.challenged ?? 0,
          denied: counts?.denied ?? 0,
          failed: counts?.failed ?? 0,
        },
        threshold,
        rows: rows.map((r) => ({
          v: r.v,
          events: r.n,
          first: r.first,
          last: r.last,
          scores: {
            ato: r.now_risk_ato ?? null,
            abuse: r.now_risk_abuse ?? null,
            bot: r.now_score == null ? null : r.now_score / 100,
          },
          users: r.users,
          devices: r.devices,
          ips: r.ips,
          countries: r.countries,
          outcomes: {
            pass: r.allowed,
            challenge: r.challenged,
            block: r.blocked,
          },
          failed: r.failed,
          succeeded: r.succeeded,
          latest: latest[r.v] ?? {},
          people: [...(people[r.v] ?? new Map())]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([account]) => account),
          signals: (signals[r.v] ?? [])
            .sort((a, b) => b[1] - a[1])
            .map(([name]) => name),
        })),
      };
    },

    async signals(ctx, bucketMs) {
      const span = ctx.to - ctx.from;
      const prev = { ...ctx, from: ctx.from - span };
      const named =
        "(v LIKE 'signal:%' OR v LIKE 'account:%') AND v != 'account:proof'";
      const spread = (col) =>
        run(
          (
            ps,
          ) => `SELECT v, count(*) AS n FROM (SELECT ${d.explodeSelect} AS v, ${col}
            FROM ${d.explode(where(ps, ctx, "events.type = 'account'", `${col} != ''`), NAMED)}
            GROUP BY v, ${col} HAVING ${named}) AS pairs
          GROUP BY v`,
        );
      const [rows, series] = await Promise.all([
        run((ps) => {
          const cur = `ts >= ${ps.add(ctx.from, "Int64")}`;
          return `SELECT ${d.explodeSelect} AS v, ${when(cur)} AS n,
            ${when(`NOT (${cur})`)} AS prev,
            max(CASE WHEN ${cur} THEN ts ELSE 0 END) AS last
          FROM ${d.explode(where(ps, prev, "events.type = 'account'"), NAMED)}
          GROUP BY v HAVING ${named}`;
        }),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
            ${d.explodeSelect} AS v, count(*) AS n
          FROM ${d.explode(where(ps, ctx, "events.type = 'account'"), NAMED)}
          GROUP BY b, v HAVING ${named}`,
        ),
      ]);
      const [users, devices] = await Promise.all([
        spread("account"),
        spread("fp"),
      ]);
      const count = (list) => new Map(list.map((r) => [r.v, r.n]));
      const [u, f] = [count(users), count(devices)];
      const totals = rows.map((r) => ({
        ...r,
        users: u.get(r.v) ?? 0,
        devices: f.get(r.v) ?? 0,
      }));
      return { totals, series };
    },

    async latestScores(ctx, key, values) {
      const ids = [...new Set(values.filter(Boolean))];
      if (!ids.length || !["account", "fp"].includes(key)) return {};
      const cols = [...risks, "score"];
      const rows = await run(
        (ps) => `SELECT ${key} AS v, ${cols.join(", ")}
          FROM events ${where(
            ps,
            { siteKey: ctx.siteKey, from: ctx.from, to: ctx.to },
            "type IN ('account', 'redeem')",
            `${key} IN (${ids.map((v) => ps.add(v)).join(", ")})`,
            `(${cols.map((c) => `${c} IS NOT NULL`).join(" OR ")})`,
          )}
          ORDER BY ts DESC LIMIT ${ps.add(Math.min(ids.length * 50, 5000), "UInt32")}`,
      );
      const out = {};
      for (const r of rows) {
        out[r.v] ??= Object.fromEntries(cols.map((c) => [c, null]));
        for (const c of cols)
          if (out[r.v][c] == null && r[c] != null) out[r.v][c] = r[c];
      }
      return out;
    },

    async flagCounts(ctx, limit = 30) {
      return run(
        (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n,
          count(DISTINCT CASE WHEN account != '' THEN account END) AS users,
          max(ts) AS last
        FROM ${d.explode(where(ps, ctx), NAMED)}
        GROUP BY v HAVING (v LIKE 'signal:%' OR v LIKE 'account:%') AND v != 'account:proof'
        ORDER BY n DESC LIMIT ${ps.add(limit, "UInt32")}`,
      );
    },

    async signalDetail(ctx, flag, bucketMs, limit = 8) {
      const span = ctx.to - ctx.from;
      const has = (ps) => d.flagHas(ps.add(flag));
      const scoped = (ps, c, ...extra) =>
        where(ps, c, "type = 'account'", has(ps), ...extra);
      const top = (ps) => `LIMIT ${ps.add(limit, "UInt32")}`;
      const avg = (c) => `avg(${c})`;
      const [
        [totals],
        [previous],
        series,
        users,
        devices,
        ips,
        together,
        rules,
        actions,
      ] = await Promise.all([
        run(
          (ps) => `SELECT count(*) AS n,
              count(DISTINCT CASE WHEN account != '' THEN account END) AS users,
              count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices,
              count(DISTINCT CASE WHEN ip != '' THEN ip END) AS ips,
              ${when("outcome = 'pass'")} AS allowed,
              ${when("outcome = 'challenge'")} AS challenged,
              ${when("outcome = 'block'")} AS denied,
              ${when(FAIL)} AS failed,
              min(ts) AS first, max(ts) AS last,
              ${[...risks, "score"].map((c) => `${avg(c)} AS ${c}`).join(", ")}
            FROM events ${scoped(ps, ctx)}`,
        ),
        run(
          (ps) => `SELECT count(*) AS n
            FROM events ${scoped(ps, { ...ctx, from: ctx.from - span, to: ctx.from })}`,
        ),
        run(
          (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
              ${when("outcome = 'pass'")} AS allowed,
              ${when("outcome = 'challenge'")} AS challenged,
              ${when("outcome = 'block'")} AS denied
            FROM events ${scoped(ps, ctx)}
            GROUP BY b ORDER BY b`,
        ),
        run(
          (ps) => `SELECT account, count(*) AS n, ${when(FAIL)} AS failed,
              ${when("outcome = 'challenge'")} AS challenged,
              ${when("outcome = 'block'")} AS blocked, max(ts) AS last
            FROM events ${scoped(ps, ctx, "account != ''")}
            GROUP BY account ORDER BY n DESC, last DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT fp, max(browser) AS browser, max(os) AS os,
              count(*) AS n, count(DISTINCT CASE WHEN account != '' THEN account END) AS users,
              max(ts) AS last
            FROM events ${scoped(ps, ctx, "fp != ''")}
            GROUP BY fp ORDER BY n DESC, last DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT ip, max(asn_org) AS org, max(country) AS country,
              count(*) AS n, ${when(FAIL)} AS failed,
              count(DISTINCT CASE WHEN account != '' THEN account END) AS users,
              max(ts) AS last
            FROM events ${scoped(ps, ctx, "ip != ''")}
            GROUP BY ip ORDER BY n DESC, last DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n
            FROM ${d.explode(
              scoped(ps, ctx),
              (x) => `(${NAMED(x)}) OR ${x} LIKE 'rule:%'`,
            )}
            GROUP BY v HAVING (v LIKE 'signal:%' OR v LIKE 'account:%' OR v LIKE 'rule:%')
              AND v != 'account:proof' AND v != ${ps.add(flag)}
            ORDER BY n DESC LIMIT ${ps.add(40, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT rule AS v, count(*) AS n,
              ${when("outcome = 'challenge'")} AS challenged,
              ${when("outcome = 'block'")} AS denied
            FROM events ${scoped(ps, ctx, "rule != ''")}
            GROUP BY v ORDER BY n DESC ${top(ps)}`,
        ),
        run(
          (ps) => `SELECT action AS v, count(*) AS n
            FROM events ${scoped(ps, ctx)}
            GROUP BY v ORDER BY n DESC LIMIT ${ps.add(12, "UInt32")}`,
        ),
      ]);
      return {
        totals: { ...totals, previous: previous?.n ?? 0 },
        series,
        users,
        devices,
        ips,
        together,
        rules,
        actions,
      };
    },

    async scoreMoments(ctx, { tokens = null, threshold = 70 } = {}) {
      const scope = { ...ctx, account: true };
      const cols = `id AS event_id, ts, token_id, action AS event_action, outcome AS event_outcome`;
      const attemptFirst = `CASE WHEN ${ATTEMPT} THEN 0 ELSE 1 END`;
      const pick = (c, order, ...extra) =>
        run(
          (ps) => `SELECT ${cols}, ${c} AS moment_value
          FROM events ${where(ps, scope, `${c} IS NOT NULL`, ...extra.map((x) => x(ps)))}
          ORDER BY ${order} LIMIT ${ps.add(1, "UInt32")}`,
        ).then((r) => r[0] ?? null);
      const attemptOf = async (c, m) => {
        if (!m?.token_id || m.event_action.includes(":attempt")) return m;
        const same = await pick(
          c,
          "ts DESC",
          (ps) => `token_id = ${ps.add(m.token_id)}`,
          () => ATTEMPT,
          (ps) => `${c} = ${ps.add(m.moment_value, "Int64")}`,
        );
        return same ?? m;
      };
      const risk = async (c) => {
        const [latest, peak] = await Promise.all([
          pick(c, `ts DESC, moment_value DESC, ${attemptFirst}`),
          pick(c, `moment_value DESC, ${attemptFirst}, ts ASC`),
        ]);
        return {
          latest: await attemptOf(c, latest),
          peak: await attemptOf(c, peak),
        };
      };
      const bot = async (order) => {
        if (tokens && !tokens.length) return null;
        const [row] = await run((ps) => {
          const parts = [
            siteKeyIn(ps, ctx.siteKey),
            "type IN ('redeem', 'account')",
            "score IS NOT NULL",
          ];
          if (ctx.from != null)
            parts.push(`ts >= ${ps.add(ctx.from, "Int64")}`);
          if (ctx.to != null) parts.push(`ts < ${ps.add(ctx.to, "Int64")}`);
          parts.push(
            tokens
              ? `token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})`
              : `${ctx.field} = ${ps.add(String(ctx.value))}`,
          );
          return `SELECT ${cols}, score AS moment_value FROM events
            WHERE ${parts.join(" AND ")} ORDER BY ${order} LIMIT ${ps.add(1, "UInt32")}`;
        });
        return row ?? null;
      };
      const [ato, abuse, botLatest, botPeak, risky] = await Promise.all([
        risks.includes("risk_ato") ? risk("risk_ato") : null,
        risks.includes("risk_abuse") ? risk("risk_abuse") : null,
        bot("ts DESC"),
        bot("moment_value DESC, ts ASC"),
        risks.includes("risk_ato")
          ? run(
              (
                ps,
              ) => `SELECT id AS event_id, ts, action AS event_action, outcome AS event_outcome,
                token_id, account, fp, ip, country, city, asn_org AS org, browser, os, risk_ato
              FROM events ${where(ps, scope, `risk_ato >= ${ps.add(threshold, "Float64")}`)}
              ORDER BY ts ASC LIMIT ${ps.add(500, "UInt32")}`,
            )
          : [],
      ]);
      return {
        ato,
        abuse,
        bot: { latest: botLatest, peak: botPeak },
        risky,
      };
    },

    async eventFacets(ctx) {
      return run(
        (
          ps,
        ) => `SELECT type AS event_type, action AS event_action, outcome AS event_outcome, count(*) AS n
          FROM events ${where(ps, ctx)}
          GROUP BY type, action, outcome ORDER BY n DESC LIMIT ${ps.add(400, "UInt32")}`,
      );
    },

    async reviewDetails(ctx, ids, { recent = 8, top = 5 } = {}) {
      if (!ids.length) return {};
      const scope = (ps, ...more) =>
        where(
          ps,
          ctx,
          "type = 'account'",
          `account IN (${ids.map((k) => ps.add(k)).join(", ")})`,
          ...more,
        );
      const [events, devices, ips, rules, flags] = await Promise.all([
        run(
          (
            ps,
          ) => `SELECT k, ts, event_action, event_outcome, rule, country, city, ip, org,
              browser, os, platform, fp, risk_ato, risk_abuse
            FROM (SELECT account AS k, ts, action AS event_action,
              outcome AS event_outcome, rule, country, city, ip, asn_org AS org,
              browser, os, platform, fp, risk_ato, risk_abuse,
              row_number() OVER (PARTITION BY account ORDER BY ts DESC) AS rn
            FROM events ${scope(ps)}) AS ranked
            WHERE rn <= ${ps.add(recent, "UInt32")} ORDER BY ts DESC`,
        ),
        run(
          (
            ps,
          ) => `SELECT account AS k, fp, max(browser) AS browser, max(os) AS os,
              max(platform) AS platform, count(*) AS n, max(ts) AS last
            FROM events ${scope(ps, "fp != ''")} GROUP BY account, fp`,
        ),
        run(
          (
            ps,
          ) => `SELECT account AS k, ip, max(country) AS country, max(asn_org) AS org,
              count(*) AS n, max(ts) AS last
            FROM events ${scope(ps, "ip != ''")} GROUP BY account, ip`,
        ),
        run(
          (ps) => `SELECT account AS k, rule, count(*) AS n
            FROM events ${scope(ps, "rule != ''")} GROUP BY account, rule`,
        ),
        run(
          (ps) => `SELECT account AS k, ${d.explodeSelect} AS f, count(*) AS n
            FROM ${d.explode(scope(ps), (x) => `${x} LIKE 'rule:%'`)} GROUP BY k, f`,
        ),
      ]);
      const out = Object.fromEntries(
        ids.map((id) => [
          id,
          { recent: [], devices: [], ips: [], countries: [], rules: {} },
        ]),
      );
      for (const { k, ...e } of events) out[k]?.recent.push(e);
      for (const { k, ...r } of devices) out[k]?.devices.push(r);
      for (const { k, ...r } of ips) out[k]?.ips.push(r);
      const busiest = (a, b) => b.n - a.n || b.last - a.last;
      for (const r of rules)
        if (out[r.k])
          out[r.k].rules[r.rule] = (out[r.k].rules[r.rule] ?? 0) + r.n;
      for (const r of flags) {
        const name = String(r.f ?? "");
        if (!out[r.k] || !name.startsWith("rule:")) continue;
        const id = name.slice(5);
        out[r.k].rules[id] = Math.max(out[r.k].rules[id] ?? 0, r.n);
      }
      for (const row of Object.values(out)) {
        const byCountry = new Map();
        for (const i of row.ips)
          if (i.country)
            byCountry.set(i.country, (byCountry.get(i.country) ?? 0) + i.n);
        row.countries = [...byCountry]
          .sort((a, b) => b[1] - a[1])
          .map(([country, n]) => ({ country, n }));
        row.totals = { devices: row.devices.length, ips: row.ips.length };
        row.devices = row.devices.sort(busiest).slice(0, top);
        row.ips = row.ips.sort(busiest).slice(0, top);
      }
      return out;
    },

    async labelHits(ctx, ids) {
      if (!ids.length) return [];
      const scope = (ps, ...more) =>
        where(
          ps,
          ctx,
          "type = 'account'",
          `account IN (${ids.map((k) => ps.add(k)).join(", ")})`,
          ...more,
        );
      const [flags, rules] = await Promise.all([
        run(
          (ps) => `SELECT account AS k, ${d.explodeSelect} AS f, count(*) AS n
            FROM ${d.explode(scope(ps), (x) => `${x} LIKE 'signal:%' OR ${x} LIKE 'account:%' OR ${x} LIKE 'rule:%'`)}
            GROUP BY k, f`,
        ),
        run(
          (ps) => `SELECT account AS k, rule AS f, count(*) AS n
            FROM events ${scope(ps, "rule != ''")} GROUP BY account, rule`,
        ),
      ]);
      return [
        ...flags
          .map((r) => ({ k: r.k, f: String(r.f ?? "") }))
          .filter(
            ({ f }) =>
              /^(signal|account|rule):/.test(f) && f !== "account:proof",
          ),
        ...rules.map((r) => ({ k: r.k, f: `rule:${r.f}` })),
      ];
    },

    async asnNames(ctx, asns) {
      const ids = [...new Set(asns.map(Number).filter((a) => a > 0))];
      if (!ids.length) return {};
      const rows = await run(
        (ps) => `SELECT asn, asn_org AS org, count(*) AS n
          FROM events ${where(
            ps,
            { siteKey: ctx.siteKey, to: ctx.to },
            `asn IN (${ids.map((a) => ps.add(a, "Int64")).join(", ")})`,
            "asn_org != ''",
          )}
          GROUP BY asn, asn_org ORDER BY n DESC LIMIT ${ps.add(ids.length * 4, "UInt32")}`,
      );
      const best = {};
      for (const r of rows)
        if (!/^AS\d+$/i.test(r.org)) best[Number(r.asn)] ??= r.org;
      return best;
    },

    async clusterEdges(ctx, caps) {
      const scope = (ps, col) =>
        where(ps, ctx, "type = 'account'", "account != ''", `${col} != ''`);
      const infra = (ps) =>
        `CASE WHEN ${INFRA_FLAGS.map((f) => d.flagHas(ps.add(f))).join(" OR ")} THEN 1 ELSE 0 END`;
      const [devices, ips, accounts] = await Promise.all([
        run(
          (ps) => `SELECT v, account, n, first, last, u FROM (
            SELECT v, account, n, first, last,
              count(*) OVER (PARTITION BY v) AS u,
              row_number() OVER (PARTITION BY v ORDER BY n DESC) AS rn
            FROM (SELECT fp AS v, account, count(*) AS n, min(ts) AS first, max(ts) AS last
              FROM events ${scope(ps, "fp")} GROUP BY fp, account) AS g) AS w
          WHERE u >= 2 AND (u <= ${ps.add(caps.device, "UInt32")} OR rn = 1)
          LIMIT ${ps.add(caps.edges, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT v, b, account, n, first, last, x, bx, u FROM (
            SELECT v, b, account, n, first, last, x,
              count(*) OVER (PARTITION BY v, b) AS u,
              max(x) OVER (PARTITION BY v, b) AS bx,
              row_number() OVER (PARTITION BY v, b ORDER BY n DESC) AS rn
            FROM (SELECT ip AS v, ${d.bucket(ps.add(caps.window, "Int64"))} AS b, account,
                count(*) AS n, min(ts) AS first, max(ts) AS last, max(${infra(ps)}) AS x
              FROM events ${scope(ps, "ip")} GROUP BY ip, b, account) AS g) AS w
          WHERE u >= 2 AND (u <= ${ps.add(caps.ip, "UInt32")}
            OR (bx = 1 AND u <= ${ps.add(caps.infra, "UInt32")}) OR rn = 1)
          LIMIT ${ps.add(caps.edges, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT account, min(ts) AS first, max(ts) AS last,
            min(CASE WHEN action LIKE 'signup:%' THEN ts END) AS signup
          FROM events ${scope(ps, "account")}
          GROUP BY account ORDER BY first DESC LIMIT ${ps.add(caps.accounts, "UInt32")}`,
        ),
      ]);
      return { devices, ips, accounts };
    },

    async clusterMembers(ctx, accounts) {
      const ids = accounts.filter((a) => HEX16.test(a));
      if (!ids.length) return [];
      const inside = `ts >= ${Number(ctx.from)}`;
      return run(
        (ps) => `SELECT account AS v, min(ts) AS ever,
          min(CASE WHEN ${inside} THEN ts END) AS first,
          max(CASE WHEN ${inside} THEN ts END) AS last,
          ${when(inside)} AS n,
          ${risks.map((c) => `${lastOf(c, 1, inside)} AS now_${c}`).join(", ")},
          ${lastOf("score", 100, inside)} AS now_score,
          ${current(inside)} AS peak,
          ${when(`${inside} AND outcome = 'challenge'`)} AS challenged,
          ${when(`${inside} AND outcome = 'block'`)} AS blocked,
          ${when(`${inside} AND ${FAIL}`)} AS failed,
          min(CASE WHEN ${inside} AND action LIKE 'signup:%' THEN ts END) AS signup
        FROM events ${where(
          ps,
          { siteKey: ctx.siteKey, to: ctx.to },
          "type = 'account'",
          literalIn("account", ids),
        )}
        GROUP BY account`,
      );
    },

    async clusterNodes(ctx, fps, ips) {
      const devices = fps.filter((f) => HEX16.test(f));
      const addrs = ips.filter((i) => IP_TEXT.test(i));
      const scope = (ps, col, list) =>
        where(ps, ctx, "type = 'account'", literalIn(col, list));
      const [d0, i0] = await Promise.all([
        devices.length
          ? run(
              (ps) => `SELECT fp AS v, max(browser) AS browser, max(os) AS os,
                max(platform) AS platform, count(*) AS n, min(ts) AS first, max(ts) AS last
              FROM events ${scope(ps, "fp", devices)} GROUP BY fp`,
            )
          : [],
        addrs.length
          ? run(
              (ps) => `SELECT ip AS v, max(asn) AS asn, max(asn_org) AS org,
                max(country) AS country, max(city) AS city, count(*) AS n,
                min(ts) AS first, max(ts) AS last
              FROM events ${scope(ps, "ip", addrs)} GROUP BY ip`,
            )
          : [],
      ]);
      return { devices: d0, ips: i0 };
    },

    async clusterTimeline(ctx, accounts, bucketMs) {
      const ids = accounts.filter((a) => HEX16.test(a));
      if (!ids.length) return [];
      return run(
        (ps) => `SELECT ${d.bucket(ps.add(bucketMs, "Int64"))} AS b,
          count(DISTINCT CASE WHEN action LIKE 'signup:%' THEN account END) AS signups,
          ${when(`action LIKE 'login:%' AND ${OK}`)} AS logins,
          ${when(`action LIKE 'login:%' AND ${FAIL}`)} AS failed
        FROM events ${where(ps, ctx, "type = 'account'", literalIn("account", ids))}
        GROUP BY b ORDER BY b`,
      );
    },
    async flagSets(ctx, { flag = null, min = 1, limit = 20_000 } = {}) {
      const keep = (x) => `${x} LIKE 'signal:%' OR ${x} LIKE 'account:%'`;
      const set =
        d.name === "clickhouse"
          ? `arraySort(arrayFilter(x -> ${keep("x")}, flags))`
          : d.name === "duckdb"
            ? `list_sort(list_filter(flags, lambda x: ${keep("x")}))`
            : null;
      if (!set) return [];
      const size = d.name === "clickhouse" ? `length(${set})` : `len(${set})`;
      const rows = await run(
        (ps) => `SELECT account, ${set} AS fl, count(*) AS n
          FROM events ${where(
            ps,
            ctx,
            "type = 'account'",
            flag && d.flagHas(ps.add(flag)),
            `${size} >= ${ps.add(min, "UInt32")}`,
          )}
          GROUP BY account, fl ORDER BY n DESC
          LIMIT ${ps.add(limit, "UInt32")}`,
      );
      return rows.map((r) => ({
        ...r,
        fl: Array.isArray(r.fl)
          ? r.fl
          : typeof r.fl === "string" && r.fl
            ? JSON.parse(r.fl)
            : [],
      }));
    },

    async signalPlaces(ctx, flag, limit = 8) {
      const scoped = (ps, ...extra) =>
        where(ps, ctx, "type = 'account'", d.flagHas(ps.add(flag)), ...extra);
      const users = "count(DISTINCT CASE WHEN account != '' THEN account END)";
      const [countries, networks] = await Promise.all([
        run(
          (
            ps,
          ) => `SELECT country AS v, count(*) AS n, ${users} AS users, max(ts) AS last
            FROM events ${scoped(ps, "country != ''")}
            GROUP BY country ORDER BY n DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
        run(
          (ps) => `SELECT asn, max(asn_org) AS org, max(country) AS country,
              count(*) AS n, ${users} AS users, count(DISTINCT ip) AS ips, max(ts) AS last
            FROM events ${scoped(ps, "asn > 0")}
            GROUP BY asn ORDER BY n DESC LIMIT ${ps.add(limit, "UInt32")}`,
        ),
      ]);
      return { countries, networks };
    },
  };
  cache.set(store, queries);
  return queries;
}
