import { afterAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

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
  test.skip(`account signals page skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-signals-page-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-signals-page-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia().use(auth).use(server).use(policyRoutes);

  const login = await app.handle(
    new Request("http://localhost/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: process.env.ADMIN_KEY }),
    }),
  );
  const session = await login.json();
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: session.session_token,
      hash: session.hashed_token,
    }),
  )}`;

  const call = async (path) => {
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        headers: { Authorization: admin },
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const res = await app.handle(
    new Request("http://localhost/server/keys", {
      method: "POST",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ level: "balanced", name: "Signals" }),
    }),
  );
  const { siteKey } = await res.json();
  await app.handle(
    new Request(`http://localhost/server/keys/${siteKey}/config`, {
      method: "PUT",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ account: { enabled: true } }),
    }),
  );

  const ONE = "1".repeat(16);
  const TWO = "2".repeat(16);
  const DEV_A = "a".repeat(16);
  const DEV_B = "b".repeat(16);
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const now = Date.now();

  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: "192.0.2.1",
      country: "PT",
      action: "login:attempt",
      outcome: "pass",
      ...fields,
    });

  ev({
    account: ONE,
    fp: DEV_A,
    flags: ["signal:new_device", "signal:datacenter_ip"],
    ts: now - 2 * HOUR,
  });
  ev({
    account: TWO,
    fp: DEV_A,
    flags: [
      "signal:new_device",
      "account:account_many_failures",
      "account:proof",
    ],
    ts: now - HOUR,
  });
  ev({
    account: TWO,
    fp: DEV_B,
    flags: ["signal:new_device"],
    ts: now - HOUR / 2,
  });
  ev({
    account: ONE,
    fp: DEV_B,
    flags: ["signal:new_device", "signal:tor_ip"],
    ts: now - 8 * DAY,
  });
  ev({
    type: "redeem",
    fp: DEV_B,
    flags: ["signal:new_device"],
    ts: now - HOUR,
  });
  await events.flush();

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("signals page", () => {
    test("counts events, users, devices and the previous period", async () => {
      const r = await call(`/keys/${siteKey}/signals`);
      expect(r.status).toBe(200);
      const by = Object.fromEntries(r.json.signals.map((s) => [s.flag, s]));
      expect(by["signal:new_device"]).toMatchObject({
        id: "new_device",
        kind: "signal",
        category: "history",
        name: "New device",
        events: 3,
        previous: 1,
        users: 2,
        devices: 2,
        weights: { takeover: 15, abuse: 0, bot: 0 },
      });
      expect(by["signal:new_device"].series.reduce((a, b) => a + b, 0)).toBe(3);
      expect(by["signal:datacenter_ip"]).toMatchObject({
        events: 1,
        users: 1,
        devices: 1,
        weights: { takeover: 20, abuse: 30, bot: 35 },
      });
      expect(by["signal:tor_ip"]).toMatchObject({ events: 0, previous: 1 });
      expect(by["account:account_many_failures"]).toMatchObject({
        kind: "account",
        category: "behavior",
        events: 1,
      });
      expect(by["account:proof"]).toBeUndefined();
    });

    test("lists signals that never fired with zero counts", async () => {
      const r = await call(`/keys/${siteKey}/signals?range=24h`);
      const flags = r.json.signals.map((s) => s.flag);
      expect(new Set(flags).size).toBe(flags.length);
      expect(flags.length).toBeGreaterThanOrEqual(48);
      const quiet = r.json.signals.find(
        (s) => s.flag === "signal:impossible_travel",
      );
      expect(quiet).toMatchObject({ events: 0, users: 0, last: null });
      expect(quiet.series.every((n) => n === 0)).toBe(true);
      expect(quiet.series.length).toBeLessThanOrEqual(32);
      const mapped = r.json.signals.find(
        (s) => s.flag === "account:site_stuffing",
      );
      expect(mapped.adds).toBe("credential_stuffing");
      expect(r.json.categories.map((c) => c.id)).toEqual([
        "device",
        "network",
        "behavior",
        "email",
        "history",
        "custom",
      ]);
      for (const s of r.json.signals) expect(s.description).toBeTruthy();
    });

    test("returns 404 for an unknown key", async () => {
      const r = await call("/keys/nope/signals");
      expect(r.status).toBe(404);
    });
  });
}
