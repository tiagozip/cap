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
  test.skip(`ip profile skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `ip-profile-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-ip-profile-${process.pid}-${Date.now()}`;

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

  const call = async (method, path, body) => {
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers: {
          Authorization: admin,
          ...(body && { "Content-Type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const { json: created } = await call("POST", "/keys", {
    level: "balanced",
    name: "IP",
  });
  const { siteKey } = created;

  const ALICE = "a".repeat(16);
  const BOB = "b".repeat(16);
  const CAROL = "c".repeat(16);
  const FULL = "a".repeat(64);
  const LAPTOP = "1111111111111111";
  const BOTBOX = "2222222222222222";
  const IP = "203.0.113.5";
  const HOME = "198.51.100.20";
  const now = Date.now();

  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: IP,
      country: "DE",
      city: "Frankfurt",
      lat: 50.11,
      lon: 8.68,
      asn: 16509,
      asn_org: "Amazon.com, Inc.",
      browser: "Chrome",
      os: "Linux",
      platform: "desktop",
      fp: BOTBOX,
      ...fields,
    });

  ev({
    account: ALICE,
    action: "login:attempt",
    outcome: "challenge",
    flags: ["signal:datacenter_ip", "signal:new_country"],
    risk_ato: 30,
    risk_abuse: 20,
    ts: now - 5 * 3_600_000,
  });
  ev({
    account: ALICE,
    action: "login:failed:bad_password",
    outcome: "pass",
    reason: "bad_password",
    ts: now - 5 * 3_600_000 + 500,
  });
  ev({
    account: BOB,
    action: "login:attempt",
    outcome: "block",
    rule: "stop-dc",
    flags: ["signal:datacenter_ip", "signal:credential_stuffing"],
    risk_ato: 88,
    risk_abuse: 40,
    ts: now - 2 * 3_600_000,
  });
  ev({
    account: CAROL,
    action: "login:attempt",
    outcome: "pass",
    fp: LAPTOP,
    browser: "Firefox",
    os: "macOS",
    flags: ["signal:datacenter_ip"],
    risk_ato: 10,
    risk_abuse: 5,
    ts: now - 3_600_000,
  });
  ev({
    account: CAROL,
    action: "login:succeeded",
    outcome: "pass",
    fp: LAPTOP,
    browser: "Firefox",
    os: "macOS",
    ts: now - 3_600_000 + 500,
  });
  events.recordEvent({
    site_key: siteKey,
    type: "redeem",
    outcome: "pass",
    ip: IP,
    asn: 16509,
    fp: BOTBOX,
    token_id: "tok-bot",
    score: 0.77,
    ts: now - 2 * 3_600_000 - 1000,
  });
  ev({
    account: ALICE,
    action: "login:attempt",
    outcome: "pass",
    ip: HOME,
    asn: 64500,
    asn_org: "Home Fiber",
    country: "PT",
    fp: LAPTOP,
    ts: now - 30 * 60_000,
  });
  ev({
    account: ALICE,
    action: "login:attempt",
    outcome: "pass",
    ts: now - 45 * 86_400_000,
  });
  await events.flush();

  await db.send("SET", [`ach:${siteKey}:${ALICE}`, FULL]);
  await db.send("HSET", [
    `acct:${siteKey}:${FULL}`,
    "lb",
    "alice@example.com",
    "n:16509:DE",
    String(now - 5 * 3_600_000),
  ]);

  const { json: list } = await call("POST", "/lists", {
    name: "Watched IPs",
    project: siteKey,
  });
  await call("POST", `/lists/${list.id}/items`, {
    items: [{ kind: "ip", value: IP }],
  });

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("ip profile", () => {
    test("rejects bad and unknown IPs and keys", async () => {
      expect((await call("GET", `/keys/${siteKey}/ips/nope`)).status).toBe(404);
      const unknown = await call("GET", `/keys/${siteKey}/ips/192.0.2.99`);
      expect(unknown.status).toBe(404);
      expect(unknown.json.error).toBe("IP not found");
      expect((await call("GET", `/keys/nope/ips/${IP}`)).status).toBe(404);
    });

    test("describes the network and what kind of address it is", async () => {
      const r = await call("GET", `/keys/${siteKey}/ips/${IP}`);
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j.ip).toBe(IP);
      expect(j.network).toMatchObject({
        asn: 16509,
        org: "Amazon.com, Inc.",
        country: "DE",
        city: "Frankfurt",
        lists: [],
      });
      expect(j.intel).toEqual({ kinds: ["datacenter"], residential: false });
      expect(j.lists).toEqual([{ id: list.id, name: "Watched IPs" }]);
      expect(j.totals.events).toBe(6);
      expect(j.totals.accounts).toBe(3);
      expect(j.totals.devices).toBe(2);
      expect(j.scores.account_takeover).toEqual({ latest: 10, max: 88 });
      expect(j.scores.account_abuse).toEqual({ latest: 5, max: 40 });
      expect(j.scores.bot).toEqual({ latest: 77, max: 77 });
      expect(j.locations.map((l) => l.city)).toEqual(["Frankfurt"]);
      expect(j.activity.series.reduce((s, b) => s + b.attempts, 0)).toBe(3);
    });

    test("lists the users with scores, outcomes and trust", async () => {
      const { json: j } = await call("GET", `/keys/${siteKey}/ips/${IP}`);
      expect(j.sharedByUsers).toBe(true);
      const by = Object.fromEntries(j.accounts.map((a) => [a.account, a]));
      expect(by[ALICE]).toMatchObject({
        label: "alice@example.com",
        held: true,
        trusted: true,
        outcome: "challenged",
        failed: 1,
        scores: { ato: 30, abuse: 20 },
      });
      expect(by[BOB]).toMatchObject({
        outcome: "denied",
        trusted: false,
        scores: { ato: 88, abuse: 40 },
      });
      expect(by[CAROL]).toMatchObject({ outcome: "succeeded" });
      const fps = Object.fromEntries(j.devices.map((d) => [d.fp, d]));
      expect(fps[BOTBOX]).toMatchObject({ browser: "Chrome", n: 4 });
      expect(fps[BOTBOX].scores.bot).toBe(77);
      expect(fps[LAPTOP]).toMatchObject({ browser: "Firefox", n: 2 });
    });

    test("counts the signals that fired on it", async () => {
      const { json: j } = await call("GET", `/keys/${siteKey}/ips/${IP}`);
      const by = Object.fromEntries(j.signals.map((s) => [s.flag, s]));
      expect(by["signal:datacenter_ip"]).toMatchObject({
        events: 3,
        users: 3,
      });
      expect(by["signal:datacenter_ip"].name).toBeTruthy();
      expect(by["signal:credential_stuffing"].events).toBe(1);
      expect(j.signals[0].flag).toBe("signal:datacenter_ip");
    });

    test("pages events and respects the range", async () => {
      const first = await call("GET", `/keys/${siteKey}/ips/${IP}?limit=4`);
      expect(first.json.events.events).toHaveLength(4);
      expect(first.json.events.events.every((e) => e.ip === IP)).toBe(true);
      expect(first.json.events.events[0].lists).toEqual([
        { id: list.id, name: "Watched IPs" },
      ]);
      const rest = await call(
        "GET",
        `/keys/${siteKey}/ips/${IP}?limit=4&only=events&cursor=${first.json.events.next}`,
      );
      expect(Object.keys(rest.json).sort()).toEqual(["events", "ip"]);
      expect(rest.json.events.events).toHaveLength(2);
      const day = await call("GET", `/keys/${siteKey}/ips/${IP}?range=24h`);
      expect(day.json.totals.events).toBe(6);
      const wide = await call("GET", `/keys/${siteKey}/ips/${IP}?range=90d`);
      expect(wide.json.totals.events).toBe(7);
    });

    test("calls a plain ISP residential", async () => {
      const r = await call("GET", `/keys/${siteKey}/ips/${HOME}`);
      expect(r.json.intel).toEqual({ kinds: [], residential: true });
      expect(r.json.accounts.map((a) => a.account)).toEqual([ALICE]);
      expect(r.json.sharedByUsers).toBe(false);
    });
  });
}
