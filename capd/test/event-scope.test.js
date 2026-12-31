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
  console.warn("[event-scope-test] redis not available:", e.message);
}

describe.skipIf(!redisAvailable)("events of a whole project", async () => {
  if (!redisAvailable) return;
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-event-scope-${process.pid}`;
  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { normalizeEvent } = await import("../src/events/schema.js");
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { exportRoutes, insightRoutes } = await import(
    "../src/insight-routes.js"
  );
  const { blockRoutes } = await import("../src/blocking-routes.js");
  const { bustScope } = await import("../src/account/scope.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(policyRoutes)
    .use(exportRoutes)
    .use(insightRoutes)
    .use(blockRoutes);

  const send = (method, path, { body, as } = {}) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(as && { Authorization: as }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      }),
    );
  const call = async (...args) => {
    const res = await send(...args);
    return { status: res.status, json: await res.json() };
  };

  const { json: login } = await call("POST", "/auth/login", {
    body: { admin_key: process.env.ADMIN_KEY },
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({ token: login.session_token, hash: login.hashed_token }),
  )}`;
  const project = `p${Date.now().toString(36)}`;
  const makeKey = async (name) => {
    const { json } = await call("POST", "/server/keys", {
      body: { level: "balanced", name },
      as: admin,
    });
    return json.siteKey;
  };
  const [ours, theirs, stranger] = [
    await makeKey("Ours"),
    await makeKey("Theirs"),
    await makeKey("Stranger"),
  ];
  for (const sk of [ours, theirs]) {
    await db.hmset(`key:${sk}`, ["project", project]);
    await db.sadd(`project:${project}:keys`, sk);
  }
  bustScope();

  const now = Date.now();
  const event = (id, site_key, more) =>
    normalizeEvent({
      id,
      ts: now - 60_000,
      site_key,
      type: "redeem",
      outcome: "pass",
      ip: "198.51.100.1",
      country: "US",
      flags: [],
      ...more,
    });
  await events
    .getStore()
    .insert([
      event("ours-1", ours, {}),
      event("ours-2", ours, { country: "DE", outcome: "block" }),
      event("theirs-1", theirs, { country: "FR", ip: "198.51.100.2" }),
      event("theirs-2", theirs, { country: "DE", flags: ["ua_mismatch"] }),
      event("stranger-1", stranger, { country: "BR" }),
    ]);

  const { json: limited } = await call("POST", "/server/settings/apikeys", {
    body: { name: "ours only", siteKeys: [ours] },
    as: admin,
  });
  const bot = `Bot ${limited.apiKey}`;
  const base = `/server/keys/${ours}`;
  const span = `from=${now - 3_600_000}&to=${now + 60_000}`;
  const tree = (node) => `tree=${encodeURIComponent(JSON.stringify(node))}`;
  const ids = (json) => json.events.map((e) => e.id).sort();

  afterAll(async () => {
    for (const sk of [ours, theirs, stranger])
      await call("DELETE", `/server/keys/${sk}`, { as: admin });
    await call(
      "DELETE",
      `/server/settings/apikeys/${limited.apiKey.split("_")[0]}`,
      { as: admin },
    );
    await db.del(`project:${project}:keys`, `session:${login.hashed_token}`);
    await db.srem("sessions", login.hashed_token);
  });

  test("one key by default, every key of the project with keys=all", async () => {
    const one = await call("GET", `${base}/events?${span}`, { as: admin });
    expect(ids(one.json)).toEqual(["ours-1", "ours-2"]);
    const all = await call("GET", `${base}/events?${span}&keys=all`, {
      as: admin,
    });
    expect(ids(all.json)).toEqual(["ours-1", "ours-2", "theirs-1", "theirs-2"]);
    expect(all.json.events.map((e) => e.site_key)).toContain(theirs);
  });

  test("a key limited to one site key never sees the others", async () => {
    const list = await call(
      "GET",
      `${base}/events?${span}&keys=all&lists=true`,
      { as: bot },
    );
    expect(ids(list.json)).toEqual(["ours-1", "ours-2"]);

    const chart = await call("GET", `${base}/analytics?${span}&keys=all`, {
      as: bot,
    });
    expect(chart.json.summary.total).toBe(2);

    const top = await call(
      "GET",
      `${base}/analytics/top?${span}&keys=all&dims=country`,
      { as: bot },
    );
    expect(top.json.country.map((r) => r.value).sort()).toEqual(["DE", "US"]);

    const hours = await call(
      "GET",
      `${base}/analytics/insights?${span}&keys=all&only=hours`,
      { as: bot },
    );
    expect(hours.json.hours.reduce((a, h) => a + h.n, 0)).toBe(2);

    const found = await call("GET", `${base}/events/theirs-1?keys=all`, {
      as: bot,
    });
    expect(found.status).toBe(404);

    const file = await send(
      "GET",
      `${base}/events/export?${span}&keys=all&format=csv`,
      { as: bot },
    );
    const csv = await file.text();
    expect(csv).toContain("ours-1");
    expect(csv).not.toContain("theirs");
    expect(csv).not.toContain(theirs);

    const grouped = await call("POST", `${base}/explore`, {
      as: bot,
      body: {
        range: { from: now - 3_600_000, to: now + 60_000 },
        groupBy: "country",
        filters: { field: "site_key", op: "eq", value: theirs },
      },
    });
    expect(grouped.json.totals.events).toBe(0);

    const refused = await call("GET", `/server/keys/${theirs}/events?${span}`, {
      as: bot,
    });
    expect(refused.status).toBe(403);
  });

  test("the whole project reaches every route for a full key", async () => {
    const chart = await call("GET", `${base}/analytics?${span}&keys=all`, {
      as: admin,
    });
    expect(chart.json.summary.total).toBe(4);
    const found = await call("GET", `${base}/events/theirs-1?keys=all`, {
      as: admin,
    });
    expect(found.json.event.id).toBe("theirs-1");
    const file = await send(
      "GET",
      `${base}/events/export?${span}&keys=all&format=csv`,
      { as: admin },
    );
    const csv = await file.text();
    expect(csv.split("\n")[0]).toStartWith("site_key,time,id");
    expect(csv).toContain("theirs-1");
    expect(csv).not.toContain("stranger-1");
    const plain = await send(
      "GET",
      `${base}/events/export?${span}&format=csv`,
      { as: admin },
    );
    expect((await plain.text()).split("\n")[0]).toStartWith("time,id");
  });

  test("a tree narrows the list, chart, top values and export on top of f", async () => {
    const either = tree({
      $or: [
        { field: "country", op: "eq", value: "FR" },
        { field: "outcome", op: "eq", value: "flagged" },
      ],
    });
    const at = `${span}&keys=all&${either}`;
    const list = await call("GET", `${base}/events?${at}`, { as: admin });
    expect(ids(list.json)).toEqual(["theirs-1", "theirs-2"]);
    const both = await call("GET", `${base}/events?${at}&f=country:DE`, {
      as: admin,
    });
    expect(ids(both.json)).toEqual(["theirs-2"]);
    const chart = await call("GET", `${base}/analytics?${at}`, { as: admin });
    expect(chart.json.summary.total).toBe(2);
    const top = await call("GET", `${base}/analytics/top?${at}&dims=country`, {
      as: admin,
    });
    expect(top.json.country.map((r) => r.value).sort()).toEqual(["DE", "FR"]);
    const file = await send(
      "GET",
      `${base}/events/export?${at}&format=ndjson`,
      { as: admin },
    );
    expect((await file.text()).trim().split("\n")).toHaveLength(2);
    const not = await call(
      "GET",
      `${base}/events?${span}&${tree({ $not: { field: "country", op: "starts", value: "U" } })}`,
      { as: admin },
    );
    expect(ids(not.json)).toEqual(["ours-2"]);
  });

  test("a tree that can't be read or used is refused", async () => {
    const bad = await call("GET", `${base}/events?${span}&tree=nope`, {
      as: admin,
    });
    expect(bad.status).toBe(400);
    const unknown = await call(
      "GET",
      `${base}/analytics?${span}&${tree({ field: "nope", op: "eq", value: 1 })}`,
      { as: admin },
    );
    expect(unknown.status).toBe(400);
    const listed = tree({
      $and: [{ field: "list", op: "on", value: "blk_x" }],
    });
    for (const path of [
      "events",
      "analytics",
      "analytics/top",
      "analytics/insights",
      "events/export",
    ]) {
      const res = await send("GET", `${base}/${path}?${span}&${listed}`, {
        as: bot,
      });
      expect(res.status).toBe(403);
    }
  });

  test("lists on an event only go to someone who can read them", async () => {
    await call("POST", `${base}/block-ip`, {
      as: admin,
      body: { ip: "198.51.100.1" },
    });
    const path = `${base}/events?${span}&lists=true`;
    const full = await call("GET", path, { as: admin });
    expect(full.json.events[0].lists.length).toBeGreaterThan(0);
    const some = await call("GET", path, { as: bot });
    expect(some.json.events[0].lists ?? []).toEqual([]);
    const rows = await call("POST", `${base}/explore`, {
      as: bot,
      body: { range: { from: now - 3_600_000, to: now + 60_000 } },
    });
    expect(rows.json.rows[0].lists ?? []).toEqual([]);
  });

  test("saved view counts keep to the readable keys and the view's own scope", async () => {
    const saved = await call("PUT", `${base}/explore/views`, {
      as: admin,
      body: {
        views: [
          { id: "old", name: "Old", filters: null, range: "24h" },
          { id: "one", name: "One", range: "24h", keys: "this" },
          {
            id: "ip",
            name: "IP",
            range: "24h",
            keys: "all",
            q: "198.51.100.2",
          },
        ],
      },
    });
    expect(saved.json.success).toBe(true);
    const counts = async (as) =>
      (
        await call("GET", `${base}/explore/views?counts=true`, { as })
      ).json.views.map((v) => v.count);
    expect(await counts(admin)).toEqual([4, 2, 1]);
    expect(await counts(bot)).toEqual([2, 2, 0]);
  });
});
