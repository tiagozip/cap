import { Database } from "bun:sqlite";
import { beforeEach, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sqlite = new Database(":memory:");
sqlite.exec(
  readFileSync(
    join(import.meta.dir, "../../workers/migrations/0001_init.sql"),
    "utf8",
  ),
);
const exec = (sql, args) => {
  const query = sqlite.query(sql);
  if (/^\s*(SELECT|WITH)\b/i.test(sql) || /RETURNING/i.test(sql))
    return { results: query.all(...args), meta: { changes: 0 } };
  return { results: [], meta: { changes: query.run(...args).changes } };
};
const prepare = (sql, args = []) => ({
  bind: (...next) => prepare(sql, next),
  all: async () => exec(sql, args),
  run: async () => exec(sql, args),
  first: async () => exec(sql, args).results[0] ?? null,
  exec: () => exec(sql, args),
});
mock.module("cloudflare:workers", () => ({
  env: {
    DB: {
      prepare,
      batch: async (statements) =>
        sqlite.transaction(() => statements.map((s) => s.exec()))(),
    },
  },
  waitUntil: () => {},
}));
const { db, sweep } = await import("../src/workers/db.js");

const expOf = (k) =>
  sqlite.query("SELECT exp FROM kv WHERE k = ? AND f = ''").get(k)?.exp;

beforeEach(() => sqlite.exec("DELETE FROM kv"));

test("SET XX EX rewrites a live key and renews its ttl", async () => {
  await db.send("SET", ["grant", "old", "EX", "60"]);
  const before = expOf("grant");
  expect(await db.send("SET", ["grant", "new", "XX", "EX", "600"])).toBe("OK");
  expect(await db.get("grant")).toBe("new");
  expect(expOf("grant")).toBeGreaterThan(before);
});

test("SET XX leaves a missing key missing", async () => {
  expect(await db.send("SET", ["grant", "new", "XX", "EX", "60"])).toBeNull();
  expect(await db.get("grant")).toBeNull();
  expect(sqlite.query("SELECT count(*) AS n FROM kv").get().n).toBe(0);
});

test("SET XX doesn't revive an expired key", async () => {
  await db.send("SET", ["grant", "old", "EX", "60"]);
  sqlite.query("UPDATE kv SET exp = ? WHERE k = 'grant'").run(Date.now() - 1);
  expect(await db.send("SET", ["grant", "new", "XX", "EX", "60"])).toBeNull();
  expect(await db.get("grant")).toBeNull();
});

test("SET rejects NX together with XX", async () => {
  await expect(db.send("SET", ["grant", "v", "NX", "XX"])).rejects.toThrow();
});

test("SISMEMBER answers 1 for members and 0 otherwise", async () => {
  await db.sadd("projects:empty", "p_a");
  expect(await db.send("SISMEMBER", ["projects:empty", "p_a"])).toBe(1);
  expect(await db.send("SISMEMBER", ["projects:empty", "p_b"])).toBe(0);
  expect(await db.send("SISMEMBER", ["projects:none", "p_a"])).toBe(0);
});

test("sweep deletes expired rows in bounded batches", async () => {
  const insert = sqlite.query(
    "INSERT INTO kv (k, f, t, v, exp) VALUES (?, ?, 's', 'v', ?)",
  );
  const past = Date.now() - 1000;
  for (let i = 0; i < 25; i++) insert.run(`old${i}`, "", past);
  for (let i = 0; i < 5; i++) insert.run("oldhash", `f${i}`, past);
  insert.run("live", "", Date.now() + 60_000);
  insert.run("forever", "", null);
  const total = () => sqlite.query("SELECT count(*) AS n FROM kv").get().n;

  expect(await sweep(10, 2)).toBe(20);
  expect(total()).toBe(12);
  expect(await sweep(10, 20)).toBe(10);
  expect(total()).toBe(2);
  expect(await db.get("live")).toBe("v");
  expect(await db.get("forever")).toBe("v");
  expect(await sweep()).toBe(0);
});
