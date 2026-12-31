import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { clickhouseConfig } from "../config.js";
import { getServerSettings } from "../server-settings.js";
import { createClickhouseStore } from "./clickhouse.js";
import { createOffStore, createRedisStore } from "./counters.js";

const NEWEST_READABLE_STORAGE = 67;

export const storageVersion = async (path) => {
  try {
    const head = Buffer.from(await Bun.file(path).slice(0, 20).arrayBuffer());
    if (head.length < 20 || head.toString("latin1", 8, 12) !== "DUCK")
      return null;
    return Number(head.readBigUInt64LE(12));
  } catch {
    return null;
  }
};

const moveWithWal = (from, to) => {
  renameSync(from, to);
  if (existsSync(`${from}.wal`)) renameSync(`${from}.wal`, `${to}.wal`);
};

const rewriteWithDuckdb2 = async (path, backup) => {
  const target = `${path}.converting`;
  rmSync(target, { force: true });
  rmSync(`${target}.wal`, { force: true });
  const proc = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, "duckdb2-convert.js"),
      path,
      target,
    ],
    { stdout: "inherit", stderr: "inherit", env: process.env },
  );
  const code = await proc.exited;
  moveWithWal(path, backup);
  if (code !== 0) {
    rmSync(target, { force: true });
    rmSync(`${target}.wal`, { force: true });
    return false;
  }
  moveWithWal(target, path);
  return true;
};

export async function convertFromDuckdb2(path) {
  const version = await storageVersion(path);
  if (version === null || version <= NEWEST_READABLE_STORAGE) return false;
  const backup = `${path}.duckdb2`;
  console.log(
    "[cap] Converting the event store to the DuckDB 1.4 format. This runs once.",
  );
  if (!(await rewriteWithDuckdb2(path, backup))) {
    console.error(
      `[cap] Couldn't convert the event store, so Cap is starting a new one. The old file is at ${backup}.`,
    );
    return false;
  }
  console.log(
    `[cap] Converted the event store. The old file is at ${backup}, and you can delete it once analytics look right.`,
  );
  return true;
}

export const isWalReplayError = (e) =>
  /Failure while replaying WAL/i.test(String(e?.message ?? e));

export async function recoverWal(path) {
  if (!existsSync(`${path}.wal`)) return false;
  const backup = `${path}.walfail`;
  console.log(
    "[cap] DuckDB couldn't replay the event store's write-ahead log, so Cap is replaying it with DuckDB 2 and rewriting the store.",
  );
  if (!(await rewriteWithDuckdb2(path, backup))) {
    moveWithWal(backup, path);
    console.error("[cap] Couldn't recover the write-ahead log.");
    return false;
  }
  console.log(
    `[cap] Recovered the event store. The old file is at ${backup}, and you can delete it once analytics look right.`,
  );
  return true;
}

const duckdbOptions = () => {
  const { duckdbMemoryLimit, duckdbThreads } = getServerSettings();
  return {
    path: join(
      process.env.DATA_DIR || join(import.meta.dir, "..", "..", "data"),
      "events.duckdb",
    ),
    memoryLimit: duckdbMemoryLimit,
    threads: duckdbThreads,
  };
};

const openDuckdb = async () => {
  const options = duckdbOptions();
  if (options.path !== ":memory:") await convertFromDuckdb2(options.path);
  const { createDuckdbStore } = await import("./duckdb.js");
  try {
    return await createDuckdbStore(options);
  } catch (e) {
    if (
      options.path === ":memory:" ||
      !isWalReplayError(e) ||
      !(await recoverWal(options.path))
    )
      throw e;
    return createDuckdbStore(options);
  }
};

const MODES = {
  duckdb: "duckdb",
  clickhouse: "clickhouse",
  redis: "redis",
  valkey: "redis",
  off: "off",
};

export function analyticsMode(env = process.env) {
  const raw = String(env.ANALYTICS ?? "")
    .trim()
    .toLowerCase();
  const mode = raw ? MODES[raw] : null;
  if (raw && !mode)
    return {
      mode: "duckdb",
      error: `ANALYTICS must be duckdb, clickhouse, redis or off, not "${env.ANALYTICS}"`,
    };
  if (mode && mode !== "clickhouse") return { mode };
  try {
    const clickhouse = clickhouseConfig(env);
    if (clickhouse) return { mode: "clickhouse", clickhouse };
  } catch (e) {
    return { mode: "clickhouse", error: e.message };
  }
  if (mode === "clickhouse")
    return {
      mode,
      error: "ANALYTICS is clickhouse, so set CLICKHOUSE_URL too",
    };
  return { mode: "duckdb" };
}

const analytics = analyticsMode();
const configError = analytics.error;
export const BACKEND = analytics.mode;

export async function openStore(s) {
  if (configError) throw new Error(configError);
  if (BACKEND === "off") return createOffStore();
  if (BACKEND === "redis") return createRedisStore();
  if (BACKEND === "clickhouse") {
    const ch = createClickhouseStore({
      ...analytics.clickhouse,
      retentionDays: s.retentionDays,
    });
    await ch.init();
    return ch;
  }
  return openDuckdb();
}

export const fallbackStore = () => openDuckdb();

const heldPath = () => `${duckdbOptions().path}.held`;

export const heldEvents = {
  recovers: BACKEND === "clickhouse" && !configError,
  read() {
    try {
      const { since, owed } = JSON.parse(readFileSync(heldPath(), "utf8"));
      return since > 0 && Array.isArray(owed) ? { since, owed } : null;
    } catch {
      return null;
    }
  },
  save({ since, owed }) {
    const path = heldPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.new`, JSON.stringify({ since, owed }));
    renameSync(`${path}.new`, path);
  },
  clear() {
    rmSync(heldPath(), { force: true });
  },
};
