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
  test.skip(`account insights skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-insights-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-insights-${process.pid}-${Date.now()}`;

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

  const { siteKey } = (
    await call("POST", "/keys", { level: "balanced", name: "Insights" })
  ).json;
  await app.handle(
    new Request(`http://localhost/server/keys/${siteKey}/config`, {
      method: "PUT",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ account: { enabled: true } }),
    }),
  );

  const ONE = "1".repeat(16);
  const TWO = "2".repeat(16);
  const THREE = "3".repeat(16);
  const FOUR = "4".repeat(16);
  const SHARED = "a".repeat(16);
  const CLEAN = "b".repeat(16);
  const OLD = "c".repeat(16);
  const HOUR = 3_600_000;
  const now = Date.now();

  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: "192.0.2.1",
      country: "PT",
      browser: "Firefox",
      os: "macOS",
      ...fields,
    });

  ev({
    account: ONE,
    action: "login:attempt",
    outcome: "pass",
    fp: SHARED,
    risk_ato: 5,
    ts: now - 30 * HOUR,
  });
  ev({
    account: FOUR,
    action: "login:attempt",
    outcome: "block",
    fp: OLD,
    risk_ato: 95,
    ts: now - 26 * HOUR,
  });
  ev({
    account: ONE,
    action: "login:attempt",
    outcome: "pass",
    fp: SHARED,
    risk_ato: 85,
    ts: now - HOUR,
  });
  ev({
    account: ONE,
    action: "login:succeeded",
    outcome: "pass",
    fp: SHARED,
    ts: now - HOUR + 1000,
  });
  ev({
    account: TWO,
    action: "login:attempt",
    outcome: "challenge",
    fp: SHARED,
    risk_ato: 10,
    risk_abuse: 72,
    ts: now - 2 * HOUR,
  });
  ev({
    account: TWO,
    action: "login:failed:bad_password",
    outcome: "pass",
    reason: "bad_password",
    fp: SHARED,
    ts: now - 2 * HOUR + 1000,
  });
  ev({
    account: THREE,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    risk_ato: 20,
    browser: "Safari",
    os: "iOS",
    ts: now - 3 * HOUR,
  });
  ev({
    account: THREE,
    action: "login:succeeded",
    outcome: "pass",
    fp: CLEAN,
    browser: "Safari",
    os: "iOS",
    ts: now - 3 * HOUR + 1000,
  });
  await events.flush();

  await db.send("SET", [`acl:${siteKey}:${ONE}`, "one@example.com"]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("account overview risk", () => {
    test("compares the period with the one before it", async () => {
      const r = await call(
        "GET",
        `/keys/${siteKey}/accounts/overview?range=24h`,
      );
      expect(r.status).toBe(200);
      const { risk } = r.json;
      expect(risk.threshold).toBe(70);
      expect(risk.current).toEqual({
        logins: 3,
        succeeded: 2,
        failed: 1,
        challenged: 1,
        denied: 0,
        users: 3,
        risky: 2,
        riskyDevices: 1,
        newUsers: 2,
      });
      expect(risk.previous).toEqual({
        logins: 2,
        succeeded: 0,
        failed: 0,
        challenged: 0,
        denied: 1,
        users: 2,
        risky: 1,
        riskyDevices: 1,
        newUsers: 2,
      });
    });

    test("only=risk answers with the same risk and nothing else", async () => {
      const path = `/keys/${siteKey}/accounts/overview?range=24h`;
      const [all, alone] = [
        (await call("GET", path)).json,
        (await call("GET", `${path}&only=risk`)).json,
      ];
      expect(Object.keys(alone)).toEqual(["risk"]);
      expect(alone.risk.current).toEqual(all.risk.current);
      expect(alone.risk.users).toEqual(all.risk.users);
    });

    test("uses the project's risky score", async () => {
      const put = (riskyScore) =>
        call("PUT", `/keys/${siteKey}/config`, { account: { riskyScore } });
      expect((await put(500)).status).toBe(422);
      expect((await put(100)).status).toBe(200);
      const { risk } = (
        await call("GET", `/keys/${siteKey}/accounts/overview?range=24h`)
      ).json;
      expect(risk.threshold).toBe(100);
      expect(risk.current.risky).toBe(0);
      expect((await put(70)).status).toBe(200);
      const back = (
        await call("GET", `/keys/${siteKey}/accounts/overview?range=24h`)
      ).json.risk;
      expect(back.threshold).toBe(70);
      expect(back.current.risky).toBe(2);
    });

    test("lists risky users and devices by their highest score", async () => {
      const { risk } = (
        await call("GET", `/keys/${siteKey}/accounts/overview?range=24h`)
      ).json;
      expect(risk.users).toEqual([
        expect.objectContaining({
          account: ONE,
          label: "one@example.com",
          risk_ato: 85,
          risk_abuse: null,
          peak: 85,
          devices: 1,
          n: 2,
        }),
        expect.objectContaining({
          account: TWO,
          label: null,
          risk_ato: 10,
          risk_abuse: 72,
          peak: 72,
          failed: 1,
          challenged: 1,
        }),
      ]);
      expect(risk.devices).toEqual([
        expect.objectContaining({
          fp: SHARED,
          accounts: 2,
          browser: "Firefox",
          os: "macOS",
          peak: 85,
        }),
      ]);
    });

    test("widening the range pulls in older risk", async () => {
      const { risk } = (
        await call("GET", `/keys/${siteKey}/accounts/overview?range=7d`)
      ).json;
      expect(risk.current).toMatchObject({
        logins: 5,
        denied: 1,
        users: 4,
        risky: 3,
        newUsers: 4,
      });
      expect(risk.previous).toMatchObject({ logins: 0, users: 0, newUsers: 0 });
      expect(risk.users.map((u) => u.account)).toEqual([FOUR, ONE, TWO]);
      expect(risk.devices.map((d) => d.fp)).toEqual([OLD, SHARED]);
    });

    test("buckets risky users by when they were last seen", async () => {
      for (const range of ["24h", "7d"]) {
        const { risk } = (
          await call("GET", `/keys/${siteKey}/accounts/overview?range=${range}`)
        ).json;
        expect(risk.series.reduce((s, b) => s + b.risky, 0)).toBe(
          risk.current.risky,
        );
      }
      const { risk } = (
        await call("GET", `/keys/${siteKey}/accounts/overview?range=24h`)
      ).json;
      expect(risk.series).toHaveLength(2);
    });
  });

  describe("insight by event", () => {
    const seed = async () => {
      const { siteKey: sk } = (
        await call("POST", "/keys", { level: "balanced", name: "Waves" })
      ).json;
      await app.handle(
        new Request(`http://localhost/server/keys/${sk}/config`, {
          method: "PUT",
          headers: { Authorization: admin, "Content-Type": "application/json" },
          body: JSON.stringify({ account: { enabled: true } }),
        }),
      );
      const rec = (fields) =>
        events.recordEvent({
          site_key: sk,
          type: "account",
          ip: "192.0.2.9",
          ...fields,
        });
      rec({
        account: ONE,
        action: "login:attempt",
        outcome: "challenge",
        rule: "watch-logins",
        flags: ["account:site_under_attack", "method:password"],
        ts: now - 2 * HOUR,
      });
      rec({
        account: ONE,
        action: "login:failed:bad_password",
        outcome: "pass",
        reason: "bad_password",
        rule: "watch-logins",
        flags: ["method:password", "account:site_under_attack"],
        ts: now - 2 * HOUR + 1000,
      });
      rec({
        account: TWO,
        action: "login:attempt",
        outcome: "pass",
        flags: ["account:site_stuffing"],
        ts: now - 60_000,
      });
      rec({
        account: TWO,
        action: "login:stepup",
        outcome: "pass",
        ts: now - 50_000,
      });
      rec({
        account: THREE,
        action: "signup:attempt",
        outcome: "block",
        rule: "watch-signups",
        flags: ["signal:disposable_email_domain"],
        ts: now - HOUR,
      });
      rec({
        account: THREE,
        action: "signup:failed:email_taken",
        outcome: "pass",
        reason: "email_taken",
        ts: now - HOUR + 1000,
      });
      await events.flush();
      return sk;
    };
    const ready = seed();

    test("reports site-wide login waves", async () => {
      const sk = await ready;
      const { json } = await call(
        "GET",
        `/keys/${sk}/accounts/insight?range=24h&event=login`,
      );
      expect(json.attack).toMatchObject({ n: 2, previous: 0, now: 1 });
      expect(json.attack.last).toBeGreaterThan(now - 2 * 60_000);
      expect(json.attack.series.reduce((s, b) => s + b.n, 0)).toBe(2);
      expect(json.current.stepups).toBe(1);
    });

    test("scopes policies, signals, failures and methods to the event", async () => {
      const sk = await ready;
      const login = (
        await call("GET", `/keys/${sk}/accounts/insight?range=24h&event=login`)
      ).json;
      expect(login.rules).toEqual([
        expect.objectContaining({ v: "watch-logins", n: 1, challenged: 1 }),
      ]);
      expect(
        login.signals.find((s) => s.v === "account:site_under_attack").n,
      ).toBe(1);
      expect(login.reasons).toEqual([
        expect.objectContaining({ v: "bad_password", n: 1 }),
      ]);
      expect(login.methods).toEqual([
        expect.objectContaining({ v: "password", attempts: 1, failed: 1 }),
      ]);
      expect(login.signals.map((s) => s.v)).not.toContain(
        "signal:disposable_email_domain",
      );
      const signup = (
        await call("GET", `/keys/${sk}/accounts/insight?range=24h&event=signup`)
      ).json;
      expect(signup.rules.map((r) => r.v)).toEqual(["watch-signups"]);
      expect(signup.reasons.map((r) => r.v)).toEqual(["email_taken"]);
      expect(signup.signals.map((s) => s.v)).toEqual([
        "signal:disposable_email_domain",
      ]);
      expect(signup.methods).toEqual([]);
    });
  });
}
