import { afterAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`site activity skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  const DATA_DIR = `${tmpdir()}/cap-activity-${process.pid}`;
  process.env.DATA_DIR = DATA_DIR;

  const { db } = await import("../src/db.js");
  await db.del("analytics:site-hours");
  const { getStore, initEvents } = await import("../src/events/index.js");
  await initEvents();
  const { createRedisStore } = await import("../src/events/counters.js");
  const { normalizeEvent } = await import("../src/events/schema.js");
  const { siteStatus } = await import("../src/events/site-status.js");
  const { forgetHistory, siteActivity } = await import(
    "../src/events/site-activity.js"
  );
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const app = new Elysia().use(auth).use(server);

  const call = async (method, path, { body, authorization } = {}) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(authorization && { authorization }),
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: res.status, json: await res.json() };
  };
  const login = (
    await call("POST", "/auth/login", {
      body: { admin_key: process.env.ADMIN_KEY },
    })
  ).json;
  const admin = `Bearer ${btoa(JSON.stringify({ token: login.session_token, hash: login.hashed_token }))}`;
  const made = [];
  const createKey = async (name) => {
    const { siteKey } = (
      await call("POST", "/server/keys", {
        body: { level: "balanced", name },
        authorization: admin,
      })
    ).json;
    made.push(siteKey);
    return siteKey;
  };

  afterAll(async () => {
    for (const sk of made)
      await call("DELETE", `/server/keys/${sk}`, { authorization: admin });
    await db.del("analytics:site-hours");
    await db.del(`session:${login.hashed_token}`);
    await db.srem("sessions", login.hashed_token);
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  const flat = (n, days = 15) => [
    ...new Array(360 - days * 24).fill(0),
    ...new Array(days * 24).fill(n),
  ];
  const quietFor = (list, hours) =>
    list.map((n, i) => (i >= 360 - hours ? 0 : n));
  const status = (solved, over = {}) =>
    siteStatus({
      solves: solved.slice(-24).reduce((a, b) => a + b, 0),
      history: solved,
      ...over,
    });

  describe("siteStatus", () => {
    test("says nothing about a normal key", () => {
      expect(status(flat(10))).toBeNull();
      expect(status(flat(0))).toBeNull();
    });

    test("a busy key that stops is quiet within hours", () => {
      expect(status(quietFor(flat(10), 3))).toEqual({
        kind: "quiet",
        hours: 3,
        usual: 30,
      });
      expect(status(quietFor(flat(10), 1))).toBeNull();
    });

    test("a key stays quiet for days and compares with one day", () => {
      expect(status(quietFor(flat(10), 72))).toEqual({
        kind: "quiet",
        hours: 72,
        usual: 240,
      });
    });

    test("nights and weekends that are always empty aren't quiet", () => {
      const nights = flat(20).map((n, i) => (i % 24 < 12 ? n : 0));
      expect(status(nights)).toBeNull();
      const weekends = flat(20).map((n, i) =>
        Math.floor(i / 24) % 7 === 0 ? 0 : n,
      );
      expect(Math.floor(359 / 24) % 7).toBe(0);
      expect(status(weekends)).toBeNull();
    });

    test("a solve in the current hour ends the quiet", () => {
      expect(
        status(quietFor(flat(10), 20), { solves: 240, lastHour: 360 }),
      ).toBeNull();
    });

    test("a new key has no normal yet", () => {
      expect(status(quietFor(flat(10, 6), 3))).toBeNull();
      expect(status(flat(10, 6), { solves: 5000 })).toBeNull();
    });

    test("half the usual day is down only below every recent day", () => {
      const lastHour = 360;
      expect(status(flat(10), { solves: 100, lastHour })).toEqual({
        kind: "down",
        usual: 240,
      });
      expect(status(flat(10), { solves: 700, lastHour })).toBeNull();
      const slow = flat(10).map((n, i) => (i >= 120 && i < 144 ? 4 : n));
      expect(status(slow, { solves: 100, lastHour })).toBeNull();
    });
  });

  test("every key's activity comes from the same few queries", async () => {
    const [steady, broken, unused] = [
      await createKey("steady"),
      await createKey("broken"),
      await createKey("unused"),
    ];
    const now = Date.now();
    const rows = [];
    const add = (site_key, ts, outcome = "pass") =>
      rows.push(
        normalizeEvent({
          id: crypto.randomUUID(),
          ts,
          site_key,
          type: "redeem",
          outcome,
        }),
      );
    const thisHour = Math.floor(now / HOUR) * HOUR;
    for (let h = 1; h < 15 * 24; h++)
      for (let i = 0; i < 5; i++) {
        add(steady, thisHour - h * HOUR + i);
        if (h > 6) add(broken, thisHour - h * HOUR + i);
      }
    add(steady, now - 1000);
    add(steady, now - 1000, "block");
    await getStore().insert(rows);
    await forgetHistory();

    const { json } = await call("GET", "/server/keys/activity", {
      authorization: admin,
    });
    expect(json[steady].status).toBeNull();
    expect(json[broken].status).toEqual({ kind: "quiet", hours: 6, usual: 30 });
    expect(json[unused]).toEqual({ solves: 0, status: null });

    const listed = (await call("GET", "/server/keys", { authorization: admin }))
      .json;
    expect(listed.find((k) => k.siteKey === steady).solvesLast24h).toBe(
      json[steady].solves,
    );

    const later = await siteActivity([steady, broken], now + 2 * HOUR);
    expect(later[broken].status).toEqual({
      kind: "quiet",
      hours: 8,
      usual: 40,
    });

    const store = getStore();
    const { query } = store;
    let ran = 0;
    store.query = (...args) => {
      ran++;
      return query.apply(store, args);
    };
    await siteActivity(made, now + 2 * HOUR);
    expect(ran).toBe(1);
    ran = 0;
    await call("GET", "/server/keys", { authorization: admin });
    expect(ran).toBe(2);
    store.query = query;
  });

  test("a key limited to some sites only sees their activity", async () => {
    const siteKey = await createKey("scoped");
    const { json } = await call("POST", "/server/settings/apikeys", {
      body: { name: "scoped", siteKeys: [siteKey] },
      authorization: admin,
    });
    const res = await call("GET", "/server/keys/activity", {
      authorization: `Bot ${json.apiKey}`,
    });
    expect(res.status).toBe(200);
    expect(made.length).toBeGreaterThan(1);
    expect(Object.keys(res.json)).toEqual([siteKey]);
    await call(
      "DELETE",
      `/server/settings/apikeys/${json.apiKey.split("_")[0]}`,
      { authorization: admin },
    );
  });

  test("the counters-only store answers the same question", async () => {
    const siteKey = await createKey("counters");
    const store = createRedisStore();
    const hour = Math.floor(Date.now() / HOUR) * HOUR;
    const event = (ts, type, outcome) => ({
      site_key: siteKey,
      ts,
      type,
      outcome,
    });
    await store.insert([
      event(hour, "redeem", "pass"),
      event(hour, "redeem", "pass"),
      event(hour, "challenge", "block"),
      event(hour - 3 * DAY, "redeem", "pass"),
    ]);
    const mine = async (args) =>
      (await store.queries.bySite(args)).filter((r) => r.site_key === siteKey);
    expect(
      await mine({ from: hour - DAY, to: hour + HOUR, bucketMs: HOUR }),
    ).toEqual([{ site_key: siteKey, b: hour, solved: 2 }]);
    expect(await mine({ from: hour - 7 * DAY, to: hour + HOUR })).toEqual([
      { site_key: siteKey, solved: 3 },
    ]);
    await store.deleteSite(siteKey);
  });
}
