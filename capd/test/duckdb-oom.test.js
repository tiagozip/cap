import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";

setDefaultTimeout(30_000);

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`duckdb oom skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  const path = `${tmpdir()}/cap-oom-${process.pid}-${Date.now()}/events.duckdb`;
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `duckdb-oom-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = path.slice(0, -"/events.duckdb".length);

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { createApp, loadSettingsCaches } = await import("../src/app.js");
  const { db } = await import("../src/db.js");
  await loadSettingsCaches();
  const app = createApp({}, { docs: false });

  const send = async (method, path, body, auth) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(auth && { Authorization: auth }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const login = await send("POST", "/auth/login", {
    admin_key: process.env.ADMIN_KEY,
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: login.json.session_token,
      hash: login.json.hashed_token,
    }),
  )}`;
  const { siteKey } = (
    await send(
      "POST",
      "/server/keys",
      { level: "balanced", name: "Oom" },
      admin,
    )
  ).json;

  const store = events.getStore();
  const now = Date.now();
  await store.query(
    `INSERT INTO events (site_key, ts, type, outcome, reason, ip, fp, account, flags)
     SELECT $key, $now - i * 10, 'redeem', 'pass', 'ok', 'ip' || i, 'fp' || (i % 50000), 'acct' || i, ['webdriver', 'f' || (i % 7)]
     FROM range(300000) t(i)`,
    { key: siteKey, now },
  );

  const explore = () =>
    send(
      "POST",
      `/server/keys/${siteKey}/explore`,
      { range: "24h", groupBy: "account", sort: "users" },
      admin,
    );

  afterAll(async () => {
    await store.query("SET memory_limit = '256MB'");
    await events.closeEvents();
    const keys = await db.send("KEYS", [`${process.env.REDIS_PREFIX}*`]);
    if (keys.length) await db.send("DEL", keys);
    rmSync(path, { force: true });
    rmSync(`${path}.wal`, { force: true });
  });

  test("a list where the api wants an object answers 400", async () => {
    const res = await send(
      "POST",
      `/server/keys/${siteKey}/explore`,
      [],
      admin,
    );
    expect(res.status).toBe(400);
    expect(res.json.detail[0].message).toBe("Send a JSON object as the body");
  });

  describe("duckdb out of memory", () => {
    test("the store rejects with a 503 error", async () => {
      await store.query("SET memory_limit = '4MB'");
      const err = await store
        .query(
          "SELECT account, count(DISTINCT fp) AS n FROM events GROUP BY account ORDER BY n DESC",
        )
        .catch((e) => e);
      expect(err.status).toBe(503);
      expect(err.message).toBe(
        "This query needs more memory than Cap has. Pick a shorter range.",
      );
    });

    test("the route answers 503 and capd keeps serving", async () => {
      await store.query("SET memory_limit = '4MB'");
      const failed = await explore();
      expect(failed.status).toBe(503);
      expect(failed.json).toEqual({
        success: false,
        error:
          "This query needs more memory than Cap has. Pick a shorter range.",
      });
      await store.query("SET memory_limit = '256MB'");
      const ok = await explore();
      expect(ok.status).toBe(200);
      expect(ok.json.totals.events).toBe(300000);
    });
  });
}
