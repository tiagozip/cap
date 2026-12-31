import { afterAll, expect, test } from "bun:test";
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
  test.skip(`user groups skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `user-groups-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-user-groups-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { clusterRoutes } = await import("../src/cluster-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(policyRoutes)
    .use(clusterRoutes);

  const call = async (method, path, authorization, body) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(authorization && { Authorization: authorization }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };

  const { json: session } = await call("POST", "/auth/login", null, {
    admin_key: process.env.ADMIN_KEY,
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: session.session_token,
      hash: session.hashed_token,
    }),
  )}`;
  const { json: key } = await call("POST", "/server/keys", admin, {
    level: "balanced",
    name: "Groups",
  });
  const sk = key.siteKey;
  await call("PUT", `/server/keys/${sk}/config`, admin, {
    account: { enabled: true },
  });
  const HOUR = 3_600_000;
  const now = Date.now();
  const hash = (n) => n.toString(16).padStart(16, "0");
  const SEEN = [
    [1, "DE", 3320, "Deutsche Telekom", "Firefox"],
    [1, "FR", 3215, "Orange", "Chrome"],
    [2, "DE", 3320, "Deutsche Telekom", "Chrome", "block"],
    [3, "DE", 24940, "AS24940", "Chrome"],
    [4, "US", 7922, "Comcast", "Firefox"],
  ];
  for (const [
    i,
    [n, country, asn, org, browser, outcome = "pass"],
  ] of SEEN.entries())
    events.recordEvent({
      site_key: sk,
      type: "account",
      account: hash(n),
      action: "login:succeeded",
      outcome,
      country,
      asn,
      asn_org: org,
      browser,
      os: "Linux",
      ip: `203.0.113.${i + 1}`,
      ts: now - (i + 1) * HOUR,
    });
  await events.flush();
  await events.flush();

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  const groups = async (query) =>
    (await call("GET", `/server/keys/${sk}/user-groups?${query}`, admin)).json;
  const users = async (query) =>
    (
      await call("GET", `/server/keys/${sk}/entities/user?${query}`, admin)
    ).json.rows
      .map((r) => Number.parseInt(r.v, 16))
      .sort();

  test("counts users per country with a trend", async () => {
    const { total, rows } = await groups("by=country");
    expect(total).toBe(3);
    expect(rows[0]).toMatchObject({
      value: "DE",
      name: "Germany",
      users: 3,
      logins: 3,
      blocked: 1,
      last: now - HOUR,
    });
    expect(Math.max(...rows[0].trend)).toBeGreaterThan(0);
    expect(rows[0].trend.length).toBeGreaterThanOrEqual(24);
  });

  test("groups by network, browser and system, and searches", async () => {
    const { rows } = await groups("by=network");
    expect(rows[0]).toMatchObject({ value: "3320", users: 2 });
    expect((await groups("by=network&search=as7922")).rows[0].name).toBe(
      "Comcast",
    );
    expect((await groups("by=country&search=germ")).total).toBe(1);
    expect((await groups("by=browser")).rows.map((r) => r.value)).toEqual([
      "Chrome",
      "Firefox",
    ]);
    expect((await groups("by=os")).rows[0].users).toBe(4);
    expect((await groups("by=country&f=browser:Firefox")).total).toBe(2);
  });

  test("filters users by what one of their events has", async () => {
    expect(await users("f=country:DE")).toEqual([1, 2, 3]);
    expect(await users("f=country:DE&f=browser:Firefox")).toEqual([1]);
    expect(await users("f=country:FR&f=browser:Firefox")).toEqual([]);
    expect(await users("f=country:US&f=country:FR")).toEqual([1, 4]);
    expect(await users("f=-country:FR")).toEqual([2, 3, 4]);
    expect(await users("f=asn:24940&preset=new")).toEqual([3]);
  });
}
