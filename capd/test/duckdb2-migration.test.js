import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import { createDuckdbStore } from "../src/events/duckdb.js";
import {
  convertFromDuckdb2,
  isWalReplayError,
  recoverWal,
  storageVersion,
} from "../src/events/open-store.js";
import { COLUMNS, normalizeEvent } from "../src/events/schema.js";

const writeDuckdb2Store = async (path, count, mode = "") => {
  const proc = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, "fixtures", "duckdb2-store.js"),
      path,
      String(count),
      mode,
    ],
    { stdout: "pipe", stderr: "inherit" },
  );
  expect(await proc.exited).toBe(0);
  expect((await new Response(proc.stdout).text()).trim()).toBe("v2.0.1");
};

const check = async (path, count) => {
  const store = await createDuckdbStore({ path });
  const [{ n, flagged, sites }] = await store.query(
    "SELECT count(*) AS n, count(*) FILTER (WHERE list_contains(flags, 'agent:codex')) AS flagged, count(DISTINCT site_key) AS sites FROM events",
  );
  expect({ n, flagged, sites }).toEqual({
    n: count,
    flagged: Math.floor(count / 2),
    sites: 3,
  });
  await store.insertRollups([
    { site_key: "site0", hour: 1, verified: 9, failed: 2, ratelimited: 1 },
  ]);
  const rollups = await store.query("SELECT * FROM rollup");
  expect(rollups).toEqual([
    { site_key: "site0", hour: 1, verified: 9, failed: 2, ratelimited: 1 },
  ]);
  await store.close();
};

describe("DuckDB 2.0 event store migration", () => {
  test("converts a capd 4.0 store and keeps a backup", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-migrate-"));
    const path = join(dir, "events.duckdb");
    await writeDuckdb2Store(path, 500);
    expect(await storageVersion(path)).toBeGreaterThan(67);

    expect(await convertFromDuckdb2(path)).toBe(true);
    expect(await storageVersion(path)).toBeLessThanOrEqual(67);
    expect(existsSync(`${path}.duckdb2`)).toBe(true);
    expect(existsSync(`${path}.converting`)).toBe(false);
    await check(path, 500);
    expect(await convertFromDuckdb2(path)).toBe(false);
  });

  test("keeps events that were still in the write-ahead log", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-migrate-"));
    const path = join(dir, "events.duckdb");
    await writeDuckdb2Store(path, 300, "keep-wal");
    expect(existsSync(`${path}.wal`)).toBe(true);

    expect(await convertFromDuckdb2(path)).toBe(true);
    expect(existsSync(`${path}.duckdb2.wal`)).toBe(true);
    await check(path, 300);
  });

  test("leaves 1.4 stores and missing files alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-migrate-"));
    const path = join(dir, "events.duckdb");
    expect(await convertFromDuckdb2(path)).toBe(false);
    const store = await createDuckdbStore({ path });
    await store.close();
    expect(await convertFromDuckdb2(path)).toBe(false);
    expect(existsSync(`${path}.duckdb2`)).toBe(false);
  });

  test("a file that won't convert is moved aside and a new store starts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-migrate-"));
    const path = join(dir, "events.duckdb");
    const head = Buffer.alloc(4096);
    head.write("DUCK", 8, "latin1");
    head.writeBigUInt64LE(999n, 12);
    writeFileSync(path, head);

    expect(await convertFromDuckdb2(path)).toBe(false);
    expect(existsSync(`${path}.duckdb2`)).toBe(true);
    expect(existsSync(path)).toBe(false);
    const store = await createDuckdbStore({ path });
    expect(await store.query("SELECT count(*) AS n FROM events")).toEqual([
      { n: 0 },
    ]);
    await store.close();
  });

  test("a write-ahead log DuckDB 1.4 can't replay is recovered with DuckDB 2", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-wal-"));
    const path = join(dir, "events.duckdb");
    const proc = Bun.spawn(
      [
        process.execPath,
        join(import.meta.dir, "fixtures", "wal-kill.js"),
        path,
      ],
      { stdout: "ignore", stderr: "ignore" },
    );
    await proc.exited;
    expect(existsSync(`${path}.wal`)).toBe(true);
    const error = await createDuckdbStore({ path }).catch((e) => e);
    expect(isWalReplayError(error)).toBe(true);

    expect(await recoverWal(path)).toBe(true);
    expect(existsSync(`${path}.walfail`)).toBe(true);
    const store = await createDuckdbStore({ path });
    expect(
      await store.query(
        "SELECT count(*) AS n, count(*) FILTER (WHERE account = '') AS blank FROM events",
      ),
    ).toEqual([{ n: 2, blank: 2 }]);
    await store.close();
    expect(await recoverWal(path)).toBe(false);
  });

  test("a 4.1.5 store keeps its format and takes new events", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-format-"));
    const path = join(dir, "events.duckdb");
    const old = await DuckDBInstance.create(path);
    const conn = await old.connect();
    const types = {
      string: "VARCHAR NOT NULL DEFAULT ''",
      int: "BIGINT NOT NULL DEFAULT 0",
      nint: "BIGINT",
      nfloat: "DOUBLE",
      array: "VARCHAR[] NOT NULL DEFAULT []",
    };
    await conn.run(
      `CREATE TABLE events (${COLUMNS.map(([n, k]) => `${n} ${types[k]}`).join(", ")})`,
    );
    await conn.run(
      "INSERT INTO events (id, ts, flags) VALUES ('old', 1, ['a'])",
    );
    await conn.run("CHECKPOINT");
    conn.closeSync();
    old.closeSync();
    const before = await storageVersion(path);

    const store = await createDuckdbStore({ path });
    await store.insert([normalizeEvent({ id: "new", ts: 2, flags: ["b"] })]);
    await store.close();
    expect(await storageVersion(path)).toBe(before);
    const again = await createDuckdbStore({ path });
    expect(
      await again.query("SELECT id, flags FROM events ORDER BY ts"),
    ).toEqual([
      { id: "old", flags: ["a"] },
      { id: "new", flags: ["b"] },
    ]);
    await again.close();
  });

  test("a batch that can't be written doesn't stop the next one", async () => {
    const store = await createDuckdbStore({ path: ":memory:" });
    const row = (id) => normalizeEvent({ id, ts: 1 });
    await store.insert([row("a")]);
    await expect(
      store.insert([{ ...row("bad"), ts: "not a number" }]),
    ).rejects.toThrow();
    await store.insert([row("b")]);
    await store.deleteSite("nothing");
    await store.insert([row("c")]);
    expect(await store.query("SELECT id FROM events ORDER BY id")).toEqual([
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ]);
    await store.close();
  });
});
