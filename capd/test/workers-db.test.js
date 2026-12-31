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
const { changeEmail, db, swapValues, sweep } = await import(
  "../src/workers/db.js"
);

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

test("swapValues writes every key or none", async () => {
  await db.set("a", "1");
  expect(
    await swapValues([
      ["a", "1", "2"],
      ["b", null, "x"],
    ]),
  ).toBe(true);
  expect(await db.mget("a", "b")).toEqual(["2", "x"]);
  for (const changes of [
    [
      ["a", "2", "3"],
      ["b", null, "y"],
    ],
    [
      ["a", "1", "3"],
      ["b", "x", "y"],
    ],
    [["a", null, "3"]],
    [["c", "1", "3"]],
  ])
    expect(await swapValues(changes)).toBe(false);
  expect(await db.mget("a", "b", "c")).toEqual(["2", "x", null]);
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

test("HSET writes several fields", async () => {
  await db.hset("used", "a", "1", "b", "2");
  expect(await db.send("HGETALL", ["used"])).toEqual({ a: "1", b: "2" });
});

test("D1 has every database call the server makes", async () => {
  const root = join(import.meta.dir, "../src");
  const missing = new Set();
  for await (const file of new Bun.Glob("**/*.js").scan(root)) {
    if (file.startsWith("workers/") || file === "db.js") continue;
    const source = await Bun.file(join(root, file)).text();
    for (const [, name] of source.matchAll(/\bdb\.(\w+)\(/g))
      if (typeof db[name] !== "function") missing.add(`${name} in ${file}`);
  }
  expect([...missing]).toEqual([]);
});

const written = async (fn) => {
  const total = () => sqlite.query("SELECT total_changes() AS n").get().n;
  const before = total();
  await fn();
  return total() - before;
};

test("renewing a long ttl only writes once the expiry has moved", async () => {
  const day = 86_400;
  await db.send("HSET", ["acct", "a", "1", "b", "2"]);
  expect(await written(() => db.send("EXPIRE", ["acct", 180 * day]))).toBe(2);
  expect(await written(() => db.send("EXPIRE", ["acct", 180 * day]))).toBe(0);
  sqlite.query("UPDATE kv SET exp = exp - ?").run(3 * day * 1000);
  expect(await written(() => db.send("EXPIRE", ["acct", 180 * day]))).toBe(2);
  expect(await written(() => db.send("EXPIRE", ["acct", 60]))).toBe(2);
});

test("writing the same value again writes nothing, unless it had expired", async () => {
  const add = () => db.send("HSET", ["seen", "x", "1"]);
  await add();
  expect(await written(add)).toBe(0);
  expect(await written(() => db.send("HSET", ["seen", "x", "2"]))).toBe(1);
  sqlite.exec("UPDATE kv SET exp = 1");
  expect(await db.send("HGETALL", ["seen"])).toEqual({});
  await db.send("HSET", ["seen", "x", "2"]);
  expect(await db.send("HGETALL", ["seen"])).toEqual({ x: "2" });

  const set = () => db.send("SET", ["name", "v", "EX", "86400"]);
  await set();
  expect(await written(set)).toBe(0);
  await db.set("name", "v");
  expect(expOf("name")).toBeNull();
});

test("D1 has every Valkey command the server sends", async () => {
  const root = join(import.meta.dir, "../src");
  const onlyValkey = new Set(["ROLE", "SENTINEL"]);
  const names = new Set();
  for await (const file of new Bun.Glob("**/*.js").scan(root)) {
    if (file.startsWith("workers/") || file === "db.js") continue;
    const source = await Bun.file(join(root, file)).text();
    for (const [, name] of source.matchAll(/\bdb\s*\.send\(\s*"([A-Z]+)"/g))
      if (!onlyValkey.has(name)) names.add(name);
  }
  const missing = [];
  for (const name of names)
    await db.send(name, ["none", "1", "1"]).catch((e) => {
      if (e.message.startsWith(`${name} isn't supported`)) missing.push(name);
    });
  expect(names.size).toBeGreaterThan(20);
  expect(missing).toEqual([]);
});

test("counts step-up tries on D1 with the script the server sends", async () => {
  const source = await Bun.file(
    join(import.meta.dir, "../src/account/stepup.js"),
  ).text();
  const script = JSON.parse(source.match(/BUMP_TRIES =\s*("[^\n]+");/)[1]);
  const bump = (key) => db.send("EVAL", [script, "1", key]);
  await db.hset("code", "h", "x");
  await db.send("EXPIRE", ["code", "600"]);
  expect(await bump("code")).toBe(1);
  expect(await bump("code")).toBe(2);
  expect(await db.send("HGETALL", ["code"])).toEqual({ h: "x", t: "2" });
  expect(await db.send("TTL", ["code"])).toBe(600);
  expect(await bump("gone")).toBe(-1);
  sqlite.exec("UPDATE kv SET exp = 1");
  expect(await bump("code")).toBe(-1);
  expect(await db.send("TTL", ["code"])).toBe(-2);
  await expect(db.send("EVAL", ["return 1", "1", "code"])).rejects.toThrow();
});

test("lists keep their order from both ends", async () => {
  await db.send("RPUSH", ["jobs", "a", "b"]);
  await db.send("LPUSH", ["jobs", "first"]);
  expect(await db.send("LRANGE", ["jobs", "0", "-1"])).toEqual([
    "first",
    "a",
    "b",
  ]);
  expect(await db.send("LPOP", ["jobs"])).toBe("first");
  await db.send("LTRIM", ["jobs", "0", "0"]);
  expect(await db.send("LPOP", ["jobs"])).toBe("a");
  expect(await db.send("LPOP", ["jobs"])).toBeNull();
});

test("ZPOPMIN drops the lowest scores", async () => {
  await db.send("ZADD", ["z", "3", "c", "1", "a", "2", "b"]);
  expect(await db.send("ZMSCORE", ["z", "c", "none"])).toEqual(["3", null]);
  expect(await db.send("ZPOPMIN", ["z", "2"])).toEqual(["a", "1", "b", "2"]);
  expect(await db.send("ZCARD", ["z"])).toBe(1);
});

test("MGET takes more keys than one D1 statement can bind", async () => {
  await db.set("k149", "v");
  const values = await db.mget(
    ...Array.from({ length: 150 }, (_, i) => `k${i}`),
  );
  expect(values.length).toBe(150);
  expect(values.filter(Boolean)).toEqual(["v"]);
});

test("set keeps its expiry", async () => {
  await db.set("cached", "v", "EX", 60);
  expect(await db.send("TTL", ["cached"])).toBe(60);
});

test("email edits move the address index once and invalidate old links", async () => {
  await db.hmset("person:one", ["email", "a"]);
  await db.set("old", "one");
  await db.set("taken", "two");
  expect(await changeEmail("one", "a", "b", "old", "taken")).toBe(false);
  expect(await changeEmail("one", "a", "c", "old", "fresh")).toBe(true);
  expect(await changeEmail("one", "a", "d", "old", "late")).toBe(false);
  expect(await db.get("old")).toBeNull();
  expect(await db.get("fresh")).toBe("one");
  expect(await db.get("late")).toBeNull();
  expect(await db.hget("person:one", "email")).toBe("c");
  expect(await db.hget("person:one", "gen")).toBe("1");
  expect(await changeEmail("one", "c", "a", "fresh", "old")).toBe(true);
  expect(await db.hget("person:one", "gen")).toBe("2");
});
