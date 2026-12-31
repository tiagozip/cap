import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import {
  DuckDBInstance,
  DuckDBTimestampValue,
  LIST,
  listValue,
  VARCHAR,
} from "@duckdb/node-api";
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
  explode: (where, keep) => {
    const each = `SELECT *, unnest(flags) AS fv FROM events ${where ? `${where} AND` : "WHERE"} len(flags) > 0`;
    return keep
      ? `(SELECT * FROM (${each}) AS each WHERE ${keep("fv")}) AS events`
      : `(${each}) AS events`;
  },
  startsWith: (col, p) => `starts_with(${col}, ${p})`,
  greatest: (xs) => `greatest(${xs.join(", ")})`,
  final: "",
  once: "MATERIALIZED",
};

const TYPES = {
  string: "VARCHAR NOT NULL DEFAULT ''",
  int: "BIGINT NOT NULL DEFAULT 0",
  nint: "BIGINT",
  nfloat: "DOUBLE",
  array: "VARCHAR[] NOT NULL DEFAULT []",
};
const FLAGS = LIST(VARCHAR);
const READS_AT_ONCE = 4;
const TOP_ROWS = 1000;

const createSlots = (total) => {
  let free = total;
  const waiting = [];
  const pump = () => {
    while (waiting.length && waiting[0].size <= free) {
      const { size, start } = waiting.shift();
      free -= size;
      start();
    }
  };
  return async (size, fn) => {
    await new Promise((start) => {
      waiting.push({ size, start });
      pump();
    });
    try {
      return await fn();
    } finally {
      free += size;
      pump();
    }
  };
};

const toJs = (v) =>
  typeof v === "bigint" ? Number(v) : Array.isArray(v) ? v.map(toJs) : v;

const fileSize = (path) =>
  [path, `${path}.wal`]
    .filter(existsSync)
    .reduce((sum, f) => sum + statSync(f).size, 0);

const appendColumns = (appender, row) => {
  for (const [name, kind] of COLUMNS) {
    const v = row[name];
    if (v == null && kind !== "array") appender.appendNull();
    else if (kind === "string") appender.appendVarchar(v);
    else if (kind === "int" || kind === "nint")
      appender.appendBigInt(BigInt(v));
    else if (kind === "nfloat") appender.appendDouble(v);
    else if (!v.length) appender.appendDefault();
    else appender.appendList(listValue(v), FLAGS);
  }
};

const tableColumns = COLUMNS.map(([n, k]) => `${n} ${TYPES[k]}`).join(", ");

export async function createEventFile(path) {
  const instance = await DuckDBInstance.create(path, {
    memory_limit: "128MB",
    threads: "1",
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
    enable_external_access: "false",
    storage_compatibility_version: "v1.4.0",
  });
  const conn = await instance.connect();
  await conn.run(
    `CREATE TABLE events (time TIMESTAMP, ${tableColumns.replaceAll(" NOT NULL", "")})`,
  );
  const appender = await conn.createAppender("events");
  return {
    write: (rows) => {
      for (const row of rows) {
        appender.appendTimestamp(
          new DuckDBTimestampValue(BigInt(row.ts) * 1000n),
        );
        appendColumns(appender, row);
        appender.endRow();
      }
      appender.flushSync();
    },
    close: async () => {
      appender.closeSync();
      await conn.run("CHECKPOINT");
      conn.closeSync();
      instance.closeSync();
    },
  };
}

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
    storage_compatibility_version: "v1.4.0",
    late_materialization_max_rows: String(TOP_ROWS),
  });
  const writer = await instance.connect();
  const slots = createSlots(READS_AT_ONCE);
  const outOfMemory = (err) =>
    /out of memory|(failed to|could not) (pin|allocate)/i.test(err?.message);
  const aloneIfFull = (fn) => (err) => {
    if (!outOfMemory(err)) throw err;
    return slots(READS_AT_ONCE, fn);
  };
  let writes = Promise.resolve();
  const serial = (fn) => {
    const run = writes.then(() => fn().catch(aloneIfFull(fn)));
    writes = run.catch(() => {});
    return run;
  };
  const idle = [];
  const connected = async (fn) => {
    const conn = idle.pop() ?? (await instance.connect());
    try {
      const out = await fn(conn);
      idle.push(conn);
      return out;
    } catch (err) {
      conn.closeSync();
      throw err;
    }
  };
  const read = async (fn) => {
    try {
      return await slots(1, () => connected(fn)).catch(
        aloneIfFull(() => connected(fn)),
      );
    } catch (err) {
      if (!outOfMemory(err)) throw err;
      throw Object.assign(
        new Error(
          "This query needs more memory than Cap has. Pick a shorter range.",
          { cause: err },
        ),
        { status: 503 },
      );
    }
  };

  await writer.run(`CREATE TABLE IF NOT EXISTS events (${tableColumns})`);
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

  const changed = async (sql, params) =>
    Number((await writer.run(sql, params)).rowsChanged);

  let appender = null;
  const append = async (rows) => {
    const open = appender ?? (await writer.createAppender("events"));
    appender = null;
    for (const row of rows) {
      appendColumns(open, row);
      open.endRow();
    }
    open.flushSync();
    appender = open;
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
        const params = { s: siteKey };
        await writer.run("DELETE FROM events WHERE site_key = $s", params);
        await writer.run("DELETE FROM rollup WHERE site_key = $s", params);
      });
    },
    prune(retentionDays) {
      return serial(async () => {
        const changes = await changed("DELETE FROM events WHERE ts < $t", {
          t: BigInt(Date.now() - retentionDays * 86_400_000),
        });
        if (changes > 50_000) await writer.run("CHECKPOINT");
        return changes;
      });
    },
    async setRetention() {},
    replaceIps(pairs, from, to) {
      return serial(() => {
        const params = { f: BigInt(from), t: BigInt(to) };
        const values = pairs.map(([a, b], i) => {
          params[`a${i}`] = a;
          params[`b${i}`] = b;
          return `($a${i}, $b${i})`;
        });
        return changed(
          `UPDATE events SET ip = m.b FROM (VALUES ${values.join(", ")}) AS m(a, b) WHERE events.ip = m.a AND ts >= $f AND ts < $t`,
          params,
        );
      });
    },
    deleteBetween(from, to) {
      return serial(() =>
        changed("DELETE FROM events WHERE ts >= $f AND ts <= $t", {
          f: BigInt(from),
          t: BigInt(to),
        }),
      );
    },
    deleteAccounts(siteKey) {
      return serial(() =>
        changed(
          "DELETE FROM events WHERE site_key = $s AND coalesce(account, '') <> ''",
          { s: siteKey },
        ),
      );
    },
    deleteAccount(siteKey, account) {
      return serial(() =>
        changed("DELETE FROM events WHERE site_key = $s AND account = $a", {
          s: siteKey,
          a: account,
        }),
      );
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
      await connected((conn) => conn.run("SELECT 1"));
      return true;
    },
    async close() {
      await serial(async () => {
        appender?.closeSync();
        appender = null;
        await writer.run("CHECKPOINT");
      }).catch(() => {});
      for (const conn of idle.splice(0)) conn.closeSync();
      writer.closeSync();
      instance.closeSync();
    },
  };
}
