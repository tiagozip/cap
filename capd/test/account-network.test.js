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
  test.skip(`account network skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-net-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-net-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia().use(auth).use(server).use(policyRoutes);

  const call = async (method, path) => {
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers: { Authorization: admin },
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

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
  const created = await app.handle(
    new Request("http://localhost/server/keys", {
      method: "POST",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ level: "balanced", name: "Network" }),
    }),
  );
  const { siteKey } = await created.json();
  await app.handle(
    new Request(`http://localhost/server/keys/${siteKey}/config`, {
      method: "PUT",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ account: { enabled: true } }),
    }),
  );

  const ATTACKER = "203.0.113.9";
  const now = Date.now();
  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: ATTACKER,
      country: "NL",
      asn: 64501,
      asn_org: "Bad Hosting",
      ua: "python-requests/2.31",
      browser: "Other",
      ...fields,
    });

  const victims = ["1", "2", "3", "4"].map((c) => c.repeat(16));
  for (const [i, account] of victims.entries()) {
    ev({
      account,
      action: "login:attempt",
      outcome: i === 0 ? "pass" : "challenge",
      reason: i === 0 ? "" : "ip_many_accounts",
      flags:
        i === 0
          ? ["method:password"]
          : ["account:ip_many_accounts", "account:site_stuffing"],
      ts: now - 60_000 - i * 1000,
    });
    ev({
      account,
      action: i === 0 ? "login:succeeded" : "login:failed:bad_password",
      outcome: "pass",
      reason: i === 0 ? "" : "bad_password",
      ts: now - 59_000 - i * 1000,
    });
  }
  ev({
    account: victims[1],
    ip: "203.0.113.10",
    action: "login:failed:unknown_account",
    outcome: "pass",
    reason: "unknown_account",
    ts: now - 30_000,
  });
  ev({
    account: victims[0],
    ip: "192.0.2.1",
    country: "PT",
    asn: 64500,
    asn_org: "Home ISP",
    ua: "Mozilla/5.0 Firefox",
    browser: "Firefox",
    action: "login:stepup",
    outcome: "pass",
    reason: "stepup_passed",
    ts: now - 2 * 86_400_000,
  });
  events.recordEvent({
    site_key: siteKey,
    type: "redeem",
    outcome: "pass",
    ip: ATTACKER,
    asn: 64501,
    ts: now - 61_000,
  });
  await events.flush();

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("network investigation", () => {
    test("needs exactly one valid ip or asn", async () => {
      expect(
        (await call("GET", `/keys/${siteKey}/accounts/network`)).status,
      ).toBe(400);
      expect(
        (
          await call(
            "GET",
            `/keys/${siteKey}/accounts/network?ip=${ATTACKER}&asn=64501`,
          )
        ).status,
      ).toBe(400);
      expect(
        (await call("GET", `/keys/${siteKey}/accounts/network?ip=nope`)).status,
      ).toBe(400);
      expect(
        (await call("GET", `/keys/${siteKey}/accounts/network?asn=0`)).status,
      ).toBe(400);
      expect(
        (await call("GET", `/keys/nope/accounts/network?asn=1`)).status,
      ).toBe(404);
    });

    test("summarizes one IP", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/network?ip=${ATTACKER}&range=24h`,
      );
      expect(r.status).toBe(200);
      const j = r.json;
      expect(j.ip).toBe(ATTACKER);
      expect(j.totals.accounts).toBe(4);
      expect(j.totals.attempts).toBe(4);
      expect(j.totals.failed).toBe(3);
      expect(j.totals.succeeded).toBe(1);
      expect(j.totals.challenged).toBe(3);
      expect(j.accounts).toHaveLength(4);
      expect(j.accounts[0]).toMatchObject({
        v: victims[0],
        succeeded: 1,
        failed: 0,
      });
      expect(j.accounts.find((a) => a.v === victims[2]).failed).toBe(1);
      expect(j.countries).toEqual([{ v: "NL", n: 8, failed: 3, accounts: 4 }]);
      expect(j.networks[0]).toMatchObject({ v: 64501, label: "Bad Hosting" });
      expect(j.agents[0]).toMatchObject({
        v: "python-requests/2.31",
        n: 8,
        accounts: 4,
      });
      expect(j.reasons.map((x) => x.v).sort()).toEqual([
        "ip_many_accounts",
        "site_stuffing",
      ]);
      expect(j.reasons[0]).toMatchObject({ n: 3, accounts: 3 });
      expect(j.series.reduce((s, b) => s + b.attempts, 0)).toBe(4);
      expect(j.range.bucket).toBe(3_600_000);
    });

    test("summarizes one network with its IPs", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/network?asn=AS64501&range=7d`,
      );
      expect(r.status).toBe(200);
      expect(r.json.asn).toBe(64501);
      expect(r.json.totals.ips).toBe(2);
      expect(r.json.totals.unknown).toBe(1);
      expect(r.json.ips.map((x) => x.v)).toEqual([ATTACKER, "203.0.113.10"]);
      expect(r.json.range.bucket).toBe(6 * 3_600_000);
    });
  });

  describe("account activity", () => {
    test("covers 30 days with countries and networks", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/${victims[0]}/activity`,
      );
      expect(r.status).toBe(200);
      expect(r.json.range.bucket).toBe(86_400_000);
      expect(r.json.totals.stepups).toBe(1);
      expect(r.json.totals.networks).toBe(2);
      expect(r.json.accounts).toEqual([]);
      expect(r.json.countries.map((c) => c.v).sort()).toEqual(["NL", "PT"]);
      expect(r.json.series.reduce((s, b) => s + b.stepups, 0)).toBe(1);
      const day = await call(
        "GET",
        `/keys/${siteKey}/accounts/${victims[0]}/activity?range=24h`,
      );
      expect(day.json.totals.stepups).toBe(0);
    });

    test("rejects a bad hash", async () => {
      const r = await call("GET", `/keys/${siteKey}/accounts/xyz/activity`);
      expect(r.status).toBe(404);
    });
  });
}
