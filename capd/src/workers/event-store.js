import { env } from "cloudflare:workers";
import { ExploreError } from "../events/queries.js";
import { COLUMN_NAMES, COLUMNS } from "../events/schema.js";

const SITES =
  "WITH RECURSIVE sites(k) AS (SELECT min(site_key) FROM events UNION ALL SELECT (SELECT min(site_key) FROM events WHERE site_key > k) FROM sites WHERE k IS NOT NULL)";
const EVERY_SITE = `site_key IN (${SITES} SELECT k FROM sites)`;

const dialect = {
  name: "d1",
  param: (name) => `?${Number(name.slice(1)) + 1}`,
  bucket: (size) =>
    `(ts / CAST(${size} AS INTEGER)) * CAST(${size} AS INTEGER)`,
  bin: (col, scale, cap) =>
    `CAST(min(${col}, ${cap}) * ${scale} + 0.001 AS INTEGER)`,
  flagHas: (p) =>
    `EXISTS (SELECT 1 FROM json_each(events.flags) WHERE value = ${p})`,
  flagged: "flags <> '[]'",
  explodeSelect: "fj.value",
  explode: (where) =>
    `(SELECT * FROM events ${where}) AS events, json_each(events.flags) AS fj`,
  startsWith: (col, p) => `instr(${col}, ${p}) = 1`,
  greatest: (xs) => (xs.length > 1 ? `max(${xs.join(", ")})` : xs[0]),
  final: "",
  once: "MATERIALIZED",
  everySite: EVERY_SITE,
};

const insertEvent = `INSERT OR IGNORE INTO events (${COLUMN_NAMES.join(", ")}) VALUES (${COLUMN_NAMES.map(() => "?").join(", ")})`;
const CHUNK = 50;
const MAX_PARAMS = 100;

const run = async (statements) => {
  for (let i = 0; i < statements.length; i += CHUNK)
    await env.DB.batch(statements.slice(i, i + CHUNK));
};

const store = {
  kind: "d1",
  dialect,
  async insert(rows) {
    await run(
      rows.map((row) =>
        env.DB.prepare(insertEvent).bind(
          ...COLUMNS.map(([name, kind]) =>
            kind === "array" ? JSON.stringify(row[name] ?? []) : row[name],
          ),
        ),
      ),
    );
  },
  async insertRollups(rows) {
    await run(
      rows.map((r) =>
        env.DB.prepare(
          "INSERT OR REPLACE INTO rollup (site_key, hour, verified, failed, ratelimited) VALUES (?, ?, ?, ?, ?)",
        ).bind(
          r.site_key,
          Math.trunc(r.hour),
          Math.trunc(r.verified),
          Math.trunc(r.failed),
          Math.trunc(r.ratelimited),
        ),
      ),
    );
  },
  async query(sql, params = {}, { timeoutMs } = {}) {
    const values = Object.keys(params)
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
      .map((k) => params[k]);
    if (values.length > MAX_PARAMS)
      throw new ExploreError(
        `This query needs ${values.length} values and D1 takes at most ${MAX_PARAMS}. Use fewer filter values or a smaller page.`,
      );
    const running = env.DB.prepare(sql)
      .bind(...values)
      .all();
    if (!timeoutMs) return (await running).results;
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            Object.assign(
              new Error(
                `This query ran longer than ${timeoutMs / 1000} seconds. Pick a shorter range, fewer groups or a narrower filter.`,
              ),
              { status: 503 },
            ),
          ),
        timeoutMs,
      );
    });
    try {
      return (await Promise.race([running, late])).results;
    } finally {
      clearTimeout(timer);
    }
  },
  async deleteSite(siteKey) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM events WHERE site_key = ?").bind(siteKey),
      env.DB.prepare("DELETE FROM rollup WHERE site_key = ?").bind(siteKey),
    ]);
  },
  async prune(retentionDays) {
    const res = await env.DB.prepare(
      `DELETE FROM events WHERE ${EVERY_SITE} AND ts < ?`,
    )
      .bind(Date.now() - retentionDays * 86_400_000)
      .run();
    return res.meta.changes ?? 0;
  },
  async setRetention() {},
  async deleteAccounts(siteKey) {
    const res = await env.DB.prepare(
      "DELETE FROM events WHERE site_key = ? AND coalesce(account, '') <> ''",
    )
      .bind(siteKey)
      .run();
    return res.meta.changes ?? 0;
  },
  async deleteAccount(siteKey, account) {
    const res = await env.DB.prepare(
      "DELETE FROM events WHERE site_key = ? AND account = ?",
    )
      .bind(siteKey, account)
      .run();
    return res.meta.changes ?? 0;
  },
  async replaceIps(pairs, from, to) {
    await env.DB.prepare(
      `UPDATE events SET ip = json_extract(?1, '$."' || ip || '"') WHERE ${EVERY_SITE} AND ts >= ?2 AND ts < ?3 AND ip IN (SELECT key FROM json_each(?1))`,
    )
      .bind(JSON.stringify(Object.fromEntries(pairs)), from, to)
      .run();
  },
  async firstIpTs(from, to) {
    const row = await env.DB.prepare(
      `${SITES} SELECT min((SELECT ts FROM events WHERE site_key = k AND ts >= ?1 AND ts < ?2 AND ip <> '' ORDER BY ts LIMIT 1)) AS t FROM sites`,
    )
      .bind(from, to)
      .first();
    return row?.t ?? null;
  },
  async info() {
    const res = await env.DB.prepare("SELECT count(*) AS n FROM events").run();
    return {
      events: res.results[0]?.n ?? 0,
      bytes: res.meta.size_after ?? 0,
      path: "D1",
    };
  },
  async ping() {
    await env.DB.prepare("SELECT 1").first();
    return true;
  },
  async close() {},
};

export const BACKEND = "d1";
export const openStore = async () => store;
export const fallbackStore = async () => store;
export const heldEvents = null;
