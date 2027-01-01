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
  test.skip(`account entities skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-entities-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-entities-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { exportRoutes } = await import("../src/insight-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(policyRoutes)
    .use(exportRoutes);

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

  const send = async (method, path, body) => {
    const res = await app.handle(
      new Request(`http://localhost/server${path}`, {
        method,
        headers: { Authorization: admin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    return res.json();
  };

  const res = await app.handle(
    new Request("http://localhost/server/keys", {
      method: "POST",
      headers: { Authorization: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ level: "balanced", name: "Entities" }),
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
  const OLD = "3".repeat(16);
  const SHARED = "a".repeat(16);
  const CLEAN = "b".repeat(16);
  const HOUR = 3_600_000;
  const now = Date.now();

  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      ip: "192.0.2.1",
      country: "PT",
      city: "Lisbon",
      asn: 3243,
      asn_org: "MEO",
      browser: "Firefox",
      os: "macOS",
      ...fields,
    });

  ev({
    account: OLD,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    ts: now - 20 * 24 * HOUR,
  });
  ev({
    account: OLD,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    risk_ato: 10,
    ts: now - 3 * HOUR,
  });
  ev({
    account: ONE,
    action: "login:attempt",
    outcome: "challenge",
    fp: SHARED,
    risk_ato: 88,
    score: 0.4,
    flags: ["signal:new_device", "signal:datacenter_ip"],
    ts: now - 2 * HOUR,
  });
  ev({
    account: ONE,
    action: "login:attempt",
    outcome: "pass",
    fp: SHARED,
    ip: "198.51.100.9",
    country: "ES",
    city: "Madrid",
    flags: ["signal:new_device"],
    ts: now - HOUR,
  });
  ev({
    account: TWO,
    action: "login:failed:bad_password",
    outcome: "block",
    fp: SHARED,
    risk_abuse: 40,
    ts: now - HOUR / 2,
  });
  ev({
    account: TWO,
    action: "login:attempt",
    outcome: "pass",
    fp: SHARED,
    ip: "203.0.113.7",
    asn: 64500,
    asn_org: "AS64500",
    ts: now - 5 * HOUR,
  });
  ev({
    account: OLD,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    ip: "203.0.113.8",
    asn: 64500,
    asn_org: "Example Net",
    ts: now - 21 * 24 * HOUR,
  });
  ev({
    account: OLD,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    country: "FR",
    city: "Paris",
    ts: now - 2.5 * HOUR,
  });
  ev({
    account: OLD,
    action: "login:attempt",
    outcome: "pass",
    fp: CLEAN,
    country: "US",
    city: "",
    ts: now - 1.5 * HOUR,
  });
  await events.flush();
  await db.send("SET", [`acl:${siteKey}:${ONE}`, "one@example.com"]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  describe("entity directory", () => {
    test("lists users with their latest state, signals and preset counts", async () => {
      const r = await call(`/keys/${siteKey}/entities/user?range=24h`);
      expect(r.status).toBe(200);
      expect(r.json.total).toBe(3);
      expect(r.json.counts).toEqual({
        all: 3,
        risky: 1,
        new: 2,
        challenged: 1,
        denied: 1,
        failed: 1,
      });
      const one = r.json.rows.find((row) => row.v === ONE);
      expect(one.scores).toEqual({ ato: 88, abuse: null, bot: 40 });
      expect(one.latest).toMatchObject({
        country: "ES",
        city: "Madrid",
        ip: "198.51.100.9",
        fp: SHARED,
      });
      expect(one.signals).toEqual(["datacenter_ip", "new_device"]);
      expect(one.outcomes).toEqual({ pass: 1, challenge: 1, block: 0 });
      expect(r.json.labels[ONE]).toBe("one@example.com");
    });

    test("narrows by preset and sorts by risk", async () => {
      const risky = await call(
        `/keys/${siteKey}/entities/user?range=24h&preset=risky`,
      );
      expect(risky.json.rows.map((row) => row.v)).toEqual([ONE]);
      const fresh = await call(
        `/keys/${siteKey}/entities/user?range=24h&preset=new`,
      );
      expect(fresh.json.rows.map((row) => row.v).sort()).toEqual([ONE, TWO]);
      const sorted = await call(
        `/keys/${siteKey}/entities/user?range=24h&sort=risk`,
      );
      expect(sorted.json.rows[0].v).toBe(ONE);
      const abuse = await call(
        `/keys/${siteKey}/entities/user?range=24h&sort=abuse`,
      );
      expect(abuse.json.rows.map((row) => row.v)).toEqual([TWO, ONE, OLD]);
    });

    test("lists devices with the users on them", async () => {
      const r = await call(`/keys/${siteKey}/entities/device?range=24h`);
      const shared = r.json.rows.find((row) => row.v === SHARED);
      expect(shared.users).toBe(2);
      expect(shared.people.sort()).toEqual([ONE, TWO]);
      expect(shared.latest.browser).toBe("Firefox");
    });

    test("searches users by label and IPs by prefix", async () => {
      const users = await call(
        `/keys/${siteKey}/entities/user?range=24h&search=one@`,
      );
      expect(users.json.rows.map((row) => row.v)).toEqual([ONE]);
      const found = async (search) =>
        (
          await call(
            `/keys/${siteKey}/entities/user?range=24h&search=${search}`,
          )
        ).json.total;
      expect(await found(".com")).toBe(1);
      expect(await found(".co")).toBe(0);
      expect(await found("@example")).toBe(1);
      const ips = await call(
        `/keys/${siteKey}/entities/ip?range=24h&search=198.51`,
      );
      expect(ips.json.rows.map((row) => row.v)).toEqual(["198.51.100.9"]);
    });

    test("finds a device by its name", async () => {
      const { pawName } = await import("../src/policy/pawname.js");
      const r = await call(
        `/keys/${siteKey}/entities/device?range=24h&search=${encodeURIComponent(pawName(SHARED).toUpperCase())}`,
      );
      expect(r.json.rows.map((row) => row.v)).toEqual([SHARED]);
      const prefix = await call(
        `/keys/${siteKey}/entities/device?range=24h&search=bbbb`,
      );
      expect(prefix.json.rows.map((row) => row.v)).toEqual([CLEAN]);
    });

    test("keeps the latest location from one event", async () => {
      const r = await call(`/keys/${siteKey}/entities/user?range=24h`);
      const old = r.json.rows.find((row) => row.v === OLD);
      expect(old.latest.country).toBe("US");
      expect(old.latest.city).toBeNull();
    });

    test("names a network that only has an AS number", async () => {
      const r = await call(`/keys/${siteKey}/entities/ip?range=24h`);
      const row = r.json.rows.find((x) => x.v === "203.0.113.7");
      expect(row.latest).toMatchObject({ asn: 64500, org: "Example Net" });
    });

    test("filters by list and counts list entries", async () => {
      const created = await send("POST", "/lists", {
        name: "Watched users",
        project: siteKey,
        items: [
          { kind: "account", value: ONE },
          { kind: "ip", value: "198.51.100.9" },
          { kind: "country", value: "PT" },
        ],
      });
      const listed = await call(
        `/keys/${siteKey}/entities/user?range=24h&list=${created.id}`,
      );
      expect(listed.json.rows.map((row) => row.v)).toEqual([ONE]);
      expect(listed.json.counts.all).toBe(1);
      expect(listed.json.rows[0].lists).toEqual([
        { id: created.id, name: "Watched users" },
      ]);
      const unlisted = await call(
        `/keys/${siteKey}/entities/user?range=24h&list=none`,
      );
      expect(unlisted.json.rows.map((row) => row.v).sort()).toEqual(
        [TWO, OLD].sort(),
      );
      const search = await call(
        `/keys/${siteKey}/entities/user?range=24h&list=${created.id}&search=one@`,
      );
      expect(search.json.rows.map((row) => row.v)).toEqual([ONE]);
      const ips = await call(
        `/keys/${siteKey}/entities/ip?range=24h&list=${created.id}`,
      );
      expect(ips.json.rows.map((row) => row.v)).toEqual(["198.51.100.9"]);
      await send("POST", "/lists", {
        name: "Countries only",
        project: siteKey,
        items: [{ kind: "country", value: "PT" }],
      });
      const counts = await call(`/keys/${siteKey}/entity-lists`);
      expect(counts.json).toEqual([
        {
          id: created.id,
          name: "Watched users",
          kind: "user",
          count: 2,
          counts: { user: 1, device: 0, ip: 1 },
        },
      ]);
      await send("DELETE", `/lists/${created.id}/items`, {
        items: [{ kind: "account", value: ONE }],
      });
      const after = await call(
        `/keys/${siteKey}/entities/user?range=24h&list=${created.id}`,
      );
      expect(after.json.rows).toEqual([]);
    });

    test("exports the directory as CSV", async () => {
      const res = await app.handle(
        new Request(
          `http://localhost/server/keys/${siteKey}/entities/user/export?range=24h&sort=risk`,
          { headers: { Authorization: admin } },
        ),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
      const [head, first, ...rest] = (await res.text()).trim().split("\n");
      expect(head.startsWith("id,label,takeover,abuse,bot,events")).toBe(true);
      expect(first.startsWith(`${ONE},one@example.com,88,`)).toBe(true);
      expect(rest).toHaveLength(2);
      const ips = await app.handle(
        new Request(
          `http://localhost/server/keys/${siteKey}/entities/ip/export?range=24h`,
          { headers: { Authorization: admin } },
        ),
      );
      expect((await ips.text()).split("\n")[0].includes(",label,")).toBe(false);
    });

    test("risk sort ranks by the highest of the three scores", async () => {
      const BOT = "c".repeat(16);
      const MIXED = "d".repeat(16);
      ev({
        account: BOT,
        action: "login:attempt",
        outcome: "pass",
        score: 0.3,
        ts: now - HOUR,
      });
      ev({
        account: MIXED,
        action: "login:attempt",
        outcome: "pass",
        risk_ato: 3,
        score: 0.9,
        ts: now - HOUR,
      });
      await events.flush();
      const r = await call(
        `/keys/${siteKey}/entities/user?range=24h&sort=risk`,
      );
      const order = r.json.rows.map((x) => x.v);
      expect(order.indexOf(MIXED)).toBeLessThan(order.indexOf(BOT));
      const risky = await call(
        `/keys/${siteKey}/entities/user?range=24h&preset=risky`,
      );
      expect(risky.json.rows.map((x) => x.v)).toContain(MIXED);
      expect(order.indexOf(BOT)).toBeGreaterThan(order.indexOf(TWO));
    });
  });
}
