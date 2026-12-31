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
  redisAvailable = true;
} catch (e) {
  console.warn("[update-check-test] redis not available, skipping:", e.message);
}

if (!redisAvailable) {
  test.skip(`update check skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  const pings = [];
  const receiver = Bun.serve({
    port: 0,
    async fetch(req) {
      pings.push(await req.text());
      return Response.json({
        latest: {
          version: "99.0.0",
          url: "https://github.com/tiagozip/cap/releases/tag/capd%4099.0.0",
        },
        advisories: [
          {
            id: "GHSA-test",
            summary: "Test advisory",
            severity: "high",
            url: "https://github.com/tiagozip/cap/security/advisories/GHSA-test",
            fixedIn: "99.0.0",
          },
          { id: "bad", summary: "x", url: "https://evil.example/" },
        ],
      });
    },
  });

  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `usage-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.CAP_UPDATE_CHECK_URL = `http://127.0.0.1:${receiver.port}/v1/ping`;
  delete process.env.CAP_UPDATE_CHECK;
  process.env.DATA_DIR = `${tmpdir()}/cap-usage-${process.pid}`;

  await (await import("../src/events/index.js")).initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { db } = await import("../src/db.js");
  const { parse } = await import(
    "../../docs/update-check-worker/src/index.js"
  ).catch(() => ({}));
  const { packVars, sendUpdateCheck, updateNotices, usageReport } =
    await import("../src/update-check.js");

  const app = new Elysia().use(auth).use(server);
  const call = async (method, path, { body, auth: authHeader } = {}) => {
    const headers = {};
    if (authHeader) headers.Authorization = authHeader;
    if (body) headers["Content-Type"] = "application/json";
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json() };
  };

  const login = await call("POST", "/auth/login", {
    body: { admin_key: process.env.ADMIN_KEY },
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: login.json.session_token,
      hash: login.json.hashed_token,
    }),
  )}`;
  const siteKey = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "Private shop name" },
      auth: admin,
    })
  ).json.siteKey;

  afterAll(async () => {
    receiver.stop(true);
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("update check", () => {
    test("vars packs into 4 characters and the server stores one integer", () => {
      const vars = packVars({
        docker: true,
        analytics: "d1",
        features: { rules: true, mcp: true, sha256: false },
      });
      expect(vars).toHaveLength(4);
      if (!parse) return;
      const back = parse(
        JSON.stringify({
          id: "AbC-_123",
          version: "4.0.18",
          runtime: "workers",
          keys: 100,
          solves: 1_000_000,
          memory: 256,
          vars,
        }),
      );
      const bit = (from, width) =>
        Math.floor(back.info / 2 ** from) % 2 ** width;
      expect(back.id).toBe("AbC-_123");
      expect(bit(0, 16)).toBe((1 << 6) | (1 << 13));
      expect(bit(16, 1)).toBe(1);
      expect(bit(17, 3)).toBe(3);
      expect(bit(24, 1)).toBe(1);
      expect(10 ** (bit(25, 4) - 1)).toBe(100);
      expect(10 ** (bit(29, 4) - 1)).toBe(1_000_000);
      expect(2 ** bit(33, 5)).toBe(256);
      expect(parse("not-a-report")).toBeNull();
      expect(parse(JSON.stringify({ id: "AbC-_123", vars: "x" }))).toBeNull();
    });

    test("the report holds no names, keys or hosts", async () => {
      const report = await usageReport();
      const text = JSON.stringify(report);
      expect(text).not.toContain(siteKey);
      expect(text).not.toContain("Private shop name");
      expect(report.id).toMatch(/^[A-Za-z0-9_-]{8}$/);
      expect(report.keys).toBe(1);
      expect(report.solves).toBe(0);
      expect(Math.log2(report.memory) % 1).toBe(0);
      expect(report.vars).toMatch(/^[A-Za-z0-9_-]{4}$/);
      expect(Object.keys(report)).toEqual([
        "id",
        "version",
        "runtime",
        "keys",
        "solves",
        "memory",
        "vars",
      ]);
    });

    test("it is on by default and the status shows the report", async () => {
      const res = await call("GET", "/server/settings/update-check", {
        auth: admin,
      });
      expect(res.json.enabled).toBe(true);
      expect(res.json.lockedByEnv).toBe(false);
      expect(res.json.report.vars).toMatch(/^[A-Za-z0-9_-]{4}$/);
    });

    test("it sends at most once a day", async () => {
      expect(await sendUpdateCheck()).toBe(true);
      expect(await sendUpdateCheck()).toBe(false);
      expect(pings).toHaveLength(1);
      const { memory } = JSON.parse(pings[0]);
      expect(Math.log2(memory) % 1).toBe(0);
      expect(JSON.parse(pings[0])).toEqual({
        ...(await usageReport()),
        memory,
      });
      if (parse) expect(parse(pings[0])?.id).toBe((await usageReport()).id);
    });

    test("the check stores update and security notices", async () => {
      const n = await updateNotices();
      expect(n.latest.version).toBe("99.0.0");
      expect(n.advisories.map((a) => a.id)).toEqual(["GHSA-test"]);
      const res = await call("GET", "/server/settings/updates", {
        auth: admin,
      });
      expect(res.json.latest.version).toBe("99.0.0");
    });

    test("a failed check is kept and logged once until one succeeds", async () => {
      const url = process.env.CAP_UPDATE_CHECK_URL;
      const warn = console.warn;
      const warnings = [];
      console.warn = (...a) => warnings.push(a.join(" "));
      process.env.CAP_UPDATE_CHECK_URL = "http://127.0.0.1:1/v1/ping";
      try {
        await db.send("DEL", ["update-check:lock"]);
        expect(await sendUpdateCheck({ force: true })).toBe(false);
        expect(await sendUpdateCheck({ force: true })).toBe(false);
        const n = await updateNotices();
        expect(n.failure.reason.length).toBeGreaterThan(0);
        expect(n.failure.at).toBeLessThanOrEqual(Date.now());
        expect(warnings.filter((w) => w.includes("update check"))).toHaveLength(
          1,
        );
      } finally {
        console.warn = warn;
        process.env.CAP_UPDATE_CHECK_URL = url;
      }
      expect(await sendUpdateCheck({ force: true })).toBe(true);
      expect((await updateNotices()).failure).toBeNull();
      pings.pop();
    });

    test("the interval spaces out checks", async () => {
      const res = await call("PUT", "/server/settings/update-check", {
        body: { interval: "weekly" },
        auth: admin,
      });
      expect(res.json.interval).toBe("weekly");
      expect(res.json.enabled).toBe(true);
      expect(res.json.nextCheck - res.json.lastSent).toBe(7 * 86_400_000);
      const bad = await call("PUT", "/server/settings/update-check", {
        body: { interval: "hourly" },
        auth: admin,
      });
      expect(bad.status).toBe(422);
      const custom = await call("PUT", "/server/settings/update-check", {
        body: { interval: "12d" },
        auth: admin,
      });
      expect(custom.json.interval).toBe("12d");
      expect(custom.json.nextCheck - custom.json.lastSent).toBe(
        12 * 86_400_000,
      );
      for (const interval of ["0d", "31d", "400d"])
        expect(
          (
            await call("PUT", "/server/settings/update-check", {
              body: { interval },
              auth: admin,
            })
          ).status,
        ).toBe(422);
    });

    test("turning it off stops sending", async () => {
      await call("PUT", "/server/settings/update-check", {
        body: { enabled: false },
        auth: admin,
      });
      await db.send("DEL", ["update-check:lock"]);
      expect(await sendUpdateCheck({ force: true })).toBe(false);
      expect(pings).toHaveLength(1);
      const n = await updateNotices();
      expect(n.enabled).toBe(false);
      expect(n.latest).toBeNull();
      expect(n.advisories).toEqual([]);
    });

    test("turning it off remembers when and who", async () => {
      const { off, pausedUntil } = await updateNotices();
      expect(off.by).toBe("Dashboard");
      expect(Date.now() - off.at).toBeLessThan(60_000);
      expect(pausedUntil).toBeNull();
      await call("PUT", "/server/settings/update-check", {
        body: { enabled: false },
        auth: admin,
      });
      expect((await updateNotices()).off.at).toBe(off.at);
    });

    test("a pause stops checks and ends by itself", async () => {
      const res = await call("PUT", "/server/settings/update-check", {
        body: { pauseDays: 30 },
        auth: admin,
      });
      expect(res.json.enabled).toBe(false);
      expect(res.json.pausedUntil - Date.now()).toBeGreaterThan(
        29 * 86_400_000,
      );
      const before = pings.length;
      await db.send("DEL", ["update-check:lock"]);
      expect(await sendUpdateCheck({ force: true })).toBe(false);
      await call("PUT", "/server/settings/update-check", {
        body: { sidebar: true },
        auth: admin,
      });
      const saved = JSON.parse(await db.get("settings:update-check"));
      expect(saved.enabled).toBe(true);
      await db.set(
        "settings:update-check",
        JSON.stringify({ ...saved, pausedUntil: Date.now() - 1 }),
      );
      const n = await updateNotices();
      expect(n.enabled).toBe(true);
      expect(n.off).toBeNull();
      expect(await sendUpdateCheck()).toBe(true);
      expect(pings).toHaveLength(before + 1);
      await call("PUT", "/server/settings/update-check", {
        body: { enabled: false },
        auth: admin,
      });
      await db.send("DEL", ["update-check:lock"]);
    });

    test("impact counts what depends on this server only when asked", async () => {
      const plain = await call("GET", "/server/settings/update-check", {
        auth: admin,
      });
      expect(plain.json.impact).toBeUndefined();
      const res = await call("GET", "/server/settings/update-check?impact=1", {
        auth: admin,
      });
      expect(res.json.impact).toEqual({
        sites: 0,
        users: 0,
        logins: 0,
        solves: 0,
      });
    });

    test("impact counts sites, people, logins and solves", async () => {
      const events = await import("../src/events/index.js");
      const impact = async () =>
        (
          await call("GET", "/server/settings/update-check?impact=1", {
            auth: admin,
          })
        ).json.impact;
      await events.flush();
      const before = await impact();
      const login = (account, action = "login:succeeded") =>
        events.recordEvent({
          site_key: siteKey,
          type: "account",
          account: account.repeat(16),
          action,
          outcome: "pass",
        });
      login("a");
      login("a");
      login("b");
      login("c", "login:failed");
      events.recordEvent({
        site_key: siteKey,
        type: "redeem",
        outcome: "pass",
      });
      await events.flush();
      const after = await impact();
      expect(
        Object.fromEntries(
          Object.entries(after).map(([k, n]) => [k, n - before[k]]),
        ),
      ).toEqual({
        sites: 1,
        users: 2,
        logins: 3,
        solves: 1,
      });
    });

    test("turning it back on checks again right away", async () => {
      const before = pings.length;
      await call("PUT", "/server/settings/update-check", {
        body: { enabled: true },
        auth: admin,
      });
      for (let i = 0; i < 50 && pings.length === before; i++)
        await Bun.sleep(20);
      await Bun.sleep(50);
      expect(pings).toHaveLength(before + 1);
      expect((await updateNotices()).checkedAt).toBeGreaterThan(0);
    });

    test("CAP_UPDATE_CHECK=0 wins over the saved setting", async () => {
      await call("PUT", "/server/settings/update-check", {
        body: { enabled: true },
        auth: admin,
      });
      await Bun.sleep(50);
      const before = pings.length;
      process.env.CAP_UPDATE_CHECK = "0";
      await db.send("DEL", ["update-check:lock"]);
      expect(await sendUpdateCheck({ force: true })).toBe(false);
      const res = await call("GET", "/server/settings/update-check", {
        auth: admin,
      });
      expect(res.json.enabled).toBe(false);
      expect(res.json.lockedByEnv).toBe(true);
      expect(pings).toHaveLength(before);
      delete process.env.CAP_UPDATE_CHECK;
    });
  });
}
