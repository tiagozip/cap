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
  test.skip(`account signal detail skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-signal-detail-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-signal-detail-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { saveRules } = await import("../src/policy/rules.js");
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
      body: JSON.stringify({ level: "balanced", name: "Signal detail" }),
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
      asn_org: "Example Hosting",
      country: "DE",
      action: "login:attempt",
      outcome: "pass",
      ...fields,
    });

  ev({
    account: ONE,
    fp: DEV_A,
    flags: ["signal:datacenter_ip", "signal:new_device"],
    risk_ato: 40,
    risk_abuse: 30,
    score: 0.5,
    ts: now - 3 * HOUR,
  });
  ev({
    account: ONE,
    fp: DEV_A,
    flags: ["signal:datacenter_ip", "rule:watch-hosting"],
    outcome: "challenge",
    rule: "",
    risk_ato: 20,
    risk_abuse: 30,
    ts: now - 2 * HOUR,
  });
  ev({
    account: TWO,
    fp: DEV_B,
    ip: "198.51.100.7",
    action: "signup:attempt",
    flags: ["signal:datacenter_ip"],
    outcome: "block",
    rule: "deny-hosting",
    ts: now - HOUR,
  });
  ev({
    account: TWO,
    fp: DEV_B,
    flags: ["signal:datacenter_ip"],
    ts: now - 8 * DAY,
  });
  ev({
    account: TWO,
    fp: DEV_B,
    flags: ["signal:credential_stuffing", "account:site_stuffing"],
    ts: now - HOUR,
  });
  ev({ account: ONE, fp: DEV_A, flags: ["signal:tor_ip"], ts: now - HOUR });
  await events.flush();

  await saveRules(siteKey, [
    {
      id: "deny-hosting",
      name: "Deny hosting signups",
      enabled: true,
      match: "all",
      conditions: [
        { field: "account_signal", op: "has", value: "datacenter_ip" },
      ],
      action: "block",
    },
    {
      id: "watch-hosting",
      name: "Watch hosting",
      enabled: false,
      match: "all",
      conditions: [{ field: "flag", op: "has", value: "signal:datacenter*" }],
      action: "flag",
    },
    {
      id: "unrelated",
      name: "Unrelated",
      enabled: true,
      match: "all",
      conditions: [{ field: "account_signal", op: "has", value: "tor_ip" }],
      action: "challenge",
    },
  ]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("signal detail", () => {
    test("names that aren't signals answer 404", async () => {
      for (const name of ["__proto__", "constructor", "nope"])
        expect((await call(`/keys/${siteKey}/signals/${name}`)).status).toBe(
          404,
        );
    });

    test("counts, scores and the people it fired for", async () => {
      const r = await call(`/keys/${siteKey}/signals/datacenter_ip`);
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j).toMatchObject({
        flag: "signal:datacenter_ip",
        kind: "signal",
        category: "network",
        name: "Datacenter IP",
        weights: { takeover: 20, abuse: 30, bot: 35 },
      });
      expect(j.description).toBeTruthy();
      expect(j.totals).toMatchObject({
        events: 3,
        previous: 1,
        users: 2,
        devices: 2,
        ips: 2,
        allowed: 1,
        challenged: 1,
        denied: 1,
      });
      expect(j.average).toMatchObject({ ato: 30, abuse: 30, bot: 50 });
      expect(j.users.map((u) => [u.account, u.n])).toEqual([
        [ONE, 2],
        [TWO, 1],
      ]);
      expect(j.devices[0]).toMatchObject({ fp: DEV_A, n: 2, users: 1 });
      expect(j.ips[0]).toMatchObject({
        ip: "192.0.2.1",
        n: 2,
        org: "Example Hosting",
        country: "DE",
      });
      expect(j.eventTypes).toEqual([
        { event: "login", name: "Login", n: 2 },
        { event: "signup", name: "Registration", n: 1 },
      ]);
      const total = j.series.reduce(
        (sum, b) => sum + b.allowed + b.challenged + b.denied,
        0,
      );
      expect(total).toBe(3);
      expect(j.together.map((t) => [t.flag, t.events])).toEqual([
        ["signal:new_device", 1],
      ]);
      expect(j.events.events).toHaveLength(3);
    });

    test("lists rules that name it and rules that matched with it", async () => {
      const r = await call(`/keys/${siteKey}/signals/datacenter_ip`);
      const { using, matched } = r.json.policies;
      expect(using.map((p) => [p.id, p.enabled, p.events])).toEqual([
        ["deny-hosting", true, 1],
        ["watch-hosting", false, 1],
      ]);
      expect(matched).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "deny-hosting",
            name: "Deny hosting signups",
            action: "block",
            n: 1,
            denied: 1,
          }),
          expect.objectContaining({ id: "watch-hosting", n: 1 }),
        ]),
      );
      expect(matched).toHaveLength(2);
    });

    test("links account reasons to the signal they turn on", async () => {
      const parent = await call(`/keys/${siteKey}/signals/credential_stuffing`);
      const by = Object.fromEntries(
        parent.json.turnedOnBy.map((c) => [c.id, c.events]),
      );
      expect(by.site_stuffing).toBe(1);
      expect(by.network_many_accounts).toBe(0);
      expect(parent.json.together).toEqual([]);
      const child = await call(`/keys/${siteKey}/signals/site_stuffing`);
      expect(child.json).toMatchObject({
        flag: "account:site_stuffing",
        kind: "account",
        adds: "credential_stuffing",
        turnsOn: { id: "credential_stuffing", events: 1 },
      });
    });

    test("pages events, honors the range and rejects unknown names", async () => {
      const page = await call(
        `/keys/${siteKey}/signals/datacenter_ip?only=events&limit=2`,
      );
      expect(page.json.events.events).toHaveLength(2);
      expect(page.json.events.next).toBeTruthy();
      const quiet = await call(
        `/keys/${siteKey}/signals/impossible_travel?range=24h`,
      );
      expect(quiet.status).toBe(200);
      expect(quiet.json.totals.events).toBe(0);
      expect(quiet.json.users).toEqual([]);
      expect(quiet.json.average.ato).toBeNull();
      expect((await call(`/keys/${siteKey}/signals/nope`)).status).toBe(404);
      expect((await call(`/keys/${siteKey}/signals/..%2Fusers`)).status).toBe(
        404,
      );
      expect((await call("/keys/nope/signals/tor_ip")).status).toBe(404);
    });
  });
}
