import { afterAll, expect, test } from "bun:test";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const prefix = `test_prefix_${process.pid}:`;
const before = process.env.REDIS_PREFIX;
process.env.REDIS_PREFIX = prefix;
const raw = new RedisClient(REDIS_URL);
const { db } = await import(`../src/db.js?prefix=${process.pid}`);
if (before === undefined) delete process.env.REDIS_PREFIX;
else process.env.REDIS_PREFIX = before;

afterAll(async () => {
  const keys = await raw.send("KEYS", [`${prefix}*`]);
  if (keys.length) await raw.send("DEL", keys);
});

test("EVAL prefixes its keys and leaves the script and arguments alone", async () => {
  const set = await db.send("EVAL", [
    "redis.call('SET', KEYS[1], ARGV[1]) return redis.call('GET', KEYS[1])",
    "1",
    "evaltest",
    "value",
  ]);
  expect(set).toBe("value");
  expect(await raw.send("GET", [`${prefix}evaltest`])).toBe("value");
  expect(await raw.send("EXISTS", ["evaltest"])).toBe(0);
});
