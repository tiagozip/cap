import { COLUMN_NAMES } from "./schema.js";

const dialect = {
  name: "clickhouse",
  param: (name, type) => `{${name}:${type}}`,
  bucket: (size) => `intDiv(ts, ${size}) * ${size}`,
  bin: (col, scale, cap) =>
    `toInt64(floor(least(${col}, ${cap}) * ${scale} + 0.001))`,
  flagHas: (p) => `has(flags, ${p})`,
  flagged: "notEmpty(flags)",
  explodeSelect: "arrayJoin(flags)",
  explode: (where, keep) =>
    keep
      ? `events ${where ? `${where} AND` : "WHERE"} arrayExists(x -> ${keep("x")}, flags)`
      : `events ${where}`,
  startsWith: (col, p) => `startsWith(${col}, ${p})`,
  greatest: (xs) => `greatest(${xs.join(", ")})`,
  final: " FINAL",
  once: "",
};

const LOOKUPS = ["account", "fp", "token_id"];
const lookupIndex = (col) =>
  `INDEX ${col}_idx ${col} TYPE bloom_filter GRANULARITY 1`;

const ident = (s) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(s)) {
    throw new Error(`invalid ClickHouse identifier: ${s}`);
  }
  return s;
};

export function createClickhouseStore({
  url,
  user,
  password,
  database,
  retentionDays,
}) {
  const db = ident(database || "cap");
  const base = url.replace(/\/+$/, "");
  const headers = {
    ...(user && { "X-ClickHouse-User": user }),
    ...(password && { "X-ClickHouse-Key": password }),
  };

  const request = async (
    query,
    { body, params, useDb = true, format, settings, timeoutMs = 30_000 } = {},
  ) => {
    const qs = new URLSearchParams({
      ...(useDb && { database: db }),
      output_format_json_quote_64bit_integers: "0",
      date_time_input_format: "best_effort",
      ...(body !== undefined && { query }),
      ...settings,
    });
    for (const [k, v] of Object.entries(params ?? {})) {
      qs.set(
        `param_${k}`,
        String(v).replace(
          /[\\\t\n\r]/g,
          (c) => ({ "\t": "\\t", "\n": "\\n", "\r": "\\r" })[c] ?? "\\\\",
        ),
      );
    }
    const res = await fetch(`${base}/?${qs}`, {
      method: "POST",
      headers,
      body:
        body !== undefined
          ? body
          : format
            ? `${query} FORMAT ${format}`
            : query,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`ClickHouse ${res.status}: ${text.slice(0, 300)}`);
    }
    return text;
  };

  const ttl = (days) =>
    days > 0
      ? `TTL toDateTime(intDiv(ts, 1000)) + INTERVAL ${Math.trunc(days)} DAY`
      : "";

  const list = (values) =>
    `[${values.map((v) => `'${v.replace(/[\\']/g, "\\$&")}'`).join(",")}]`;

  const syncRetention = async (days) => {
    const text = await request(
      "SELECT create_table_query AS q FROM system.tables WHERE database = {db:String} AND name = 'events'",
      { params: { db }, format: "JSON" },
    );
    const current = JSON.parse(text).data[0]?.q.match(
      /\bTTL\b.*?(?:INTERVAL (\d+) DAY|toIntervalDay\((\d+)\))/,
    );
    if ((Number(current?.[1] ?? current?.[2]) || 0) === (days || 0)) return;
    await request(
      days > 0
        ? `ALTER TABLE events MODIFY ${ttl(days)}`
        : "ALTER TABLE events REMOVE TTL",
    );
  };

  return {
    kind: "clickhouse",
    dialect,
    async init() {
      await request(`CREATE DATABASE IF NOT EXISTS ${db}`, { useDb: false });
      await request(`CREATE TABLE IF NOT EXISTS events (
        id String,
        ts Int64,
        site_key LowCardinality(String),
        type LowCardinality(String),
        outcome LowCardinality(String),
        reason LowCardinality(String),
        ip String,
        country LowCardinality(String),
        asn UInt32,
        asn_org LowCardinality(String),
        ua String,
        browser LowCardinality(String),
        os LowCardinality(String),
        platform LowCardinality(String),
        origin LowCardinality(String),
        lang LowCardinality(String),
        fp String,
        protocol LowCardinality(String),
        solve_ms Nullable(UInt32),
        score Nullable(Float32),
        verdict LowCardinality(String),
        agent LowCardinality(String),
        agent_confidence LowCardinality(String),
        agent_verified UInt8,
        flags Array(LowCardinality(String)),
        rule String,
        token_id String,
        city LowCardinality(String),
        lat Nullable(Float32),
        lon Nullable(Float32),
        account String,
        action LowCardinality(String),
        risk_ato Nullable(UInt8),
        risk_abuse Nullable(UInt8),
        path String,
        tz LowCardinality(String),
        flag_details Array(String),
        INDEX ip_idx ip TYPE bloom_filter GRANULARITY 4,
        INDEX id_idx id TYPE bloom_filter GRANULARITY 4,
        ${LOOKUPS.map(lookupIndex).join(",\n        ")}
      ) ENGINE = MergeTree
      PARTITION BY toYYYYMM(toDateTime(intDiv(ts, 1000)))
      ORDER BY (site_key, ts)
      ${ttl(retentionDays)}`);
      await request(
        "ALTER TABLE events ADD COLUMN IF NOT EXISTS city LowCardinality(String), ADD COLUMN IF NOT EXISTS lat Nullable(Float32), ADD COLUMN IF NOT EXISTS lon Nullable(Float32), ADD COLUMN IF NOT EXISTS account String, ADD COLUMN IF NOT EXISTS action LowCardinality(String), ADD COLUMN IF NOT EXISTS risk_ato Nullable(UInt8), ADD COLUMN IF NOT EXISTS risk_abuse Nullable(UInt8), ADD COLUMN IF NOT EXISTS path String, ADD COLUMN IF NOT EXISTS tz LowCardinality(String), ADD COLUMN IF NOT EXISTS flag_details Array(String)",
      );
      await request(
        `ALTER TABLE events ${LOOKUPS.map((col) => `ADD ${lookupIndex(col).replace("INDEX", "INDEX IF NOT EXISTS")}`).join(", ")}`,
      ).catch((e) =>
        console.warn(
          `[cap] Couldn't add the ClickHouse lookup indexes: ${e.message}`,
        ),
      );
      await request(`CREATE TABLE IF NOT EXISTS rollup (
        site_key LowCardinality(String),
        hour Int64,
        verified UInt64,
        failed UInt64,
        ratelimited UInt64
      ) ENGINE = ReplacingMergeTree ORDER BY (site_key, hour)`);
      await syncRetention(retentionDays).catch((e) =>
        console.warn(
          `[cap] Couldn't update the ClickHouse retention: ${e.message}`,
        ),
      );
    },
    async insert(rows) {
      if (!rows.length) return;
      await request(
        `INSERT INTO events (${COLUMN_NAMES.join(", ")}) FORMAT JSONEachRow`,
        {
          body: rows.map((r) => JSON.stringify(r)).join("\n"),
        },
      );
    },
    async insertRollups(rows) {
      if (!rows.length) return;
      await request("INSERT INTO rollup FORMAT JSONEachRow", {
        body: rows.map((r) => JSON.stringify(r)).join("\n"),
      });
    },
    async query(sql, params = {}, { timeoutMs, maxMemory } = {}) {
      if (!timeoutMs) {
        const text = await request(sql, {
          params,
          format: "JSON",
          settings: { readonly: "2" },
        });
        return JSON.parse(text).data;
      }
      const seconds = Math.ceil(timeoutMs / 1000);
      try {
        const text = await request(sql, {
          params,
          format: "JSON",
          timeoutMs: timeoutMs + 2000,
          settings: {
            readonly: "2",
            max_execution_time: String(seconds),
            timeout_overflow_mode: "throw",
            ...(maxMemory && { max_memory_usage: String(maxMemory) }),
          },
        });
        return JSON.parse(text).data;
      } catch (err) {
        const why = /TIMEOUT_EXCEEDED|timed out|TimeoutError|aborted/i.test(
          `${err.message} ${err.name}`,
        )
          ? `This query ran longer than ${seconds} seconds.`
          : /MEMORY_LIMIT_EXCEEDED/.test(err.message)
            ? "This query needs more memory than it is allowed."
            : null;
        if (!why) throw err;
        throw Object.assign(
          new Error(
            `${why} Pick a shorter range, fewer groups or a narrower filter.`,
            { cause: err },
          ),
          { status: 503 },
        );
      }
    },
    async deleteSite(siteKey) {
      const params = { sk: siteKey };
      await request("DELETE FROM events WHERE site_key = {sk:String}", {
        params,
      });
      await request("DELETE FROM rollup WHERE site_key = {sk:String}", {
        params,
      });
    },
    async prune() {
      return 0;
    },
    setRetention: syncRetention,
    async deleteAccounts(siteKey) {
      await request(
        "DELETE FROM events WHERE site_key = {s:String} AND account != ''",
        { params: { s: siteKey } },
      );
    },
    async deleteAccount(siteKey, account) {
      await request(
        "DELETE FROM events WHERE site_key = {s:String} AND account = {a:String}",
        { params: { s: siteKey, a: account } },
      );
    },
    async replaceIps(pairs, from, to) {
      await request(
        "ALTER TABLE events UPDATE ip = transform(ip, {a:Array(String)}, {b:Array(String)}, ip) WHERE ts >= {f:Int64} AND ts < {t:Int64} AND has({a:Array(String)}, ip)",
        {
          params: {
            a: list(pairs.map(([a]) => a)),
            b: list(pairs.map(([, b]) => b)),
            f: from,
            t: to,
          },
        },
      );
    },
    async info() {
      const text = await request(
        "SELECT sum(rows) AS events, sum(bytes_on_disk) AS bytes FROM system.parts WHERE database = {db:String} AND table = 'events' AND active",
        { params: { db }, format: "JSON" },
      );
      const [row] = JSON.parse(text).data;
      return {
        events: Number(row?.events) || 0,
        bytes: Number(row?.bytes) || 0,
        url: base,
        database: db,
      };
    },
    async ping() {
      await request("SELECT 1", { useDb: false });
      return true;
    },
    async close() {},
  };
}
