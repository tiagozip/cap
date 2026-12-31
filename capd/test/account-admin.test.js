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
  test.skip(`account admin skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-admin-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-admin-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia().use(auth).use(server).use(policyRoutes);

  const call = async (method, path, body) => {
    const headers = { Authorization: admin };
    if (body) headers["Content-Type"] = "application/json";
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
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
  const sk = (
    await call("POST", "/keys", { level: "balanced", name: "Accounts" })
  ).json.siteKey;
  await app.handle(
    new Request(`http://localhost/server/keys/${sk}/config`, {
      method: "PUT",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ account: { enabled: true } }),
    }),
  );

  const A = "a".repeat(16);
  const B = "b".repeat(16);
  const C = "c".repeat(16);
  const fullA = A.repeat(4);
  const now = Date.now();
  const ev = (fields) =>
    events.recordEvent({
      site_key: sk,
      type: "account",
      ip: "198.51.100.7",
      country: "PT",
      asn: 64500,
      asn_org: "Example ISP",
      ...fields,
    });

  ev({
    account: A,
    action: "login:attempt",
    outcome: "challenge",
    reason: "account_many_failures",
    flags: ["account:account_many_failures", "method:password"],
    token_id: "tok1",
    ts: now - 60_000,
  });
  ev({
    account: A,
    action: "login:succeeded",
    outcome: "challenge",
    flags: ["method:password"],
    token_id: "tok1",
    ts: now - 59_000,
  });
  ev({
    account: A,
    action: "login:stepup",
    outcome: "pass",
    reason: "stepup_passed",
    flags: ["factor:email_code"],
    ts: now - 30_000,
  });
  for (let i = 0; i < 4; i++)
    ev({
      account: B,
      action: "login:failed:bad_password",
      outcome: "pass",
      reason: "bad_password",
      flags: ["method:passkey"],
      token_id: `tokb${i}`,
      ts: now - 120_000 - i * 1000,
    });
  ev({
    account: C,
    action: "login:attempt",
    outcome: "pass",
    token_id: "tokc",
    ts: now - 3_600_000,
  });
  events.recordEvent({
    site_key: sk,
    type: "redeem",
    outcome: "pass",
    browser: "Firefox",
    os: "macOS",
    token_id: "tok1",
    ts: now - 61_000,
  });
  await events.flush();

  await db.send("SET", [`ach:${sk}:${A}`, fullA]);
  await db.send("SET", [`acl:${sk}:${A}`, "Jane Doe"]);
  await db.send("HSET", [
    `acct:${sk}:${fullA}`,
    "lb",
    "Jane Doe",
    "ok",
    String(now - 59_000),
    "mfa",
    "1",
    "n:64500:PT",
    String(now - 1000),
    "n:3320:DE",
    String(now - 2000),
    "d:dev1",
    String(now - 3000),
    "al:alias1",
    "1",
  ]);
  await db.send("HSET", [
    `acct:${sk}:alias1`,
    "n:64500:PT",
    String(now - 1000),
  ]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("account directory", () => {
    test("lists accounts with risk, trust and factors", async () => {
      const r = await call("GET", `/keys/${sk}/accounts/directory?range=24h`);
      expect(r.status).toBe(200);
      expect(r.json.total).toBe(3);
      const a = r.json.rows.find((x) => x.account === A);
      expect(a.label).toBe("Jane Doe");
      expect(a.risk).toBe("asked_code");
      expect(a.trustedNetworks).toBe(2);
      expect(a.trustedBrowsers).toBe(1);
      expect(a.mfa).toBe(true);
      expect(a.methods).toEqual(["password"]);
      expect(a.factors).toEqual(["email_code"]);
      expect(a.confirmed).toBe(1);
      const b = r.json.rows.find((x) => x.account === B);
      expect(b.failed24h).toBe(4);
      expect(b.risk).toBe("failing");
      expect(b.held).toBe(false);
    });

    test("sorts and pages", async () => {
      const r = await call(
        "GET",
        `/keys/${sk}/accounts/directory?range=24h&sort=failed&limit=1`,
      );
      expect(r.json.rows.map((x) => x.account)).toEqual([B]);
      const p2 = await call(
        "GET",
        `/keys/${sk}/accounts/directory?range=24h&sort=failed&dir=asc&limit=2&page=2`,
      );
      expect(p2.json.rows.map((x) => x.account)).toEqual([B]);
    });

    test("searches labels and hash prefixes", async () => {
      const byLabel = await call(
        "GET",
        `/keys/${sk}/accounts/directory?range=24h&search=jane`,
      );
      expect(byLabel.json.rows.map((x) => x.account)).toEqual([A]);
      const byHash = await call(
        "GET",
        `/keys/${sk}/accounts/directory?range=24h&search=ccc`,
      );
      expect(byHash.json.rows.map((x) => x.account)).toEqual([C]);
      const none = await call(
        "GET",
        `/keys/${sk}/accounts/directory?range=24h&search=nobody`,
      );
      expect(none.json.total).toBe(0);
    });

    test("exports CSV", async () => {
      const r = await call("GET", `/keys/${sk}/accounts/export?range=24h`);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("text/csv");
      const lines = r.text.trim().split("\n");
      expect(lines[0].startsWith("account,label,risk")).toBe(true);
      expect(lines).toHaveLength(4);
      expect(r.text).toContain("Jane Doe");
    });
  });

  describe("account overview", () => {
    test("breaks logins down by method and factor", async () => {
      const r = await call("GET", `/keys/${sk}/accounts/overview?range=24h`);
      expect(r.status).toBe(200);
      const password = r.json.methods.find((m) => m.v === "password");
      expect(password.attempts).toBe(1);
      expect(password.succeeded).toBe(1);
      expect(r.json.methods.find((m) => m.v === "passkey").failed).toBe(4);
      expect(r.json.factors).toEqual([
        expect.objectContaining({ v: "email_code", n: 1, stepups: 1 }),
      ]);
    });
  });

  describe("account timeline", () => {
    test("groups events by token and attaches the code", async () => {
      const r = await call("GET", `/keys/${sk}/accounts/${A}/timeline`);
      expect(r.status).toBe(200);
      expect(r.json.sessions).toHaveLength(1);
      const [s] = r.json.sessions;
      expect(s.token).toBe("tok1");
      expect(s.decision).toBe("challenge");
      expect(s.reasons).toEqual(["account_many_failures"]);
      expect(s.result).toBe("succeeded");
      expect(s.code).toEqual({ asked: true, result: "confirmed" });
      expect(s.factors).toEqual(["email_code"]);
      expect(s.network.org).toBe("Example ISP");
      expect(s.client.browser).toBe("Firefox");
      const b = await call("GET", `/keys/${sk}/accounts/${B}/timeline`);
      expect(b.json.sessions).toHaveLength(4);
      expect(b.json.sessions[0].failure).toBe("bad_password");
    });
  });

  describe("account lookup", () => {
    test("a blank identifier is a 400, not a crash", async () => {
      const r = await call("POST", `/keys/${sk}/accounts/lookup`, {
        identifier: "   ",
      });
      expect(r.status).toBe(400);
    });
  });

  describe("account trust", () => {
    test("lists trust and list membership", async () => {
      const list = await call("POST", "/lists", {
        name: "Watch",
        project: sk,
      });
      await call("POST", `/lists/${list.json.id}/items`, {
        items: [{ kind: "account", value: A }],
      });
      const r = await call("GET", `/keys/${sk}/accounts/${A}/trust`);
      expect(r.json.networks.map((n) => n.id)).toEqual(["64500:PT", "3320:DE"]);
      expect(r.json.browsers).toEqual([{ id: "dev1", at: now - 3000 }]);
      expect(r.json.lists).toEqual([{ id: list.json.id, name: "Watch" }]);
      const missing = await call("GET", `/keys/${sk}/accounts/${B}/trust`);
      expect(missing.status).toBe(404);
    });

    test("revokes one network, rejects bad input, then revokes all", async () => {
      const bad = await call("DELETE", `/keys/${sk}/accounts/${A}/trust`, {
        kind: "network",
        value: "nope",
      });
      expect(bad.status).toBe(400);
      const one = await call("DELETE", `/keys/${sk}/accounts/${A}/trust`, {
        kind: "network",
        value: "64500:PT",
      });
      expect(one.json).toEqual({ success: true, removed: 1, aliases: 1 });
      const all = await call("DELETE", `/keys/${sk}/accounts/${A}/trust`, {
        kind: "all",
      });
      expect(all.json).toEqual({ success: true, removed: 2, aliases: 0 });
      const record = await db.send("HGETALL", [`acct:${sk}:${fullA}`]);
      const fields = Array.isArray(record)
        ? record.filter((_, i) => i % 2 === 0)
        : Object.keys(record);
      expect(fields.some((f) => f.startsWith("n:") || f.startsWith("d:"))).toBe(
        false,
      );
      expect(fields).toContain("lb");
    });
  });
}
