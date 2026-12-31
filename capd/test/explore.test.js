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
  test.skip(`explore skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `explore-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-explore-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { insightRoutes } = await import("../src/insight-routes.js");
  const { queryRoutes } = await import("../src/query-routes.js");
  const { queryHash } = await import("../src/events/query-engine.js");
  const lists = await import("../src/policy/lists.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(insightRoutes)
    .use(queryRoutes);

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
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const created = await call("POST", "/keys", {
    level: "balanced",
    name: "Explore",
  });
  const { siteKey } = created.json;
  const other = (
    await call("POST", "/keys", { level: "balanced", name: "Other" })
  ).json.siteKey;

  const A = "a".repeat(16);
  const B = "b".repeat(16);
  const C = "c".repeat(16);
  const now = Date.now();
  const ev = (fields) =>
    events.recordEvent({
      site_key: siteKey,
      type: "account",
      outcome: "pass",
      ip: "198.51.100.1",
      country: "PT",
      city: "Lisbon",
      asn: 64500,
      asn_org: "Home ISP",
      browser: "Firefox",
      os: "macOS",
      fp: "1111111111111111",
      ts: now - 60_000,
      ...fields,
    });

  ev({
    account: A,
    action: "login:succeeded",
    flags: ["method:passkey"],
    score: 0.1,
  });
  ev({ account: A, action: "login:attempt", score: 0.2, ts: now - 61_000 });
  ev({
    account: B,
    action: "login:failed:bad_password",
    ip: "203.0.113.9",
    country: "NL",
    origin: "eu.shop.example:8443",
    lang: "pt-BR",
    city: "Amsterdam",
    asn: 64501,
    asn_org: "Bad Hosting",
    browser: "Chrome",
    os: "Linux",
    fp: "2222222222222222",
    outcome: "challenge",
    flags: [
      "signal:new_device",
      "signal:datacenter_ip",
      "account:site_stuffing",
    ],
    score: 0.94,
    ts: now - 120_000,
  });
  ev({
    account: C,
    action: "login:failed:bad_password",
    ip: "203.0.113.9",
    country: "NL",
    origin: "eu.shop.example:8443",
    lang: "pt-BR",
    city: "Amsterdam",
    asn: 64501,
    asn_org: "Bad Hosting",
    browser: "Chrome",
    os: "Linux",
    fp: "2222222222222222",
    outcome: "block",
    rule: "r_stuffing",
    flags: ["signal:new_device"],
    score: 0.75,
    ts: now - 180_000,
  });
  ev({
    type: "redeem",
    account: "",
    action: "",
    ip: "192.0.2.7",
    country: "US",
    city: "",
    asn_org: "Cloud Corp",
    browser: "Safari",
    os: "iOS",
    fp: "3333333333333333",
    score: null,
    ts: now - 3 * 86_400_000,
  });
  events.recordEvent({
    site_key: other,
    type: "account",
    account: A,
    action: "login:succeeded",
    ip: "198.51.100.1",
    ts: now - 60_000,
  });
  await events.flush();

  const listId = await lists.createList({
    name: "Bad networks",
    project: siteKey,
  });
  await lists.addItems(listId, [{ kind: "ip", value: "203.0.113.9" }]);

  afterAll(async () => {
    await lists.deleteList(listId);
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  const explore = (body) => call("POST", `/keys/${siteKey}/explore`, body);
  const leaf = (field, op, value) => ({ field, op, value });
  const count = async (filters, range = "24h") => {
    const r = await explore({ range, filters, chart: false });
    expect(r.status).toBe(200);
    return r.json.totals.events;
  };

  describe("explore", () => {
    test("returns totals, rows and a filled series", async () => {
      const r = await explore({ range: "24h" });
      expect(r.status).toBe(200);
      expect(r.json.totals).toEqual({
        events: 4,
        users: 3,
        devices: 2,
        ips: 2,
        countries: 2,
      });
      expect(r.json.rows).toHaveLength(4);
      expect(r.json.rows[0].account).toBe(A);
      expect(r.json.rows[0].action).toBe("login:succeeded");
      expect(r.json.series.bucket).toBe(15 * 60_000);
      expect(r.json.series.points.length).toBeGreaterThan(90);
      expect(r.json.series.points.reduce((a, p) => a + p.n, 0)).toBe(4);
      const week = await explore({ range: "7d", chart: false });
      expect(week.json.totals.events).toBe(5);
      expect(week.json.series).toBeNull();
    });

    test("pages raw events", async () => {
      const first = await explore({ range: "7d", pageSize: 2, chart: false });
      const second = await explore({
        range: "7d",
        pageSize: 2,
        page: 2,
        chart: false,
      });
      expect(first.json.rows).toHaveLength(2);
      expect(first.json.total).toBe(5);
      expect(second.json.rows).toHaveLength(1);
      expect(second.json.rows[0].type).toBe("redeem");
    });

    test("handles every operator", async () => {
      expect(await count(leaf("country", "eq", "NL"))).toBe(2);
      expect(await count(leaf("country", "neq", "NL"))).toBe(2);
      expect(await count(leaf("account", "in", [A, B]))).toBe(3);
      expect(await count(leaf("account", "nin", [A]))).toBe(2);
      expect(await count(leaf("asn_org", "contains", "hosting"))).toBe(2);
      expect(await count(leaf("asn_org", "ncontains", "hosting"))).toBe(2);
      expect(await count(leaf("action", "starts", "login:failed"))).toBe(2);
      expect(await count(leaf("action", "ends", "succeeded"))).toBe(1);
      expect(
        await count(leaf("action", "regex", "^login:(attempt|succ)")),
      ).toBe(2);
      expect(await count(leaf("rule", "exists", true))).toBe(1);
      expect(await count(leaf("rule", "exists", false))).toBe(3);
      expect(await count(leaf("score", "gt", 50))).toBe(2);
      expect(await count(leaf("score", "lt", 15))).toBe(1);
      expect(await count(leaf("score", "between", [20, 75]))).toBe(2);
      expect(await count(leaf("score", "eq", 94))).toBe(1);
      expect(await count(leaf("asn", "eq", 64501))).toBe(2);
      expect(await count(leaf("flag", "eq", "method:passkey"))).toBe(1);
      expect(await count(leaf("flag", "starts", "account:"))).toBe(1);
      expect(await count(leaf("signal", "eq", "new_device"))).toBe(2);
      expect(await count(leaf("signal", "nin", ["new_device"]))).toBe(2);
      expect(await count(leaf("signal", "contains", "data"))).toBe(1);
      expect(await count(leaf("signal", "exists", true))).toBe(2);
      expect(await count(leaf("score", "exists", true), "7d")).toBe(4);
    });

    test("combines groups and skips switched off filters", async () => {
      expect(
        await count({
          $or: [
            leaf("country", "eq", "PT"),
            {
              $and: [
                leaf("country", "eq", "NL"),
                leaf("outcome", "eq", "block"),
              ],
            },
          ],
        }),
      ).toBe(3);
      expect(
        await count({
          $and: [
            leaf("country", "eq", "NL"),
            { ...leaf("outcome", "eq", "block"), off: true },
          ],
        }),
      ).toBe(2);
      expect(
        await count({ $and: [leaf("country", "eq", "NL")], off: true }),
      ).toBe(4);
    });

    test("never runs values as SQL", async () => {
      expect(await count(leaf("country", "eq", "' OR 1=1 --"))).toBe(0);
      expect(await count(leaf("asn_org", "contains", "%"))).toBe(0);
      expect(await count(leaf("action", "regex", "' OR 'a'='a"))).toBe(0);
      const field = await explore({
        filters: leaf("site_key = site_key OR 1", "eq", "x"),
      });
      expect(field.status).toBe(400);
      const op = await explore({ filters: leaf("country", "gt", "NL") });
      expect(op.status).toBe(400);
      const regex = await explore({ filters: leaf("ip", "regex", "(") });
      expect(regex.status).toBe(400);
      const group = await explore({ groupBy: "site_key" });
      expect(group.status).toBeGreaterThanOrEqual(400);
      const split = await explore({ split: { field: "site_key; DROP" } });
      expect(split.status).toBe(400);
    });

    test("stays inside the key", async () => {
      const r = await explore({ filters: leaf("account", "eq", A) });
      expect(r.json.totals.events).toBe(2);
    });

    test("groups by account", async () => {
      const r = await explore({ range: "24h", groupBy: "account" });
      expect(r.status).toBe(200);
      expect(r.json.total).toBe(3);
      const a = r.json.rows.find((x) => x.value === A);
      expect(a).toMatchObject({
        events: 2,
        users: 1,
        devices: 1,
        ips: 1,
        outcome: "pass",
        country: "PT",
      });
      expect(a.last).toBe(now - 60_000);
      expect(a.scores.bot).toBe(10);
      expect(r.json.rows[0].value).toBe(A);
      const c = r.json.rows.find((x) => x.value === C);
      expect(c.outcome).toBe("block");
      expect(c.scores.bot).toBe(75);
    });

    test("groups by ip and asn with labels", async () => {
      const ip = await explore({ groupBy: "ip", sort: "users" });
      expect(ip.json.rows[0]).toMatchObject({
        value: "203.0.113.9",
        users: 2,
        country: "NL",
        label: "Bad Hosting",
      });
      const asn = await explore({ groupBy: "asn" });
      expect(asn.json.rows.map((x) => x.value).sort()).toEqual([64500, 64501]);
      const fp = await explore({ groupBy: "fp" });
      expect(
        fp.json.rows.find((x) => x.value === "2222222222222222"),
      ).toMatchObject({ browser: "Chrome", os: "Linux", users: 2 });
      const country = await explore({
        groupBy: "country",
        filters: leaf("country", "eq", "PT"),
      });
      expect(country.json.total).toBe(1);
    });

    test("splits the chart by the top values", async () => {
      const r = await explore({ split: { field: "country", limit: 1 } });
      expect(r.json.series.keys).toHaveLength(1);
      const sum = (k) =>
        r.json.series.points.reduce((a, p) => a + (p.parts[k] ?? 0), 0);
      expect(sum(r.json.series.keys[0])).toBe(2);
      expect(r.json.series.points.reduce((a, p) => a + p.other, 0)).toBe(2);
      const sig = await explore({ split: { field: "signal", limit: 5 } });
      expect(sig.json.series.keys.sort()).toEqual([
        "signal:datacenter_ip",
        "signal:new_device",
      ]);
      const asn = await explore({ split: { field: "asn", limit: 5 } });
      expect(asn.json.series.keys.sort()).toEqual([64500, 64501]);
    });

    test("filters by website and language entries", async () => {
      const id = await lists.createList({ name: "Sites", project: siteKey });
      try {
        await lists.addItems(id, [{ kind: "origin", value: "shop.example" }]);
        expect(await count(leaf("list", "on", id))).toBe(2);
        await lists.removeItems(id, [
          { kind: "origin", value: "shop.example" },
        ]);
        await lists.addItems(id, [{ kind: "lang", value: "pt" }]);
        expect(await count(leaf("list", "on", id))).toBe(2);
        const r = await explore({ filters: leaf("country", "eq", "NL") });
        expect(r.json.rows.every((x) => x.lists.some((l) => l.id === id))).toBe(
          true,
        );
      } finally {
        await lists.deleteList(id);
      }
    });

    test("attaches list membership to raw events", async () => {
      const r = await explore({ filters: leaf("country", "eq", "NL") });
      expect(
        r.json.rows.every((x) => x.lists[0]?.name === "Bad networks"),
      ).toBe(true);
      const pt = await explore({ filters: leaf("country", "eq", "PT") });
      expect(pt.json.rows.every((x) => x.lists.length === 0)).toBe(true);
    });

    test("filters by list membership", async () => {
      expect(await count(leaf("list", "on", listId))).toBe(2);
      expect(await count(leaf("list", "noton", listId))).toBe(2);
      const people = await lists.createList({
        name: "Watched people",
        project: siteKey,
      });
      await lists.addItems(people, [
        { kind: "account", value: A },
        { kind: "org", value: "Cloud Corp" },
        { kind: "cidr", value: "10.0.0.0/8" },
      ]);
      try {
        expect(await count(leaf("list", "on", people), "7d")).toBe(3);
        expect(
          await count(
            {
              $or: [leaf("list", "on", people), leaf("list", "on", listId)],
            },
            "7d",
          ),
        ).toBe(5);
        const views = await call("PUT", `/keys/${siteKey}/explore/views`, {
          views: [
            {
              id: "w",
              name: "Watched",
              filters: leaf("list", "on", people),
              range: "7d",
            },
          ],
        });
        expect(views.status).toBe(200);
        const got = await call(
          "GET",
          `/keys/${siteKey}/explore/views?counts=true`,
        );
        expect(got.json.views[0].count).toBe(3);
      } finally {
        await lists.deleteList(people);
      }
      const missing = await explore({ filters: leaf("list", "on", "l_nope") });
      expect(missing.status).toBe(400);
      const sql = await explore({
        filters: leaf("list", "on", "' OR 1=1 --"),
      });
      expect(sql.status).toBe(400);
      const otherKey = await explore({
        filters: leaf("list", "on", lists.keyBlocklistId(other)),
      });
      expect(otherKey.status).toBe(400);
      const op = await explore({ filters: leaf("list", "eq", listId) });
      expect(op.status).toBe(400);
    });

    test("ranks the top values", async () => {
      const split = await explore({
        chart: "top",
        split: { field: "country", limit: 3 },
      });
      expect(split.status).toBe(200);
      expect(split.json.series).toBeNull();
      expect(split.json.chart).toEqual({
        kind: "top",
        field: "country",
        rows: [
          { value: "NL", n: 2 },
          { value: "PT", n: 2 },
        ],
        other: 0,
      });
      const grouped = await explore({ chart: "top", groupBy: "account" });
      expect(grouped.json.chart.field).toBe("account");
      expect(grouped.json.chart.rows[0]).toEqual({ value: A, n: 2 });
      const plain = await explore({ chart: "top" });
      expect(plain.json.chart.field).toBe("action");
      expect(plain.json.chart.rows[0]).toEqual({
        value: "login:failed:bad_password",
        n: 2,
      });
      const asn = await explore({ chart: "top", split: { field: "asn" } });
      expect(asn.json.chart.rows[0]).toMatchObject({
        value: 64500,
        label: "Home ISP",
      });
      const sig = await explore({ chart: "top", split: { field: "signal" } });
      expect(sig.json.chart.rows).toEqual([
        { value: "signal:new_device", n: 2 },
        { value: "signal:datacenter_ip", n: 1 },
      ]);
    });

    test("counts events per country", async () => {
      const r = await explore({
        chart: "geo",
        range: "7d",
        filters: leaf("list", "noton", listId),
      });
      expect(r.status).toBe(200);
      expect(r.json.chart.kind).toBe("geo");
      expect(r.json.chart.countries).toEqual([
        { v: "PT", n: 2 },
        { v: "US", n: 1 },
      ]);
    });

    test("folds events into a weekly heatmap", async () => {
      const r = await explore({ chart: "heatmap", tz: "Asia/Tokyo" });
      expect(r.status).toBe(200);
      expect(r.json.series).toBeNull();
      expect(r.json.chart.tz).toBe("Asia/Tokyo");
      expect(r.json.chart.cells).toHaveLength(168);
      expect(r.json.chart.cells.reduce((a, n) => a + n, 0)).toBe(4);
      const at = new Date(now - 60_000);
      const tokyo = new Date(at.getTime() + 9 * 3_600_000);
      const cell = ((tokyo.getUTCDay() + 6) % 7) * 24 + tokyo.getUTCHours();
      expect(r.json.chart.cells[cell]).toBeGreaterThanOrEqual(1);
      const utc = await explore({ chart: "heatmap" });
      expect(utc.json.chart.tz).toBe("UTC");
      const bad = await explore({ chart: "heatmap", tz: "Mars/Olympus" });
      expect(bad.status).toBe(400);
      const unknown = await explore({ chart: "pie" });
      expect(unknown.status).toBeGreaterThanOrEqual(400);
    });

    test("lists the schema", async () => {
      const r = await call("GET", `/keys/${siteKey}/explore/schema`);
      expect(r.status).toBe(200);
      const byId = Object.fromEntries(r.json.fields.map((f) => [f.id, f]));
      expect(byId.outcome.values).toContain("block");
      expect(byId.signal.values).toContain("impossible_travel");
      expect(byId.score.type).toBe("number");
      expect(byId.country.ops).toContain("regex");
      expect(byId.account.groupable).toBe(true);
      expect(r.json.groups).toContain("rule");
      expect(byId.list.ops).toEqual(["on", "noton"]);
      expect(byId.list.values).toContain(listId);
      expect(byId.list.labels[listId]).toBe("Bad networks");
    });

    test("saves views with counts", async () => {
      const views = [
        {
          id: "nl",
          name: "Dutch logins",
          filters: leaf("country", "eq", "NL"),
          groupBy: "account",
          columns: ["time", "user"],
          range: "24h",
        },
      ];
      const put = await call("PUT", `/keys/${siteKey}/explore/views`, {
        views,
      });
      expect(put.status).toBe(200);
      const got = await call(
        "GET",
        `/keys/${siteKey}/explore/views?counts=true`,
      );
      expect(got.json.views[0]).toMatchObject({ id: "nl", count: 2 });
      const dupe = await call("PUT", `/keys/${siteKey}/explore/views`, {
        views: [views[0], views[0]],
      });
      expect(dupe.status).toBe(400);
      const missing = await call("GET", "/keys/nope/explore/views");
      expect(missing.status).toBe(404);
    });

    test("counts many views in order", async () => {
      const countries = ["NL", "PT", "US", "NL", "XX", "PT", "NL", "PT"];
      const views = countries.map((c, i) => ({
        id: `v${i}`,
        name: `View ${i}`,
        filters: leaf("country", "eq", c),
        range: "24h",
      }));
      views[4].filters = leaf("list", "on", "missing");
      const put = await call("PUT", `/keys/${siteKey}/explore/views`, {
        views,
      });
      expect(put.status).toBe(200);
      const got = await call(
        "GET",
        `/keys/${siteKey}/explore/views?counts=true`,
      );
      expect(got.json.views.map((v) => [v.id, v.count])).toEqual([
        ["v0", 2],
        ["v1", 2],
        ["v2", 0],
        ["v3", 2],
        ["v4", null],
        ["v5", 2],
        ["v6", 2],
        ["v7", 2],
      ]);
    });

    test("rejects a regex the store can't run", async () => {
      const r = await explore({
        range: "24h",
        filters: leaf("ua", "regex", "(?<=a)b"),
      });
      expect(r.status).toBe(400);
    });
  });

  describe("query cursor", () => {
    const query = { range: "24h", limit: 1 };
    const cursor = (o) =>
      Buffer.from(
        JSON.stringify({ o, h: queryHash([siteKey, query]) }),
      ).toString("base64url");

    test("pages with the offset the cursor carries", async () => {
      const first = await call("POST", `/keys/${siteKey}/query`, query);
      expect(first.status).toBe(200);
      const second = await call("POST", `/keys/${siteKey}/query`, {
        ...query,
        cursor: cursor(1),
      });
      expect(second.status).toBe(200);
      expect(second.json.rows[0].id).not.toBe(first.json.rows[0].id);
      const same = await call("POST", `/keys/${siteKey}/query`, {
        ...query,
        cursor: first.json.next,
      });
      expect(same.json.rows).toEqual(second.json.rows);
    });

    test("refuses an offset outside 0 to 100,000", async () => {
      for (const o of [-5, 100_001, 1.5]) {
        const r = await call("POST", `/keys/${siteKey}/query`, {
          ...query,
          cursor: cursor(o),
        });
        expect(r.status).toBe(400);
      }
    });
  });
}
