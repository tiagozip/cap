import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { DuckDBInstance, LIST, listValue, VARCHAR } from "@duckdb/node-api";
import { COLUMNS } from "./schema.js";

const dialect = {
  name: "duckdb",
  param: (name) => `$${name}`,
  bucket: (size) => `(ts // ${size}) * ${size}`,
  bin: (col, scale, cap) =>
    `CAST(floor(least(${col}, ${cap}) * ${scale} + 0.001) AS BIGINT)`,
  flagHas: (p) => `list_contains(flags, ${p})`,
  flagged: "len(flags) > 0",
  explodeSelect: "events.fv",
  explode: (where, keep) =>
    `(SELECT *, unnest(${keep ? `list_filter(flags, lambda x: ${keep("x")})` : "flags"}) AS fv FROM events ${where}) AS events`,
  startsWith: (col, p) => `starts_with(${col}, ${p})`,
  greatest: (xs) => `greatest(${xs.join(", ")})`,
  final: "",
};

const TYPES = {
  string: "VARCHAR NOT NULL DEFAULT ''",
  int: "BIGINT NOT NULL DEFAULT 0",
  nint: "BIGINT",
  nfloat: "DOUBLE",
  array: "VARCHAR[] NOT NULL DEFAULT []",
};
const FLAGS = LIST(VARCHAR);

const toJs = (v) =>
  typeof v === "bigint" ? Number(v) : Array.isArray(v) ? v.map(toJs) : v;

const fileSize = (path) =>
  [path, `${path}.wal`]
    .filter(existsSync)
    .reduce((sum, f) => sum + statSync(f).size, 0);

export async function createDuckdbStore({
  path,
  memoryLimit = "256MB",
  threads = 2,
}) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const instance = await DuckDBInstance.create(path, {
    memory_limit: memoryLimit,
    threads: String(threads),
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
    enable_external_access: "false",
  });
  const writer = await instance.connect();
  let writes = Promise.resolve();
  const serial = (fn) => {
    const run = writes.then(fn);
    writes = run.catch(() => {});
    return run;
  };
  const read = async (fn) => {
    const conn = await instance.connect();
    try {
      return await fn(conn);
    } catch (err) {
      if (!/out of memory/i.test(err?.message)) throw err;
      throw Object.assign(
        new Error(
          "This query needs more memory than Cap has. Pick a shorter range.",
          { cause: err },
        ),
        { status: 503 },
      );
    } finally {
      conn.closeSync();
    }
  };

  await writer.run(
    `CREATE TABLE IF NOT EXISTS events (${COLUMNS.map(([n, k]) => `${n} ${TYPES[k]}`).join(", ")})`,
  );
  const existing = await writer.runAndReadAll(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'events'",
  );
  const have = new Set(existing.getRowsJS().map(([n]) => n));
  const missing = COLUMNS.filter(([n]) => !have.has(n));
  for (const [n, k] of missing)
    await writer.run(
      `ALTER TABLE events ADD COLUMN IF NOT EXISTS ${n} ${TYPES[k].replace(" NOT NULL", "")}`,
    );
  if (missing.length) await writer.run("CHECKPOINT");
  await writer.run(`CREATE TABLE IF NOT EXISTS rollup (
    site_key VARCHAR NOT NULL,
    hour BIGINT NOT NULL,
    verified BIGINT NOT NULL DEFAULT 0,
    failed BIGINT NOT NULL DEFAULT 0,
    ratelimited BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (site_key, hour)
  )`);

  const append = async (rows) => {
    const appender = await writer.createAppender("events");
    for (const row of rows) {
      for (const [name, kind] of COLUMNS) {
        const v = row[name];
        if (kind === "string") appender.appendVarchar(v);
        else if (kind === "int") appender.appendBigInt(BigInt(v));
        else if (v == null && kind !== "array") appender.appendNull();
        else if (kind === "nint") appender.appendBigInt(BigInt(v));
        else if (kind === "nfloat") appender.appendDouble(v);
        else appender.appendList(listValue(v), FLAGS);
      }
      appender.endRow();
    }
    appender.closeSync();
  };

  const upsertRollups = async (rows) => {
    const keys = new Map();
    const unique = new Map();
    for (const r of rows) {
      if (!keys.has(r.site_key)) keys.set(r.site_key, `k${keys.size}`);
      unique.set(`${r.site_key}|${r.hour}`, r);
    }
    const values = [...unique.values()].map((r) => {
      const nums = [r.hour, r.verified, r.failed, r.ratelimited].map((n) =>
        BigInt(Math.trunc(n)),
      );
      return `($${keys.get(r.site_key)}, ${nums.join(", ")})`;
    });
    await writer.run(
      `INSERT OR REPLACE INTO rollup VALUES ${values.join(", ")}`,
      Object.fromEntries([...keys].map(([k, name]) => [name, k])),
    );
  };

  return {
    kind: "duckdb",
    dialect,
    async insert(rows) {
      if (rows.length) await serial(() => append(rows));
    },
    async insertRollups(rows) {
      if (rows.length) await serial(() => upsertRollups(rows));
    },
    async query(sql, params = {}, { timeoutMs } = {}) {
      const bound = {};
      for (const [k, v] of Object.entries(params)) {
        bound[k] = Number.isInteger(v) ? BigInt(v) : v;
      }
      let running = null;
      let late = false;
      let again = null;
      const timer =
        timeoutMs &&
        setTimeout(() => {
          late = true;
          running?.interrupt();
          again = setInterval(() => running?.interrupt(), 100);
        }, timeoutMs);
      const result = await read((conn) => {
        if (late) throw new Error("timed out before connecting");
        running = conn;
        return conn.runAndReadAll(sql, bound);
      })
        .catch((err) => {
          if (!late) throw err;
          throw Object.assign(
            new Error(
              `This query ran longer than ${timeoutMs / 1000} seconds. Pick a shorter range, fewer groups or a narrower filter.`,
              { cause: err },
            ),
            { status: 503 },
          );
        })
        .finally(() => {
          clearTimeout(timer);
          clearInterval(again);
        });
      return result.getRowObjectsJS().map((row) => {
        const out = {};
        for (const k in row) out[k] = toJs(row[k]);
        return out;
      });
    },
    deleteSite(siteKey) {
      return serial(async () => {
        await writer.run("DELETE FROM events WHERE site_key = $s", {
          s: siteKey,
        });
        await writer.run("DELETE FROM rollup WHERE site_key = $s", {
          s: siteKey,
        });
      });
    },
    prune(retentionDays) {
      return serial(async () => {
        const cutoff = BigInt(Date.now() - retentionDays * 86_400_000);
        const result = await writer.run("DELETE FROM events WHERE ts < $t", {
          t: cutoff,
        });
        const changes = Number(result.rowsChanged);
        if (changes > 50_000) await writer.run("CHECKPOINT");
        return changes;
      });
    },
    async setRetention() {},
    replaceIps(pairs, from, to) {
      return serial(async () => {
        const params = { f: BigInt(from), t: BigInt(to) };
        const values = pairs.map(([a, b], i) => {
          params[`a${i}`] = a;
          params[`b${i}`] = b;
          return `($a${i}, $b${i})`;
        });
        const result = await writer.run(
          `UPDATE events SET ip = m.b FROM (VALUES ${values.join(", ")}) AS m(a, b) WHERE events.ip = m.a AND ts >= $f AND ts < $t`,
          params,
        );
        return Number(result.rowsChanged);
      });
    },
    deleteAccounts(siteKey) {
      return serial(async () => {
        const result = await writer.run(
          "DELETE FROM events WHERE site_key = $s AND coalesce(account, '') <> ''",
          { s: siteKey },
        );
        return Number(result.rowsChanged);
      });
    },
    deleteAccount(siteKey, account) {
      return serial(async () => {
        const result = await writer.run(
          "DELETE FROM events WHERE site_key = $s AND account = $a",
          { s: siteKey, a: account },
        );
        return Number(result.rowsChanged);
      });
    },
    async info() {
      const result = await read((conn) =>
        conn.runAndReadAll("SELECT count(*) AS n FROM events"),
      );
      const [{ n }] = result.getRowObjectsJS();
      return {
        events: Number(n),
        bytes: path === ":memory:" ? 0 : fileSize(path),
        path,
      };
    },
    async ping() {
      await read((conn) => conn.run("SELECT 1"));
      return true;
    },
    async close() {
      await serial(() => writer.run("CHECKPOINT")).catch(() => {});
      writer.closeSync();
      instance.closeSync();
    },
  };
}
