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
  test.skip(`account list pages skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-list-pages-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-list-pages-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { insightRoutes } = await import("../src/insight-routes.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(policyRoutes)
    .use(insightRoutes);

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

  const send = async (method, path, body) => {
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

  const makeKey = async (name) =>
    (await send("POST", "/keys", { level: "balanced", name })).json.siteKey;
  const siteKey = await makeKey("Lists");
  const other = await makeKey("Other");
  const outsider = await makeKey("Outsider");
  const { moveKey } = await import("../src/account/projects.js");
  await moveKey(siteKey, other, { fresh: true });

  const USER = "1".repeat(16);
  const FP = "a".repeat(16);
  const HOUR = 3_600_000;
  const now = Date.now();

  events.recordEvent({
    site_key: siteKey,
    type: "account",
    action: "login:attempt",
    outcome: "challenge",
    account: USER,
    fp: FP,
    ip: "192.0.2.1",
    country: "PT",
    city: "Lisbon",
    asn: 3243,
    asn_org: "MEO",
    browser: "Firefox",
    os: "macOS",
    risk_ato: 82,
    risk_abuse: 12,
    score: 0.3,
    ts: now - HOUR,
  });
  await events.flush();
  await db.send("SET", [`acl:${siteKey}:${USER}`, "one@example.com"]);

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  let users;
  let devices;

  describe("key lists", () => {
    test("creates lists with a kind and records who added entries", async () => {
      users = (
        await send("POST", "/lists", {
          name: "Watched",
          description: "Users we keep an eye on",
          kind: "user",
          project: siteKey,
        })
      ).json.id;
      devices = (
        await send("POST", "/lists", {
          name: "Watched devices",
          project: other,
        })
      ).json.id;
      const added = await send("POST", `/lists/${users}/items`, {
        items: [
          { kind: "account", value: USER, note: "Reset by support" },
          { kind: "account", value: "2".repeat(16), ttl: 3600 },
        ],
      });
      expect(added.json.added).toBe(2);
      await send("POST", `/lists/${devices}/items`, {
        items: [{ kind: "visitor", value: FP }],
      });
      const list = await send("GET", `/lists/${users}`);
      expect(list.json.kind).toBe("user");
      expect(list.json.items.every((i) => i.by === "dashboard")).toBe(true);
    });

    test("indexes the lists a key can use with rules and kinds", async () => {
      const saved = await send("PUT", `/keys/${siteKey}/rules`, {
        rules: [
          {
            name: "Ask watched users",
            action: "challenge",
            conditions: [
              { field: "account_list", op: "in_list", value: users },
            ],
          },
        ],
      });
      expect(saved.status).toBe(200);
      await send("PUT", `/keys/${other}/rules`, {
        rules: [
          {
            name: "Also here",
            action: "flag",
            conditions: [{ field: "list", op: "in_list", value: users }],
          },
        ],
      });
      const r = await send("GET", `/keys/${siteKey}/lists`);
      expect(r.status).toBe(200);
      expect(r.json.keys).toBe(2);
      const u = r.json.lists.find((l) => l.id === users);
      const d = r.json.lists.find((l) => l.id === devices);
      expect(u.project).toBe(siteKey);
      expect(d.project).toBe(siteKey);
      expect(u.holds).toBe("user");
      expect(u.count).toBe(2);
      expect(u.latest).toHaveLength(2);
      expect(u.latest).toContainEqual({
        kind: "account",
        value: USER,
        label: "one@example.com",
      });
      expect(u.rules.map((x) => x.name)).toEqual(["Ask watched users"]);
      expect(u.otherKeys).toBe(1);
      expect(d.holds).toBe("device");
      expect(d.rules).toEqual([]);
      const missing = await send("GET", "/keys/nope/lists");
      expect(missing.status).toBe(404);
    });

    test("pages entries with labels, scores and who added them", async () => {
      const r = await send("GET", `/keys/${siteKey}/lists/${users}?range=24h`);
      expect(r.status).toBe(200);
      expect(r.json.name).toBe("Watched");
      expect(r.json.total).toBe(2);
      const row = r.json.rows.find((x) => x.value === USER);
      expect(row.label).toBe("one@example.com");
      expect(row.entity).toBe("user");
      expect(row.note).toBe("Reset by support");
      expect(row.by).toEqual({ type: "dashboard", name: "Dashboard" });
      expect(row.profile.scores).toEqual({ ato: 82, abuse: 12, bot: 30 });
      expect(row.profile.latest.country).toBe("PT");
      const quiet = r.json.rows.find((x) => x.value !== USER);
      expect(quiet.profile).toBeUndefined();
      expect(quiet.expires).toBeGreaterThan(now);
      const found = await send(
        "GET",
        `/keys/${siteKey}/lists/${users}?search=one%40example`,
      );
      expect(found.json.rows.map((x) => x.value)).toEqual([USER]);
      const dev = await send("GET", `/keys/${siteKey}/lists/${devices}`);
      expect(dev.json.rows[0].profile.latest.browser).toBe("Firefox");
      expect((await send("GET", `/keys/${siteKey}/lists/l_nope`)).status).toBe(
        404,
      );
    });

    test("blocks and unblocks a device by its ID", async () => {
      const { evaluateRules, getRules } = await import(
        "../src/policy/rules.js"
      );
      const ctx = { ip: "203.0.113.77", fp: "ab12cd34ef56ab78" };
      const evaluate = async (key, visitor) =>
        evaluateRules(await getRules(key), visitor, "redeem");
      const held = async () =>
        (await send("GET", `/keys/${siteKey}/blocked-ips`)).json.find(
          (x) => x.ip === ctx.fp,
        );
      const body = { type: "device", value: ctx.fp.toUpperCase() };
      expect((await evaluate(siteKey, ctx))?.action).not.toBe("block");
      const bad = await send("POST", `/keys/${siteKey}/block-ip`, {
        type: "device",
        value: "nope",
      });
      expect(bad.status).toBe(400);
      await send("POST", `/keys/${siteKey}/block-ip`, body);
      expect(await held()).toMatchObject({ type: "device", permanent: true });
      expect((await evaluate(siteKey, ctx))?.action).toBe("block");
      expect(
        (await evaluate(siteKey, { ...ctx, fp: "0".repeat(16) }))?.action,
      ).not.toBe("block");
      await send("POST", `/keys/${siteKey}/unblock-ip`, body);
      expect(await held()).toBeUndefined();
      expect((await evaluate(siteKey, ctx))?.action).not.toBe("block");
    });

    test("hides other projects' lists", async () => {
      await send("POST", `/keys/${outsider}/block-ip`, { ip: "192.0.2.9" });
      const blk = `blk_${outsider}`;
      expect(await db.exists(`list:${blk}`)).toBe(true);
      const r = await send("GET", `/keys/${siteKey}/lists`);
      expect(r.json.lists.some((l) => l.id === blk)).toBe(false);
      expect((await send("GET", `/keys/${siteKey}/lists/${blk}`)).status).toBe(
        404,
      );
    });

    test("changes expiry and note without touching when it was added", async () => {
      const before = (await send("GET", `/lists/${users}`)).json.items.find(
        (i) => i.value === USER,
      );
      const r = await send("PATCH", `/lists/${users}/items`, {
        items: [
          { kind: "account", value: USER, ttl: 7200, note: "" },
          { kind: "account", value: "9".repeat(16), ttl: 0 },
        ],
      });
      expect(r.json).toEqual({
        success: true,
        updated: 1,
        missing: ["9".repeat(16)],
      });
      const after = (await send("GET", `/lists/${users}`)).json.items.find(
        (i) => i.value === USER,
      );
      expect(after.added).toBe(before.added);
      expect(after.by).toBe("dashboard");
      expect(after.note).toBe("");
      expect(after.expires).toBeGreaterThan(now + HOUR);
      await send("PATCH", `/lists/${users}/items`, {
        items: [{ kind: "account", value: USER, ttl: 0 }],
      });
      const cleared = (await send("GET", `/lists/${users}`)).json.items.find(
        (i) => i.value === USER,
      );
      expect(cleared.expires).toBeNull();
      const gone = await send("PATCH", "/lists/l_nope/items", {
        items: [{ kind: "account", value: USER, ttl: 0 }],
      });
      expect(gone.status).toBe(404);
    });

    test("deleting a list drops the rules that only check it", async () => {
      const made = await send("POST", "/lists", {
        name: "Short lived",
        kind: "device",
        project: siteKey,
      });
      const { id } = made.json;
      const only = {
        name: "Short lived",
        action: "flag",
        conditions: [{ field: "list", op: "in_list", value: id }],
      };
      const more = {
        name: "Short lived in France",
        action: "flag",
        conditions: [
          { field: "list", op: "in_list", value: id },
          { field: "country", op: "eq", value: "FR" },
        ],
      };
      const before = (await send("GET", `/keys/${siteKey}/rules`)).json;
      const put = (rules) =>
        send("PUT", `/keys/${siteKey}/rules`, {
          rules,
          clearAccountRules: true,
        });
      expect((await put([only, more])).status).toBe(200);
      expect((await send("DELETE", `/lists/${id}`)).status).toBe(409);
      expect((await send("GET", `/keys/${siteKey}/rules`)).json.length).toBe(2);
      expect((await put([only])).status).toBe(200);
      expect((await send("DELETE", `/lists/${id}`)).status).toBe(200);
      expect((await send("GET", `/keys/${siteKey}/rules`)).json).toEqual([]);
      await put(before.map(({ stage, ...r }) => r));
    });
  });
}
