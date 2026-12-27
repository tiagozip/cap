import { buildWhere, READ_LIMITS } from "./queries.js";
import { siteKeyIn } from "./schema.js";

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
const ENTITY_COLUMNS = [
  "ts",
  "type",
  "outcome",
  "ip",
  "country",
  "asn",
  "asn_org",
  "browser",
  "os",
  "platform",
  "fp",
  "score",
  "rule",
  "token_id",
  "city",
  "lat",
  "lon",
  "account",
  "action",
  ...RISKS,
];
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
const GROUP_COLUMNS = {
  country: "country",
  network: "asn",
  browser: "browser",
  os: "os",
};
const TREND = 24;
const GROUPS_MAX = 20_000;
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
  "part",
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
const D1_UNIONS = 5;

export function profileQueries(store) {
  if (!store?.dialect || !store.query) return null;
  const hit = cache.get(store);
  if (hit) return hit;
  const d = store.dialect;
  const lastOf = (c, scale = 1, cond = "") =>
    `(max(CASE WHEN ${c} IS NOT NULL${cond ? ` AND ${cond}` : ""} THEN ts * 1000 + round(${c} * ${scale}) END) % 1000)`;
  const current = (cond) =>
    d.greatest(RISKS.map((c) => `coalesce(${lastOf(c, 1, cond)}, 0)`));

  const run = async (build) => {
    const ps = new Params(d);
    const sql = build(ps);
    return (await store.query(sql, ps.values, READ_LIMITS)).map(shape);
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

  const matching = (ps, ctx, key, filters = []) => {
    const found = (list) =>
      `(SELECT ${key} FROM events ${buildWhere(d, ps, { ...ctx, filters: list })} AND type = 'account' AND ${key} != '')`;
    const wanted = filters.filter((f) => !f.neg);
    return [
      ...(wanted.length ? [`${key} IN ${found(wanted)}`] : []),
      ...filters
        .filter((f) => f.neg)
        .map((f) => `${key} NOT IN ${found([{ ...f, neg: false }])}`),
    ];
  };

  const fromOnce = async (scope, columns, parts) => {
    const all = Object.entries(parts);
    const names = [...new Set(all.flatMap(([, p]) => Object.keys(p.cols)))];
    const size = d.name === "d1" ? D1_UNIONS : all.length;
    const found = await Promise.all(
      Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
        run((ps) => {
          const picks = all.slice(i * size, (i + 1) * size).map(([name, p]) => {
            const wanted = p.where?.length
              ? ` WHERE ${p.where.join(" AND ")}`
              : "";
            const limit = p.limit ? ` LIMIT ${ps.add(p.limit, "UInt32")}` : "";
            return `SELECT '${name}' AS part, ${names.map((n) => (p.cols[n] ? n : `NULL AS ${n}`)).join(", ")}
              FROM (SELECT ${Object.entries(p.cols)
                .map(([n, x]) => `${x} AS ${n}`)
                .join(", ")} FROM ${p.from ?? "mine AS events"}${wanted}${
                p.group ? ` GROUP BY ${p.group}` : ""
              }${p.order ? ` ORDER BY ${p.order}` : ""}${limit}) AS picked`;
          });
          return `WITH mine AS ${d.once} (SELECT ${columns.join(", ")} FROM ${scope(ps)})
            ${picks.join(" UNION ALL ")}`;
        }),
      ),
    );
    const out = Object.fromEntries(all.map(([name]) => [name, []]));
    for (const row of found.flat())
      out[row.part].push(
        Object.fromEntries(
          Object.keys(parts[row.part].cols).map((n) => [n, row[n]]),
        ),
      );
    return out;
  };

  const botScores = (rows) => ({
    latest: rows[0]?.score ?? null,
    max: rows.length ? Math.max(...rows.map((r) => r.score)) : null,
    byToken: Object.fromEntries(
      rows.filter((r) => r.token_id).map((r) => [r.token_id, r.score]),
    ),
  });

  const queries = {
    async entity(ctx, { limit = 50 } = {}) {
      const byAccount = ctx.field === "account";
      const seen = { n: "count(*)", failed: when(FAIL) };
      const span = { first: "min(ts)", last: "max(ts)" };
      const challenged = when("outcome = 'challenge'");
      const blocked = when("outcome = 'block'");
      const isAccount = ["type = 'account'", "account != ''"];
      const found = await fromOnce(
        (ps) => `events ${where(ps, { ...ctx, account: byAccount })}`,
        ENTITY_COLUMNS,
        {
          totals: {
            cols: {
              events: "count(*)",
              ...span,
              ips: "count(DISTINCT ip)",
              countries:
                "count(DISTINCT CASE WHEN country != '' THEN country END)",
              networks: "count(DISTINCT CASE WHEN asn != 0 THEN asn END)",
              devices: "count(DISTINCT CASE WHEN fp != '' THEN fp END)",
              accounts:
                "count(DISTINCT CASE WHEN type = 'account' AND account != '' THEN account END)",
              failed: when(FAIL),
              challenged,
              blocked,
              browser: "max(browser)",
              os: "max(os)",
              platform: "max(platform)",
              ...Object.fromEntries(RISKS.map((c) => [c, `max(${c})`])),
            },
          },
          ...(ctx.field !== "fp" && {
            devices: {
              cols: {
                fp: "fp",
                browser: "max(browser)",
                os: "max(os)",
                platform: "max(platform)",
                ...seen,
                challenged,
                blocked,
                ...span,
              },
              where: ["fp != ''"],
              group: "fp",
              order: "last DESC",
              limit,
            },
          }),
          ips: {
            cols: {
              ip: "ip",
              asn: "max(events.asn)",
              org: "max(asn_org)",
              country: "max(events.country)",
              ...seen,
              ...span,
            },
            where: ["ip != ''"],
            group: "ip",
            order: "last DESC",
            limit,
          },
          networks: {
            cols: {
              asn: "asn",
              label: "max(asn_org)",
              country: "max(events.country)",
              ...seen,
              ...span,
            },
            where: ["asn != 0"],
            group: "asn",
            order: "last DESC",
            limit,
          },
          countries: {
            cols: { country: "country", ...seen, ...span },
            where: ["country != ''"],
            group: "country",
            order: "n DESC",
            limit,
          },
          locations: {
            cols: {
              city: "city",
              country: "country",
              lat: "avg(events.lat)",
              lon: "avg(events.lon)",
              n: "count(*)",
              last: "max(ts)",
            },
            where: ["events.lat IS NOT NULL", "events.lon IS NOT NULL"],
            group: "city, country",
            order: "n DESC",
            limit,
          },
          ...(!byAccount && {
            accounts: {
              cols: {
                account: "account",
                n: "count(*)",
                attempts: when(ATTEMPT),
                failed: when(FAIL),
                succeeded: when(OK),
                challenged: when(`outcome = 'challenge' AND ${ATTEMPT}`),
                blocked,
                stepups: when(STEPUP),
                ...span,
              },
              where: isAccount,
              group: "account",
              order: "last DESC",
              limit,
            },
          }),
          proofs: {
            cols: {
              account: "account",
              fp: "fp",
              asn: "asn",
              country: "country",
              ts: "max(events.ts)",
            },
            where: [...isAccount, PROOF],
            group: "account, fp, asn, country",
            order: "max(events.ts) DESC",
            limit,
          },
          latest: {
            cols: { ts: "ts", ...Object.fromEntries(RISKS.map((c) => [c, c])) },
            where: [
              "type = 'account'",
              `(${RISKS.map((c) => `${c} IS NOT NULL`).join(" OR ")})`,
            ],
            order: "ts DESC",
            limit: 1,
          },
          ...(byAccount
            ? {
                tokens: {
                  cols: { token_id: "token_id", ts: "max(events.ts)" },
                  where: ["token_id != ''"],
                  group: "token_id",
                  order: "max(events.ts) DESC",
                  limit: 200,
                },
              }
            : {
                scores: {
                  cols: { token_id: "token_id", ts: "ts", score: "score" },
                  where: ["type IN ('redeem', 'account')", "score IS NOT NULL"],
                  order: "ts DESC",
                  limit: 500,
                },
              }),
        },
      );
      const bot = botScores(
        found.scores ??
          (await queries.scoresOf(
            ctx,
            found.tokens.map((t) => t.token_id),
          )),
      );
      const [totals] = found.totals;
      const peaks = {};
      for (const c of RISKS) {
        peaks[c] = totals[c];
        delete totals[c];
      }
      const named = ({ asn, label, country, ...r }) =>
        asn == null ? { v: country, ...r } : { v: asn, label, country, ...r };
      return {
        totals,
        devices: found.devices ?? [],
        ips: found.ips,
        networks: found.networks.map(named),
        countries: found.countries.map(named),
        locations: found.locations,
        accounts: found.accounts ?? [],
        proofs: found.proofs,
        scores: {
          latest: { ...found.latest[0], score: bot.latest },
          max: { ...peaks, score: bot.max },
        },
        tokenScores: bot.byToken,
      };
    },

    async scoresOf(ctx, tokens) {
      if (!tokens.length) return [];
      return run(
        (ps) => `SELECT token_id, ts, score FROM events
          ${where(
            ps,
            { siteKey: ctx.siteKey, from: ctx.from, to: ctx.to },
            "type IN ('redeem', 'account')",
            "score IS NOT NULL",
            `token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})`,
          )}
          ORDER BY ts DESC LIMIT ${ps.add(500, "UInt32")}`,
      );
    },

    async tokenScores(siteKey, tokens, since) {
      if (!tokens.length) return {};
      const rows = await run(
        (ps) => `SELECT token_id, max(score) AS score FROM events
          WHERE ${siteKeyIn(ps, siteKey)} AND type = 'redeem' AND events.score IS NOT NULL
          AND events.ts >= ${ps.add(since, "Int64")} AND token_id IN (${tokens.map((t) => ps.add(t)).join(", ")})
          GROUP BY token_id`,
      );
      return Object.fromEntries(rows.map((r) => [r.token_id, r.score]));
    },

    async insight(ctx, event, bucketMs) {
      const past = { ...ctx, from: 2 * ctx.from - ctx.to };
      const starts = (ps, name) => d.startsWith("action", ps.add(`${name}:`));
      const isNow = (ps) => `events.ts >= ${ps.add(ctx.from, "Int64")}`;
      const [buckets, people, flags] = await Promise.all([
        run((ps) => {
          const mine = starts(ps, event);
          const login = event === "login" ? mine : starts(ps, "login");
          const tried = `${mine} AND ${ATTEMPT}`;
          const waved = `${login} AND ${ATTEMPT} AND (${ATTACK_FLAGS.map((f) => d.flagHas(ps.add(f))).join(" OR ")})`;
          return `SELECT CASE WHEN ${isNow(ps)} THEN ${d.bucket(ps.add(bucketMs, "Int64"))} ELSE -1 END AS b,
              ${when(mine)} AS n, ${when(tried)} AS attempts,
              ${when(`${mine} AND ${FAIL}`)} AS failed,
              ${when(`${mine} AND ${OK}`)} AS succeeded,
              ${when(`${tried} AND outcome = 'pass'`)} AS allowed,
              ${when(`${tried} AND outcome = 'challenge'`)} AS challenged,
              ${when(`${tried} AND outcome = 'block'`)} AS denied,
              ${when(`${mine} AND ${STEPUP}`)} AS stepups,
              ${when(waved)} AS waved,
              ${when(`${waved} AND events.ts >= ${ps.add(Date.now() - ATTACK_NOW, "Int64")}`)} AS waving,
              max(CASE WHEN ${waved} THEN events.ts END) AS last
            FROM events ${where(ps, past, "type = 'account'", `(${mine} OR ${login})`)}
            GROUP BY b ORDER BY b`;
        }),
        run(
          (ps) => `WITH seen AS ${d.once} (
              SELECT ${`CASE WHEN ${isNow(ps)} THEN 1 ELSE 0 END`} AS cur, account, rule, reason,
                ${when(ATTEMPT)} AS attempts,
                ${when(`${ATTEMPT} AND outcome = 'pass'`)} AS allowed,
                ${when(`${ATTEMPT} AND outcome = 'challenge'`)} AS challenged,
                ${when(`${ATTEMPT} AND outcome = 'block'`)} AS denied,
                ${when(FAIL)} AS failed, max(CASE WHEN ${ATTEMPT} THEN events.ts END) AS last
              FROM events ${where(ps, past, "type = 'account'", starts(ps, event))}
              GROUP BY cur, account, rule, reason)
            SELECT * FROM (SELECT 'rule' AS k, rule AS v, sum(attempts) AS n, sum(allowed) AS allowed,
                sum(challenged) AS challenged, sum(denied) AS denied,
                count(DISTINCT account) AS accounts, max(last) AS last
              FROM seen WHERE cur = 1 AND rule != '' AND attempts > 0
              GROUP BY rule ORDER BY n DESC, v LIMIT ${ps.add(10, "UInt32")}) AS rules
            UNION ALL
            SELECT * FROM (SELECT 'reason' AS k, reason AS v, sum(failed) AS n, 0 AS allowed,
                0 AS challenged, 0 AS denied,
                count(DISTINCT account) AS accounts, 0 AS last
              FROM seen WHERE cur = 1 AND failed > 0
              GROUP BY reason ORDER BY n DESC, v LIMIT ${ps.add(8, "UInt32")}) AS reasons
            UNION ALL
            SELECT 'current' AS k, '' AS v, 0 AS n, 0 AS allowed, 0 AS challenged, 0 AS denied,
              count(DISTINCT account) AS accounts, 0 AS last FROM seen WHERE cur = 1
            UNION ALL
            SELECT 'previous' AS k, '' AS v, 0 AS n, 0 AS allowed, 0 AS challenged, 0 AS denied,
              count(DISTINCT account) AS accounts, 0 AS last FROM seen WHERE cur = 0`,
        ),
        run(
          (
            ps,
          ) => `SELECT v, sum(tries) AS attempts, sum(succeeded) AS succeeded,
              sum(failed) AS failed, count(*) AS accounts,
              ${when("tries > 0")} AS tried
            FROM (SELECT ${d.explodeSelect} AS v, account, ${when(ATTEMPT)} AS tries,
                ${when(OK)} AS succeeded, ${when(FAIL)} AS failed
              FROM ${d.explode(where(ps, ctx, "type = 'account'", starts(ps, event)), (x) => `(${NAMED(x)} OR ${x} LIKE 'method:%')`)}
              GROUP BY v, account HAVING ${NAMED("v")} OR v LIKE 'method:%') AS pairs
            GROUP BY v ORDER BY attempts DESC, succeeded DESC, v`,
        ),
      ]);
      const inRange = buckets.filter((r) => r.b >= 0);
      const before = buckets.filter((r) => r.b < 0);
      const totals = (rows, period) => ({
        ...Object.fromEntries(
          [
            "attempts",
            "failed",
            "succeeded",
            "allowed",
            "challenged",
            "denied",
            "stepups",
          ].map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0)]),
        ),
        accounts: people.find((r) => r.k === period).accounts,
      });
      const waved = (rows, k = "waved") =>
        rows.reduce((sum, r) => sum + r[k], 0);
      const top = (kind) => people.filter((r) => r.k === kind);
      const isMethod = (r) => r.v.startsWith("method:");
      return {
        current: totals(inRange, "current"),
        previous: totals(before, "previous"),
        series: inRange
          .filter((r) => r.n)
          .map(
            ({
              b,
              attempts,
              failed,
              succeeded,
              allowed,
              challenged,
              denied,
            }) => ({
              b,
              attempts,
              failed,
              succeeded,
              allowed,
              challenged,
              denied,
            }),
          ),
        actions: inRange
          .filter((r) => r.attempts)
          .map(({ b, allowed, challenged, denied }) => ({
            b,
            allowed,
            challenged,
            denied,
          })),
        rules: top("rule").map(({ k, ...r }) => r),
        signals: flags
          .filter((r) => r.tried && !isMethod(r))
          .slice(0, 12)
          .map((r) => ({ v: r.v, n: r.attempts, accounts: r.tried })),
        reasons: top("reason").map(({ v, n, accounts }) => ({
          v,
          n,
          accounts,
        })),
        methods: flags
          .filter(isMethod)
          .slice(0, 8)
          .map(({ tried, ...r }) => ({ ...r, v: r.v.slice(7) })),
        attack: {
          n: waved(inRange),
          previous: waved(before),
          now: waved(buckets, "waving"),
          last: Math.max(0, ...buckets.map((r) => r.last)) || null,
          series: inRange
            .filter((r) => r.waved)
            .map((r) => ({ b: r.b, n: r.waved })),
        },
      };
    },

    async risk(ctx, { threshold = 70, limit = 8, bucketMs } = {}) {
      const span = ctx.to - ctx.from;
      const prev = { ...ctx, from: ctx.from - span };
      const peak = current();
      const periods = (ps) => {
        const cur = `ts >= ${ps.add(ctx.from, "Int64")}`;
        const both = (name, cond) =>
          `${when(`${cur} AND ${cond}`)} AS ${name}, ${when(`NOT (${cur}) AND ${cond}`)} AS prev_${name}`;
        return [
          both("logins", "action LIKE 'login:attempt%'"),
          both("succeeded", `action LIKE 'login:%' AND ${OK}`),
          both("failed", `action LIKE 'login:%' AND ${FAIL}`),
          both("challenged", `${ATTEMPT} AND outcome = 'challenge'`),
          both("denied", `${ATTEMPT} AND outcome = 'block'`),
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
                  ${RISKS.map((c) => `${lastOf(c)} AS top_${c}`).join(", ")},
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
          return `SELECT ${periods(ps)} FROM events ${w}`;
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
              ${when("ts IS NOT NULL")} AS here, ${when("earlier = 1")} AS prev_here,
              ${when(`first >= ${start}`)} AS users,
              ${when(`first >= ${before} AND first < ${start}`)} AS prev_users
            FROM (SELECT seen, earlier, now, old, first, last AS ts FROM (SELECT account,
                min(ts) AS first, max(CASE WHEN ${cur} THEN ts END) AS last,
                max(CASE WHEN events.ts >= ${before} THEN 1 ELSE 0 END) AS seen,
                max(CASE WHEN ${old} THEN 1 ELSE 0 END) AS earlier,
                ${current(cur)} AS now, ${current(old)} AS old
              FROM events ${where(ps, { siteKey: ctx.siteKey, to: ctx.to }, "type = 'account'", "account != ''")}
              GROUP BY account) AS grouped) AS latest
            GROUP BY b`;
        }),
      ]);
      const ranking = rankDevices();
      const [users, [ranked], devices] = await Promise.all([
        top(
          "account",
          "count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices, max(country) AS country,",
        ),
        ranking,
        top(
          "fp",
          "count(DISTINCT account) AS accounts, max(browser) AS browser, max(os) AS os, max(country) AS country,",
          ranking.then((rows) => rows.filter((r) => r.hit)),
        ),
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
        users: sum("here"),
        prev_users: sum("prev_here"),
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
        filters,
        threshold = 70,
        brief = false,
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
        extra.push(...matching(ps, ctx, key, filters));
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
        ...Object.fromEntries(RISKS.map((c) => [`now_${c}`, lastOf(c)])),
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
      const grouped = (ps, more = {}) => {
        const cur = `events.ts >= ${ps.add(ctx.from, "Int64")}`;
        return `(SELECT ${key} AS v, max(CASE WHEN ${cur} THEN 1 ELSE 0 END) AS inside,
            ${current(cur)} AS peak, ${when(`${cur} AND outcome = 'challenge'`)} AS challenged,
            ${when(`${cur} AND outcome = 'block'`)} AS blocked,
            ${when(`${cur} AND ${FAIL}`)} AS failed, min(ts) AS ever${Object.entries(
              more,
            )
              .map(([a, x]) => `, ${x(cur)} AS ${a}`)
              .join("")}
            FROM events ${scope(ps, true)} GROUP BY ${key}) AS grouped`;
      };
      const kinds = (ps) => ({
        all: "inside = 1",
        risky: `inside = 1 AND peak >= ${ps.add(threshold, "Float64")}`,
        new: `ever >= ${ps.add(ctx.from, "Int64")}`,
        challenged: "challenged > 0",
        denied: "blocked > 0",
        failed: "failed > 0",
      });
      const shownPreset = preset === "review" ? "risky" : preset;
      const tallied = (conds, over = "") =>
        Object.entries(conds)
          .map(([k, cond]) => `${when(cond)}${over} AS all_${k}`)
          .join(", ");
      const tally = () =>
        run((ps) => `SELECT ${tallied(kinds(ps))} FROM ${grouped(ps)}`);
      const sortable = {
        n: (cur) => when(cur),
        first: (cur) => `min(CASE WHEN ${cur} THEN ts END)`,
        last: (cur) => `max(CASE WHEN ${cur} THEN ts END)`,
        ...Object.fromEntries(
          RISKS.map((c) => [`now_${c}`, (cur) => lastOf(c, 1, cur)]),
        ),
        now_score: (cur) => lastOf("score", 100, cur),
        shown: (cur) =>
          `CASE WHEN ${current(cur)} > 0 THEN ${current(cur)} ELSE coalesce(${lastOf("score", 100, cur)}, 0) END`,
        ...(exprs[by] === "1" && { [by]: () => "1" }),
      };
      const together = async () => {
        const rows = await run((ps) => {
          const conds = kinds(ps);
          const wanted = Object.hasOwn(conds, shownPreset)
            ? conds[shownPreset]
            : conds.all;
          return `SELECT * FROM (SELECT grouped.*, ${tallied(conds, " OVER ()")}
              FROM ${grouped(ps, Object.fromEntries(sorted.map((a) => [a, sortable[a]])))}) AS ranked
            WHERE ${wanted} ORDER BY ${order}, v ASC
            LIMIT ${ps.add(limit, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`;
        });
        return [rows, rows.length ? rows : await tally()];
      };
      const apart = async () => {
        const counted = tally();
        if (pairwise) await counted;
        return Promise.all([pick(), counted]);
      };
      const [picked, [counts]] = brief
        ? [[], []]
        : await (sorted.every((a) => sortable[a]) ? together() : apart());
      const ids = brief ? keys : picked.map((r) => r.v);
      const chunks = [];
      for (let i = 0; i < ids.length; i += d1 ? D1_KEYS : ids.length)
        chunks.push(ids.slice(i, i + (d1 ? D1_KEYS : ids.length)));
      const pages = await Promise.all(
        chunks.map(async (chunk) => {
          const inChunk = (ps) =>
            where(
              ps,
              ctx,
              "type = 'account'",
              `${key} IN (${chunk.map((k) => ps.add(k)).join(", ")})`,
            );
          const [found, flags] = await Promise.all([
            fromOnce((ps) => `events ${inChunk(ps)}`, ENTITY_COLUMNS, {
              full: { cols: { v: key, ...exprs }, group: key },
              recent: {
                cols: {
                  v: key,
                  ts: "ts",
                  account: "account",
                  fp: "fp",
                  ip: "ip",
                  country: "country",
                  city: "city",
                  asn: "asn",
                  org: "asn_org",
                  browser: "browser",
                  os: "os",
                  platform: "platform",
                },
                order: "ts DESC",
                limit: Math.min(chunk.length * 40, 4000),
              },
            }),
            brief
              ? []
              : run(
                  (
                    ps,
                  ) => `SELECT ${key} AS k, ${d.explodeSelect} AS f, count(*) AS n
              FROM ${d.explode(inChunk(ps), NAMED)}
              GROUP BY k, f`,
                ),
          ]);
          return { ...found, flags };
        }),
      );
      const [full, recent, flags] = ["full", "recent", "flags"].map((part) =>
        pages.flatMap((page) => page[part]),
      );
      const byKey = new Map(full.map((r) => [r.v, r]));
      const rows = ids.map((v) => byKey.get(v)).filter(Boolean);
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
        total: counts?.[`all_${shownPreset}`] ?? rows.length,
        counts: counts && {
          all: counts.all_all,
          risky: counts.all_risky,
          new: counts.all_new,
          challenged: counts.all_challenged,
          denied: counts.all_denied,
          failed: counts.all_failed,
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
      const cols = [...RISKS, "score"];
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
      const scope = (ps, c = ctx) =>
        where(ps, c, "type = 'account'", d.flagHas(ps.add(flag)));
      const challenged = when("outcome = 'challenge'");
      const denied = when("outcome = 'block'");
      const failed = when(FAIL);
      const users = "count(DISTINCT CASE WHEN account != '' THEN account END)";
      const n = "count(*)";
      const last = "max(ts)";
      const [found, [previous], together] = await Promise.all([
        fromOnce((ps) => `events ${scope(ps)}`, ENTITY_COLUMNS, {
          totals: {
            cols: {
              n,
              users,
              devices: "count(DISTINCT CASE WHEN fp != '' THEN fp END)",
              ips: "count(DISTINCT CASE WHEN ip != '' THEN ip END)",
              allowed: when("outcome = 'pass'"),
              challenged,
              denied,
              failed,
              first: "min(ts)",
              last,
              ...Object.fromEntries(
                [...RISKS, "score"].map((c) => [c, `avg(events.${c})`]),
              ),
            },
          },
          series: {
            cols: {
              b: d.bucket(Number(bucketMs)),
              allowed: when("outcome = 'pass'"),
              challenged,
              denied,
            },
            group: "b",
            order: "b",
          },
          users: {
            cols: {
              account: "account",
              n,
              failed,
              challenged,
              blocked: denied,
              last,
            },
            where: ["account != ''"],
            group: "account",
            order: "n DESC, last DESC",
            limit,
          },
          devices: {
            cols: {
              fp: "fp",
              browser: "max(events.browser)",
              os: "max(events.os)",
              n,
              users,
              last,
            },
            where: ["fp != ''"],
            group: "fp",
            order: "n DESC, last DESC",
            limit,
          },
          ips: {
            cols: {
              ip: "ip",
              org: "max(asn_org)",
              country: "max(events.country)",
              n,
              failed,
              users,
              last,
            },
            where: ["ip != ''"],
            group: "ip",
            order: "n DESC, last DESC",
            limit,
          },
          rules: {
            cols: { v: "rule", n, challenged, denied },
            where: ["rule != ''"],
            group: "rule",
            order: "n DESC",
            limit,
          },
          actions: {
            cols: { v: "action", n },
            group: "action",
            order: "n DESC",
            limit: 12,
          },
        }),
        run(
          (ps) =>
            `SELECT count(*) AS n FROM events ${scope(ps, {
              ...ctx,
              from: 2 * ctx.from - ctx.to,
              to: ctx.from,
            })}`,
        ),
        run(
          (ps) => `SELECT ${d.explodeSelect} AS v, count(*) AS n
            FROM ${d.explode(
              scope(ps),
              (x) => `(${NAMED(x)}) OR ${x} LIKE 'rule:%'`,
            )}
            GROUP BY v HAVING (v LIKE 'signal:%' OR v LIKE 'account:%' OR v LIKE 'rule:%')
              AND v != 'account:proof' AND v != ${ps.add(flag)}
            ORDER BY n DESC LIMIT ${ps.add(40, "UInt32")}`,
        ),
      ]);
      const [totals] = found.totals;
      return {
        ...found,
        totals: { ...totals, previous: previous?.n ?? 0 },
        together,
      };
    },

    async placeBefore(siteKey, { account, ts, city, country }) {
      const [row] = await run(
        (ps) => `SELECT ts, city, country FROM events
          ${where(ps, { siteKey, to: ts, account: true }, `account = ${ps.add(account)}`, OK, "events.lat IS NOT NULL", "country != ''", `NOT (coalesce(city, '') = ${ps.add(city ?? "")} AND country = ${ps.add(country ?? "")})`)}
          ORDER BY ts DESC LIMIT ${ps.add(1, "UInt32")}`,
      );
      return row ?? null;
    },

    async scoreMoments(ctx, { tokens = null, threshold = 70 } = {}) {
      const scope = { ...ctx, account: true };
      const cols = `id AS event_id, ts, token_id, action AS event_action, outcome AS event_outcome`;
      const attemptFirst = `CASE WHEN ${ATTEMPT} THEN 0 ELSE 1 END`;
      const risk = async () => {
        const rows = await run((ps) => {
          const high = `coalesce(risk_ato, -1) >= ${Number(threshold)}`;
          const ranks = RISKS.flatMap((c) => [
            `row_number() OVER (PARTITION BY ${c} IS NULL ORDER BY ts DESC, ${c} DESC, ${attemptFirst}, id) AS latest_${c}`,
            `row_number() OVER (PARTITION BY ${c} IS NULL ORDER BY ${c} DESC, ${attemptFirst}, ts ASC, id) AS peak_${c}`,
          ]);
          return `SELECT * FROM (
              SELECT ${cols}, account, fp, ip, country, city, asn_org AS org, browser, os,
                ${RISKS.join(", ")}, ${ranks.join(", ")},
                CASE WHEN ${high} THEN 1 ELSE 0 END AS high,
                row_number() OVER (PARTITION BY ${high} ORDER BY ts ASC, id) AS high_at
              FROM events ${where(ps, scope)}
            ) AS ranked
            WHERE ${RISKS.map((c) => `(${c} IS NOT NULL AND (latest_${c} = 1 OR peak_${c} = 1))`).join(" OR ")}
              OR (high = 1 AND high_at <= 500)
            ORDER BY ts, high_at`;
        });
        const picks = RISKS.flatMap((c) =>
          ["latest", "peak"].map((rank) => ({
            c,
            row: rows.find((r) => r[c] != null && r[`${rank}_${c}`] === 1),
          })),
        );
        const loose = [
          ...new Set(
            picks
              .filter(
                ({ row }) =>
                  row?.token_id && !row.event_action.includes(":attempt"),
              )
              .map(({ row }) => row.token_id),
          ),
        ];
        const attempts = loose.length
          ? await run(
              (ps) => `SELECT ${cols}, ${RISKS.join(", ")}
              FROM events ${where(ps, scope, ATTEMPT, `token_id IN (${loose.map((t) => ps.add(t)).join(", ")})`)}
              ORDER BY ts DESC`,
            )
          : [];
        const [atoLatest, atoPeak, abuseLatest, abusePeak] = picks.map(
          ({ c, row }) => {
            if (!row) return null;
            const from =
              (loose.includes(row.token_id) &&
                !row.event_action.includes(":attempt") &&
                attempts.find(
                  (a) => a.token_id === row.token_id && a[c] === row[c],
                )) ||
              row;
            return {
              event_id: from.event_id,
              ts: from.ts,
              token_id: from.token_id,
              event_action: from.event_action,
              event_outcome: from.event_outcome,
              moment_value: from[c],
            };
          },
        );
        return {
          ato: { latest: atoLatest, peak: atoPeak },
          abuse: { latest: abuseLatest, peak: abusePeak },
          risky: rows
            .filter((r) => r.high)
            .map((r) => ({
              event_id: r.event_id,
              ts: r.ts,
              event_action: r.event_action,
              event_outcome: r.event_outcome,
              token_id: r.token_id,
              account: r.account,
              fp: r.fp,
              ip: r.ip,
              country: r.country,
              city: r.city,
              org: r.org,
              browser: r.browser,
              os: r.os,
              risk_ato: r.risk_ato,
            })),
        };
      };
      const bot = async () => {
        if (tokens && !tokens.length) return {};
        const rows = await run((ps) => {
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
          return `SELECT * FROM (
              SELECT ${cols}, score AS moment_value,
                row_number() OVER (ORDER BY ts DESC, id DESC) AS latest,
                row_number() OVER (ORDER BY score DESC, ts ASC, id ASC) AS peak
              FROM events WHERE ${parts.join(" AND ")}
            ) AS scored WHERE latest = 1 OR peak = 1`;
        });
        const at = (rank) => {
          const row = rows.find((r) => Number(r[rank]) === 1);
          return (
            row && {
              event_id: row.event_id,
              ts: row.ts,
              token_id: row.token_id,
              event_action: row.event_action,
              event_outcome: row.event_outcome,
              moment_value: row.moment_value,
            }
          );
        };
        return { latest: at("latest"), peak: at("peak") };
      };
      const [{ ato, abuse, risky }, scored] = await Promise.all([
        risk(),
        bot(),
      ]);
      return {
        ato,
        abuse,
        bot: { latest: scored.latest ?? null, peak: scored.peak ?? null },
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
      const scope = (ps) =>
        where(
          ps,
          ctx,
          "type = 'account'",
          `account IN (${ids.map((k) => ps.add(k)).join(", ")})`,
        );
      const named = run(
        (ps) => `SELECT account AS k, ${d.explodeSelect} AS f, count(*) AS n
          FROM ${d.explode(scope(ps), (x) => `${x} LIKE 'rule:%'`)} GROUP BY k, f`,
      );
      const { events, devices, ips, rules } = await fromOnce(
        (ps) => `events ${scope(ps)}`,
        ENTITY_COLUMNS,
        {
          events: {
            cols: {
              k: "account",
              ts: "ts",
              event_action: "action",
              event_outcome: "outcome",
              rule: "rule",
              country: "country",
              city: "city",
              ip: "ip",
              org: "asn_org",
              browser: "browser",
              os: "os",
              platform: "platform",
              fp: "fp",
              risk_ato: "risk_ato",
              risk_abuse: "risk_abuse",
            },
            from: "(SELECT *, row_number() OVER (PARTITION BY account ORDER BY ts DESC) AS rn FROM mine) AS events",
            where: [`rn <= ${Number(recent)}`],
          },
          devices: {
            cols: {
              k: "account",
              fp: "fp",
              browser: "max(browser)",
              os: "max(os)",
              platform: "max(platform)",
              n: "count(*)",
              last: "max(ts)",
            },
            where: ["fp != ''"],
            group: "account, fp",
          },
          ips: {
            cols: {
              k: "account",
              ip: "ip",
              country: "max(country)",
              org: "max(asn_org)",
              n: "count(*)",
              last: "max(ts)",
            },
            where: ["ip != ''"],
            group: "account, ip",
          },
          rules: {
            cols: { k: "account", rule: "rule", n: "count(*)" },
            where: ["rule != ''"],
            group: "account, rule",
          },
        },
      );
      events.sort((a, b) => b.ts - a.ts);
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
      for (const r of await named) {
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

    async userGroups({ filters = [], ...ctx }, by) {
      const key = GROUP_COLUMNS[by];
      const named = key === "asn" ? "asn != 0" : `${key} != ''`;
      const rows = await run(
        (
          ps,
        ) => `SELECT ${key} AS k, ${key === "asn" ? "max(asn_org)" : key} AS label,
          count(DISTINCT account) AS users, max(ts) AS last,
          ${when(`action LIKE 'signup:%' AND ${OK}`)} AS signups,
          ${when(`action LIKE 'login:%' AND ${OK}`)} AS logins,
          count(DISTINCT CASE WHEN outcome = 'block' THEN account END) AS blocked
        FROM events ${buildWhere(d, ps, { ...ctx, filters })}
          AND type = 'account' AND account != '' AND ${named}
        GROUP BY ${key} ORDER BY users DESC LIMIT ${ps.add(GROUPS_MAX, "UInt32")}`,
      );
      return rows.map((r) => ({ ...r, k: String(r.k) }));
    },

    async userGroupTrends({ filters = [], ...ctx }, by, values) {
      if (!values.length) return {};
      const key = GROUP_COLUMNS[by];
      const size = Math.max(1, Math.ceil((ctx.to - ctx.from) / TREND));
      const first = Math.floor(ctx.from / size);
      const steps = Math.floor((ctx.to - 1) / size) - first + 1;
      const type = key === "asn" ? "Int64" : "String";
      const chunk = d.name === "d1" ? D1_KEYS : values.length;
      const rows = [];
      for (let i = 0; i < values.length; i += chunk)
        rows.push(
          ...(await run(
            (
              ps,
            ) => `SELECT ${key} AS k, ${d.bucket(ps.add(size, "Int64"))} AS b,
              count(DISTINCT account) AS users
            FROM events ${buildWhere(d, ps, { ...ctx, filters })}
              AND type = 'account' AND account != ''
              AND ${key} IN (${values
                .slice(i, i + chunk)
                .map((v) => ps.add(type === "Int64" ? Number(v) : v, type))
                .join(", ")})
            GROUP BY ${key}, b`,
          )),
        );
      const trends = {};
      for (const { k, b, users } of rows) {
        trends[k] ??= Array(steps).fill(0);
        trends[k][Math.round(b / size) - first] = users;
      }
      return trends;
    },

    async accountTotals({ filters, ...ctx }, limit) {
      return run(
        (ps) => `SELECT account, max(ts) AS last,
          ${when(`action LIKE 'signup:%' AND ${OK}`)} AS signups,
          ${when(`action LIKE 'login:%' AND ${OK}`)} AS logins,
          ${when("outcome = 'block'")} AS blocked
        FROM events ${where(ps, ctx, "type = 'account'", "account != ''", ...matching(ps, ctx, "account", filters))}
        GROUP BY account ORDER BY last DESC, account
        LIMIT ${ps.add(limit, "UInt32")}`,
      );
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
          ${RISKS.map((c) => `${lastOf(c, 1, inside)} AS now_${c}`).join(", ")},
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
      const users = "count(DISTINCT CASE WHEN account != '' THEN account END)";
      const { countries, networks } = await fromOnce(
        (ps) =>
          `events ${where(ps, ctx, "type = 'account'", d.flagHas(ps.add(flag)))}`,
        ["ts", "account", "ip", "country", "asn", "asn_org"],
        {
          countries: {
            cols: { v: "country", n: "count(*)", users, last: "max(ts)" },
            where: ["country != ''"],
            group: "country",
            order: "n DESC",
            limit,
          },
          networks: {
            cols: {
              asn: "asn",
              org: "max(asn_org)",
              country: "max(events.country)",
              n: "count(*)",
              users,
              ips: "count(DISTINCT ip)",
              last: "max(ts)",
            },
            where: ["asn > 0"],
            group: "asn",
            order: "n DESC",
            limit,
          },
        },
      );
      return { countries, networks };
    },
  };
  cache.set(store, queries);
  return queries;
}
