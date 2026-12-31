import { afterAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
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
  console.warn("[scoped-keys-test] redis not available, skipping:", e.message);
}

if (!redisAvailable) {
  test.skip(`scoped keys skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";

  process.env.DATA_DIR = `${tmpdir()}/cap-scoped-${process.pid}`;
  await (await import("../src/events/index.js")).initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { shareServer } = await import("../src/share.js");
  const { customSignalRoutes } = await import("../src/custom-signal-routes.js");
  const { policyRoutes } = await import("../src/policy-routes.js");
  const { ensureKeyBlocklist } = await import("../src/policy/lists.js");
  const { publicStatic } = await import("../src/static.js");
  const { db } = await import("../src/db.js");

  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(shareServer)
    .use(customSignalRoutes)
    .use(policyRoutes)
    .use(publicStatic);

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

  const keyA = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "A" },
      auth: admin,
    })
  ).json.siteKey;
  const keyB = (
    await call("POST", "/server/keys", {
      body: { level: "balanced", name: "B" },
      auth: admin,
    })
  ).json.siteKey;
  for (const sk of [keyA, keyB])
    await call("PUT", `/server/keys/${sk}/config`, {
      body: { account: { enabled: true } },
      auth: admin,
    });

  const createdApiKeys = [];
  const makeApiKey = async (body) => {
    const res = await call("POST", "/server/settings/apikeys", {
      body,
      auth: admin,
    });
    if (res.json.apiKey) createdApiKeys.push(res.json.apiKey.split("_")[0]);
    return res;
  };

  afterAll(async () => {
    await call("DELETE", `/server/keys/${keyA}`, { auth: admin });
    await call("DELETE", `/server/keys/${keyB}`, { auth: admin });
    for (const id of createdApiKeys) {
      await call("DELETE", `/server/settings/apikeys/${id}`, { auth: admin });
    }
    await db.del(`session:${login.json.hashed_token}`);
    await db.srem("sessions", login.json.hashed_token);
  });

  describe("scoped api keys", () => {
    test("rejects unknown site keys at creation", async () => {
      const res = await makeApiKey({ name: "bad", siteKeys: ["nope"] });
      expect(res.status).toBe(400);
      expect(res.json.success).toBe(false);
    });

    test("lists scope on existing keys", async () => {
      await makeApiKey({
        name: "scoped-list",
        siteKeys: [keyA],
        readonly: true,
      });
      await makeApiKey({ name: "full-list" });
      const res = await call("GET", "/server/settings/apikeys", {
        auth: admin,
      });
      const scoped = res.json.find((k) => k.name === "scoped-list");
      const full = res.json.find((k) => k.name === "full-list");
      expect(scoped.siteKeys).toEqual([keyA]);
      expect(scoped.readonly).toBe(true);
      expect(full.siteKeys).toBeNull();
      expect(full.readonly).toBe(false);
    });

    test("a key scoped to A can't build a signal on B's block list", async () => {
      const { json } = await makeApiKey({ name: "signals", siteKeys: [keyA] });
      const bot = `Bot ${json.apiKey}`;
      const signal = (list) => ({
        name: "Listed",
        conditions: [{ field: "account_list", op: "in_list", value: list }],
      });
      const theirs = await call("POST", `/server/keys/${keyA}/custom-signals`, {
        body: signal(await ensureKeyBlocklist(keyB)),
        auth: bot,
      });
      expect(theirs.status).toBe(400);
      const ours = await call("POST", `/server/keys/${keyA}/custom-signals`, {
        body: signal(await ensureKeyBlocklist(keyA)),
        auth: bot,
      });
      expect(ours.status).toBe(200);
    });

    test("a key scoped to A can't write a rule on B's block list", async () => {
      const { json } = await makeApiKey({ name: "rules", siteKeys: [keyA] });
      const bot = `Bot ${json.apiKey}`;
      const rules = (list) => ({
        rules: [
          {
            name: "Listed",
            action: "block",
            conditions: [{ field: "account_list", op: "in_list", value: list }],
          },
        ],
      });
      const theirs = await call("PUT", `/server/keys/${keyA}/rules`, {
        body: rules(await ensureKeyBlocklist(keyB)),
        auth: bot,
      });
      expect(theirs.status).toBe(400);
      const ours = await call("PUT", `/server/keys/${keyA}/rules`, {
        body: rules(await ensureKeyBlocklist(keyA)),
        auth: bot,
      });
      expect(ours.status).toBe(200);
    });

    test("read-only key scoped to A can only read A", async () => {
      const { json } = await makeApiKey({
        name: "scoped",
        siteKeys: [keyA],
        readonly: true,
      });
      const bot = `Bot ${json.apiKey}`;

      const list = await call("GET", "/server/keys", { auth: bot });
      expect(list.status).toBe(200);
      expect(list.json.map((k) => k.siteKey)).toEqual([keyA]);

      const a = await call("GET", `/server/keys/${keyA}`, { auth: bot });
      expect(a.status).toBe(200);
      expect(a.json.key.siteKey).toBe(keyA);

      const geo = await call("GET", `/server/keys/${keyA}/geo-stats`, {
        auth: bot,
      });
      expect(geo.status).toBe(200);
      expect(Array.isArray(geo.json.countries)).toBe(true);

      const b = await call("GET", `/server/keys/${keyB}`, { auth: bot });
      expect(b.status).toBe(403);

      const rotate = await call("POST", `/server/keys/${keyA}/rotate-secret`, {
        auth: bot,
      });
      expect(rotate.status).toBe(403);
      expect(rotate.json.error).toMatch(/read-only/);

      const settings = await call("GET", "/server/settings/apikeys", {
        auth: bot,
      });
      expect(settings.status).toBe(403);
    });

    test("scoped writable key can't reset its key's secret", async () => {
      const { json } = await makeApiKey({
        name: "scoped-rotate",
        siteKeys: [keyA],
      });
      const rotate = await call("POST", `/server/keys/${keyA}/rotate-secret`, {
        auth: `Bot ${json.apiKey}`,
      });
      expect(rotate.status).toBe(403);
      expect(rotate.json.secretKey).toBeUndefined();
    });

    test("scoped writable key can write its own key only", async () => {
      const { json } = await makeApiKey({
        name: "scoped-rw",
        siteKeys: [keyA],
      });
      const bot = `Bot ${json.apiKey}`;
      const own = await call("POST", `/server/keys/${keyA}/shares`, {
        body: {},
        auth: bot,
      });
      expect(own.status).toBe(200);
      expect(own.json.token).toBeDefined();
      await call("DELETE", `/server/keys/${keyA}/shares/${own.json.id}`, {
        auth: admin,
      });
      const other = await call("POST", `/server/keys/${keyB}/shares`, {
        body: {},
        auth: bot,
      });
      expect(other.status).toBe(403);
      const create = await call("POST", "/server/keys", {
        body: { level: "balanced", name: "X" },
        auth: bot,
      });
      expect(create.status).toBe(403);
      const slash = await call("GET", "/server/keys/", { auth: bot });
      expect(slash.status).toBe(200);
      expect(slash.json.map((k) => k.siteKey)).toEqual([keyA]);
    });

    test("read-only unscoped key can read settings but not write", async () => {
      const { json } = await makeApiKey({ name: "ro", readonly: true });
      const bot = `Bot ${json.apiKey}`;
      expect(
        (await call("GET", "/server/settings/apikeys", { auth: bot })).status,
      ).toBe(200);
      expect(
        (await call("GET", `/server/keys/${keyB}`, { auth: bot })).status,
      ).toBe(200);
      const write = await call("POST", "/server/settings/apikeys", {
        body: { name: "x" },
        auth: bot,
      });
      expect(write.status).toBe(403);
    });

    test("scoped writable key cannot mint api keys", async () => {
      const { json } = await makeApiKey({
        name: "scoped-mint",
        siteKeys: [keyA],
      });
      const bot = `Bot ${json.apiKey}`;
      const mint = await call("POST", "/server/settings/apikeys", {
        body: { name: "escalated" },
        auth: bot,
      });
      expect(mint.status).toBe(403);
      const existing = await call("GET", "/server/settings/apikeys", {
        auth: admin,
      });
      expect(existing.json.some((k) => k.name === "escalated")).toBe(false);
    });

    test("read-only key cannot write a config with a valid body", async () => {
      const { json } = await makeApiKey({
        name: "ro-config",
        siteKeys: [keyA],
        readonly: true,
      });
      const bot = `Bot ${json.apiKey}`;
      const before = await db.hget(`key:${keyA}`, "config");
      const res = await call("PUT", `/server/keys/${keyA}/config`, {
        body: { name: "hijacked", difficulty: 6 },
        auth: bot,
      });
      expect(res.status).toBe(403);
      expect(res.json.error).toMatch(/read-only/);
      expect(await db.hget(`key:${keyA}`, "config")).toBe(before);
      expect(await db.hget(`key:${keyA}`, "name")).toBe("A");
    });

    test("temporary Strict needs a write key on an existing site key", async () => {
      const { json: ro } = await makeApiKey({
        name: "ro-strict",
        siteKeys: [keyA],
        readonly: true,
      });
      const { json: rw } = await makeApiKey({
        name: "rw-strict",
        siteKeys: [keyA],
      });
      const strict = (method, siteKey, auth) =>
        call(method, `/server/keys/${siteKey}/strict`, {
          ...(method === "PUT" && { body: { hours: 1 } }),
          auth,
        });
      for (const method of ["PUT", "DELETE"]) {
        expect((await strict(method, keyA, `Bot ${ro.apiKey}`)).status).toBe(
          403,
        );
        expect((await strict(method, keyB, `Bot ${rw.apiKey}`)).status).toBe(
          403,
        );
        expect((await strict(method, keyA, `Bot ${rw.apiKey}`)).status).toBe(
          200,
        );
        expect((await strict(method, "nope", admin)).status).toBe(404);
      }
    });

    test("unscoped key keeps full access", async () => {
      const { json } = await makeApiKey({ name: "full" });
      const bot = `Bot ${json.apiKey}`;
      const b = await call("GET", `/server/keys/${keyB}`, { auth: bot });
      expect(b.status).toBe(200);
      const settings = await call("GET", "/server/settings/apikeys", {
        auth: bot,
      });
      expect(settings.status).toBe(200);
    });
  });

  describe("project reads", () => {
    test("a key scoped to one site key only reads that key's events", async () => {
      const { readableKeys, bustScope } = await import(
        "../src/account/scope.js"
      );
      await db.send("SADD", ["project:proj-x:keys", "sib-a", "sib-b"]);
      await db.send("HSET", ["key:sib-a", "project", "proj-x"]);
      await db.send("HSET", ["key:sib-b", "project", "proj-x"]);
      bustScope();
      expect(await readableKeys(null, "sib-a")).toEqual(["sib-a", "sib-b"]);
      expect(await readableKeys({ siteKeys: ["sib-a"] }, "sib-a")).toEqual([
        "sib-a",
      ]);
      await db.send("DEL", ["project:proj-x:keys", "key:sib-a", "key:sib-b"]);
      bustScope();
    });

    test("account reads need a key scoped to the whole project", async () => {
      const { scopeGuard } = await import("../src/guards.js");
      const { bustScope } = await import("../src/account/scope.js");
      await db.send("SADD", ["project:proj-y:keys", "sib-c", "sib-d"]);
      await db.send("HSET", ["key:sib-c", "project", "proj-y"]);
      await db.send("HSET", ["key:sib-d", "project", "proj-y"]);
      bustScope();
      const ask = (route, siteKeys) => {
        const set = {};
        return scopeGuard({
          scope: { siteKeys, readonly: true },
          request: { method: "GET" },
          params: { siteKey: "sib-c" },
          set,
          route,
        }).then(() => set.status);
      };
      for (const route of [
        "/server/keys/:siteKey/accounts/directory",
        "/server/keys/:siteKey/users/:account",
        "/server/keys/:siteKey/review",
        "/server/keys/:siteKey/clusters",
        "/server/keys/:siteKey/email-domains",
      ]) {
        expect(await ask(route, ["sib-c"])).toBe(403);
        expect(await ask(route, ["sib-c", "sib-d"])).toBeUndefined();
      }
      expect(
        await ask("/server/keys/:siteKey/events", ["sib-c"]),
      ).toBeUndefined();
      await db.send("DEL", ["project:proj-y:keys", "key:sib-c", "key:sib-d"]);
      bustScope();
    });

    test("project lists and custom signals need a key scoped to the whole project", async () => {
      const { scopeGuard } = await import("../src/guards.js");
      const { bustScope } = await import("../src/account/scope.js");
      await db.send("SADD", ["project:proj-z:keys", "sib-e", "sib-f"]);
      await db.send("HSET", ["key:sib-e", "project", "proj-z"]);
      await db.send("HSET", ["key:sib-f", "project", "proj-z"]);
      bustScope();
      const ask = (method, route, siteKeys, body) => {
        const set = {};
        return scopeGuard({
          scope: { siteKeys, readonly: true },
          request: { method },
          params: { siteKey: "sib-e" },
          set,
          route,
          body,
        }).then(() => set.status);
      };
      for (const route of [
        "/server/keys/:siteKey/explore/schema",
        "/server/keys/:siteKey/query/schema",
      ]) {
        expect(await ask("GET", route, ["sib-e"])).toBe(403);
        expect(await ask("GET", route, ["sib-e", "sib-f"])).toBeUndefined();
      }
      const explore = {
        filters: { $and: [{ field: "list", op: "eq", value: "blk_proj-z" }] },
      };
      const query = {
        select: [{ where: { field: "list", op: "eq", value: "blk_proj-z" } }],
      };
      for (const [route, body] of [
        ["/server/keys/:siteKey/explore", explore],
        ["/server/keys/:siteKey/query", query],
      ]) {
        expect(await ask("POST", route, ["sib-e"], body)).toBe(403);
        expect(
          await ask("POST", route, ["sib-e", "sib-f"], body),
        ).toBeUndefined();
        expect(
          await ask("POST", route, ["sib-e"], { filters: [] }),
        ).toBeUndefined();
      }
      await db.send("DEL", ["project:proj-z:keys", "key:sib-e", "key:sib-f"]);
      bustScope();
    });

    test("project-wide logs and block lists need a key scoped to the whole project", async () => {
      const { scopeGuard } = await import("../src/guards.js");
      const { bustScope } = await import("../src/account/scope.js");
      await db.send("SADD", ["project:proj-w:keys", "sib-g", "sib-h"]);
      await db.send("HSET", ["key:sib-g", "project", "proj-w"]);
      await db.send("HSET", ["key:sib-h", "project", "proj-w"]);
      bustScope();
      const ask = (route, siteKeys) => {
        const set = {};
        return scopeGuard({
          scope: { siteKeys, readonly: true },
          request: { method: "GET" },
          params: { siteKey: "sib-g" },
          set,
          route,
        }).then(() => set.status);
      };
      for (const route of [
        "/server/keys/:siteKey/blocked-ips",
        "/server/keys/:siteKey/audit",
        "/server/keys/:siteKey/rules/revisions",
        "/server/keys/:siteKey/rules/revisions/:revision",
      ]) {
        expect(await ask(route, ["sib-g"])).toBe(403);
        expect(await ask(route, ["sib-g", "sib-h"])).toBeUndefined();
      }
      await db.send("DEL", ["project:proj-w:keys", "key:sib-g", "key:sib-h"]);
      bustScope();
    });

    test("creating a key needs a protection level", async () => {
      const make = (body) =>
        call("POST", "/server/keys", { body, auth: admin });
      const before = (await call("GET", "/server/keys", { auth: admin })).json;
      for (const body of [
        { name: "Agent made" },
        { name: "x", level: "low" },
      ]) {
        const res = await app.handle(
          new Request("http://localhost/server/keys", {
            method: "POST",
            headers: {
              Authorization: admin,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          }),
        );
        expect(res.status).toBe(422);
        expect(await res.text()).toContain("level");
      }
      const after = (await call("GET", "/server/keys", { auth: admin })).json;
      expect(after).toHaveLength(before.length);

      const made = async (body) => {
        const { siteKey } = (await make(body)).json;
        const { json } = await call("GET", `/server/keys/${siteKey}`, {
          auth: admin,
        });
        await call("DELETE", `/server/keys/${siteKey}`, { auth: admin });
        return json.key.config;
      };
      const { LEVELS } = await import("../src/policy/levels.js");
      for (const [level, config] of Object.entries(LEVELS))
        expect(await made({ level })).toMatchObject(config);
      expect(
        await made({ level: "balanced", obviousBots: null }),
      ).toMatchObject({ ...LEVELS.balanced, obviousBots: null });
      expect(
        (await made({ level: "balanced", instrumentation: false })).behavior,
      ).toBe("off");
    });

    test("a key scoped to part of a project only sees its own keys and no account config", async () => {
      const first = (
        await call("POST", "/server/keys", {
          body: { level: "balanced", name: "Sibling one" },
          auth: admin,
        })
      ).json.siteKey;
      const second = (
        await call("POST", "/server/keys", {
          body: { level: "balanced", name: "Sibling two", project: first },
          auth: admin,
        })
      ).json.siteKey;
      await call("PUT", `/server/keys/${first}/config`, {
        body: { account: { enabled: true } },
        auth: admin,
      });
      const read = async (siteKeys) => {
        const { json } = await makeApiKey({
          name: `describe-${siteKeys.length}`,
          siteKeys,
          readonly: true,
        });
        return call("GET", `/server/keys/${second}`, {
          auth: `Bot ${json.apiKey}`,
        });
      };
      const partial = await read([second]);
      expect(partial.status).toBe(200);
      expect(partial.json.key.project.keys.map((k) => k.siteKey)).toEqual([
        second,
      ]);
      expect(JSON.stringify(partial.json.key.project.keys)).not.toContain(
        "Sibling one",
      );
      expect(partial.json.key.config.account).toBeUndefined();
      const whole = await read([first, second]);
      expect(whole.json.key.project.keys.map((k) => k.siteKey)).toEqual([
        first,
        second,
      ]);
      expect(whole.json.key.config.account?.enabled).toBe(true);
      await call("DELETE", `/server/keys/${second}`, { auth: admin });
      await call("DELETE", `/server/keys/${first}`, { auth: admin });
    });

    test("another project's own lists stay out of this project's lists", async () => {
      const { projectLists, ensureKeyFraudList } = await import(
        "../src/policy/lists.js"
      );
      await ensureKeyFraudList("other-project");
      const ids = (await projectLists(keyA)).map((l) => l.id);
      expect(ids).not.toContain("frd_other-project");
      expect((await projectLists("other-project")).map((l) => l.id)).toContain(
        "frd_other-project",
      );
    });
  });

  test("a webhook whose secrets can't be opened comes back turned off", async () => {
    const webhooks = await import("../src/policy/webhooks.js");
    const hook = {
      id: "wh_lost",
      url: "https://example.com/hook",
      secret: "whsec_lost",
      enabled: true,
      triggers: ["all"],
      headers: [{ name: "X-Token", value: "t0ken" }],
    };
    await webhooks.saveWebhooks("lost-sk", [hook]);
    expect(await db.get("webhooks:lost-sk")).not.toContain("whsec_lost");
    const before = process.env.ADMIN_KEY;
    process.env.ADMIN_KEY = "another-admin-key-0123456789";
    const [read] = await webhooks.getWebhooks("lost-sk");
    process.env.ADMIN_KEY = before;
    expect(read).toMatchObject({
      id: "wh_lost",
      url: hook.url,
      enabled: false,
      unreadable: true,
    });
    expect(read.secret).toBeUndefined();
    await db.send("DEL", ["webhooks:lost-sk"]);
  });

  test("webhook edits don't carry headers to a new host or wipe secrets Cap can't read", async () => {
    const webhooks = await import("../src/policy/webhooks.js");
    const made = await call("POST", `/server/keys/${keyA}/webhooks`, {
      auth: admin,
      body: {
        url: "https://hooks.example.com/cap",
        triggers: ["block"],
        headers: [{ name: "X-Token", value: "t0ken" }],
      },
    });
    expect(made.status).toBe(200);
    const id = made.json.webhook.id;
    const renamed = await call("PUT", `/server/keys/${keyA}/webhooks/${id}`, {
      auth: admin,
      body: { name: "renamed" },
    });
    expect(renamed.status).toBe(200);
    expect((await webhooks.getWebhooks(keyA))[0].headers).toEqual([
      { name: "X-Token", value: "t0ken" },
    ]);
    const moved = await call("PUT", `/server/keys/${keyA}/webhooks/${id}`, {
      auth: admin,
      body: { url: "https://attacker.example/x" },
    });
    expect(moved.status).toBe(200);
    expect((await webhooks.getWebhooks(keyA))[0].headers).toEqual([]);

    await webhooks.saveWebhooks(keyA, await webhooks.getWebhooks(keyA));
    const stored = await db.get(`webhooks:${keyA}`);
    const before = process.env.ADMIN_KEY;
    process.env.ADMIN_KEY = "another-admin-key-0123456789";
    await webhooks.saveWebhooks(keyA, await webhooks.getWebhooks(keyA));
    const listed = await call("GET", `/server/keys/${keyA}/webhooks`, {
      auth: admin,
    });
    const edit = await call("PUT", `/server/keys/${keyA}/webhooks/${id}`, {
      auth: admin,
      body: { name: "again" },
    });
    await webhooks.saveWebhooks(keyA, await webhooks.getWebhooks(keyA));
    process.env.ADMIN_KEY = before;
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.json)).not.toContain("sealed");
    expect(edit.status).toBe(409);
    expect(await db.get(`webhooks:${keyA}`)).toBe(stored);
    const [back] = await webhooks.getWebhooks(keyA);
    expect(back.secret).toStartWith("whsec_");
    expect(back.enabled).toBe(true);
    expect(back.unreadable).toBeUndefined();
    await webhooks.saveWebhooks(keyA, []);
  });

  test("a changed admin key signs dashboard sessions out once", async () => {
    const { endSessionsOnKeyChange } = await import("../src/reseal.js");
    const fresh = await call("POST", "/auth/login", {
      body: { admin_key: process.env.ADMIN_KEY },
    });
    const hash = fresh.json.hashed_token;
    const mine = await db.get(`session:${login.json.hashed_token}`);
    await db.del("auth:keymark");
    await endSessionsOnKeyChange();
    await endSessionsOnKeyChange();
    expect(await db.exists(`session:${hash}`)).toBeTruthy();
    const before = process.env.ADMIN_KEY;
    process.env.ADMIN_KEY = "rotated-admin-key-0123456789";
    const log = console.log;
    console.log = () => {};
    await endSessionsOnKeyChange();
    console.log = log;
    process.env.ADMIN_KEY = before;
    expect(await db.exists(`session:${hash}`)).toBeFalsy();
    expect(await db.exists(`session:${login.json.hashed_token}`)).toBeFalsy();
    await db.del("auth:keymark");
    await db.set(`session:${login.json.hashed_token}`, mine);
    await db.sadd("sessions", login.json.hashed_token);
  });

  test("a restart with the previous admin key seals stored secrets again", async () => {
    const { sealFields, openFields, sealSecret, openSecret } = await import(
      "../src/secret-box.js"
    );
    const { resealStored } = await import("../src/reseal.js");
    const before = process.env.ADMIN_KEY;
    process.env.ADMIN_KEY = "old-admin-key-0123456789";
    const hook = { id: "wh_r", url: "https://example.com", secret: "whsec_r" };
    await db.sadd("keys", "reseal-sk");
    await db.send("HSET", [
      "key:reseal-sk",
      "secretEnc",
      sealSecret("reseal-sk", "sk-plain"),
    ]);
    await db.set(
      "webhooks:reseal-sk",
      JSON.stringify([sealFields("reseal-sk", hook, ["secret"])]),
    );
    await db.send("HSET", [
      "conn:reseal-sk",
      "c1",
      JSON.stringify({ secret: sealSecret("reseal-sk", "conn-key") }),
    ]);
    process.env.ADMIN_KEY = "new-admin-key-0123456789";
    process.env.ADMIN_KEY_PREVIOUS = "old-admin-key-0123456789";
    await resealStored();
    delete process.env.ADMIN_KEY_PREVIOUS;
    expect(
      openSecret("reseal-sk", await db.hget("key:reseal-sk", "secretEnc")),
    ).toBe("sk-plain");
    expect(
      openFields(
        "reseal-sk",
        JSON.parse(await db.get("webhooks:reseal-sk"))[0],
      ),
    ).toEqual(hook);
    expect(
      openSecret(
        "reseal-sk",
        JSON.parse(await db.hget("conn:reseal-sk", "c1")).secret,
      ),
    ).toBe("conn-key");
    process.env.ADMIN_KEY = before;
    await db.srem("keys", "reseal-sk");
    await db.send("DEL", [
      "key:reseal-sk",
      "webhooks:reseal-sk",
      "conn:reseal-sk",
    ]);
  });

  describe("bot weights", () => {
    const path = (name) => `/server/keys/${keyA}/signal-weights/${name}`;
    test("a signal's bot weight is checked, saved and reset", async () => {
      const bad = await call("PUT", path("headless_browser"), {
        body: { bot: 150 },
        auth: admin,
      });
      expect(bad.status).toBe(422);
      const ok = await call("PUT", path("headless_browser"), {
        body: { bot: 20 },
        auth: admin,
      });
      expect(ok.json.override).toEqual({ bot: 20 });
      const fast = await call("PUT", path("fast_solve"), {
        body: { bot: 0 },
        auth: admin,
      });
      expect(fast.status).toBe(404);
      const list = await call("GET", `/server/keys/${keyA}/signal-weights`, {
        auth: admin,
      });
      expect(list.json.overrides.headless_browser).toEqual({ bot: 20 });
      await call("DELETE", path("headless_browser"), { auth: admin });
      const after = await call("GET", `/server/keys/${keyA}/signal-weights`, {
        auth: admin,
      });
      expect(after.json.overrides).toEqual({});
    });
  });

  describe("share links", () => {
    test("create, read, list, revoke", async () => {
      const created = await call("POST", `/server/keys/${keyA}/shares`, {
        body: { name: "client" },
        auth: admin,
      });
      expect(created.status).toBe(200);
      expect(created.json.token).toHaveLength(32);

      const page = await call(
        "GET",
        `/share/${created.json.token}?chartDuration=last7days`,
      );
      expect(page.status).toBe(200);
      expect(page.json.name).toBe("client");
      expect(page.json.siteKey).toBeUndefined();
      expect(page.json.stats).toBeDefined();
      expect(page.json.chartData.duration).toBe("last7days");
      expect(page.json.config).toBeUndefined();
      expect(page.json.key).toBeUndefined();

      const geo = await call("GET", `/share/${created.json.token}/geo-stats`);
      expect(geo.status).toBe(200);
      expect(Array.isArray(geo.json.countries)).toBe(true);

      const list = await call("GET", `/server/keys/${keyA}/shares`, {
        auth: admin,
      });
      expect(list.json.map((s) => s.id)).toContain(created.json.id);
      expect(list.json[0].name).toBe("client");

      const unknown = await call("GET", "/server/keys/not-a-key/shares", {
        auth: admin,
      });
      expect(unknown.status).toBe(404);

      const otherKeyRevoke = await call(
        "DELETE",
        `/server/keys/${keyB}/shares/${created.json.id}`,
        { auth: admin },
      );
      expect(otherKeyRevoke.status).toBe(404);

      const revoke = await call(
        "DELETE",
        `/server/keys/${keyA}/shares/${created.json.id}`,
        {
          auth: admin,
        },
      );
      expect(revoke.json.success).toBe(true);

      const gone = await call("GET", `/share/${created.json.token}`);
      expect(gone.status).toBe(404);
    });

    test("an unlabelled link does not expose the site key name", async () => {
      const created = await call("POST", `/server/keys/${keyA}/shares`, {
        body: {},
        auth: admin,
      });
      const page = await call("GET", `/share/${created.json.token}`);
      expect(page.status).toBe(200);
      expect(page.json.name).toBe("Shared stats");
      await call("DELETE", `/server/keys/${keyA}/shares/${created.json.id}`, {
        auth: admin,
      });
    });

    test("a failed revoke leaves the link working", async () => {
      const created = await call("POST", `/server/keys/${keyA}/shares`, {
        body: { name: "kept" },
        auth: admin,
      });
      const res = await call(
        "DELETE",
        `/server/keys/${keyB}/shares/${created.json.id}`,
        { auth: admin },
      );
      expect(res.status).toBe(404);
      const list = await call("GET", `/server/keys/${keyA}/shares`, {
        auth: admin,
      });
      expect(list.json.map((s) => s.id)).toContain(created.json.id);
      await call("DELETE", `/server/keys/${keyA}/shares/${created.json.id}`, {
        auth: admin,
      });
    });

    test("rejects bogus and expired tokens", async () => {
      expect((await call("GET", "/share/notatoken")).status).toBe(404);
      const huge = await call("POST", `/server/keys/${keyA}/shares`, {
        body: { expiresIn: 1e16 },
        auth: admin,
      });
      expect(huge.status).toBeGreaterThanOrEqual(400);
      expect((await call("GET", `/share/${"a".repeat(32)}`)).status).toBe(404);

      const created = await call("POST", `/server/keys/${keyA}/shares`, {
        body: { expiresIn: 1 },
        auth: admin,
      });
      expect(created.json.expires).toBeGreaterThan(Date.now());
      await Bun.sleep(1100);
      expect((await call("GET", `/share/${created.json.token}`)).status).toBe(
        404,
      );
      const list = await call("GET", `/server/keys/${keyA}/shares`, {
        auth: admin,
      });
      expect(list.json.map((s) => s.id)).not.toContain(created.json.id);
    });

    const builtRefs = (html) => [
      ...new Set(
        [...html.matchAll(/"\.\/public\/(dist\/assets\/[^"?]+)"/g)].map(
          ([, rel]) => rel,
        ),
      ),
    ];
    const built = existsSync("./public/dist/.vite/manifest.json");

    test("share page assets load without a session", async () => {
      const page = await app.handle(new Request("http://localhost/share"));
      expect(page.status).toBe(200);
      expect(page.headers.get("cache-control")).toBe("no-cache");
      const refs = builtRefs(await page.text());
      if (built) expect(refs.length).toBeGreaterThan(0);
      for (const rel of refs) {
        const res = await app.handle(
          new Request(`http://localhost/public/${rel}`),
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("x-content-type-options")).toBe("nosniff");
        expect(res.headers.get("cache-control")).toBe(
          "public, max-age=31536000, immutable",
        );
        expect((await res.text()).length).toBeGreaterThan(0);
      }
      const gated = await app.handle(
        new Request("http://localhost/public/private-page.html"),
      );
      expect(gated.status).toBe(401);
    });

    test("files the share page loads later need no session either", async () => {
      const outlines = await app.handle(
        new Request("http://localhost/public/assets/countries-110m.json"),
      );
      expect(outlines.status).toBe(200);
      if (!built) return;
      const manifest = await Bun.file(
        "./public/dist/.vite/manifest.json",
      ).json();
      const late = [
        "src/views/activity/WorldMap.svelte",
        "src/views/share/ShareAll.svelte",
      ].flatMap((key) => [manifest[key].file, ...(manifest[key].css ?? [])]);
      expect(late.length).toBeGreaterThan(1);
      for (const file of late) {
        const res = await app.handle(
          new Request(`http://localhost/public/dist/${file}`),
        );
        expect(res.status).toBe(200);
      }
    });

    test("login page loads its assets but not the dashboard's", async () => {
      const { servePage } = await import("../src/static.js");
      const set = { headers: {} };
      const refs = builtRefs(await servePage("login.html", set));
      expect(set.headers["cache-control"]).toBe("no-cache");
      if (built) expect(refs.length).toBeGreaterThan(0);
      for (const rel of refs) {
        const res = await app.handle(
          new Request(`http://localhost/public/${rel}`),
        );
        expect(res.status).toBe(200);
      }
      if (!built) return;
      const manifest = await Bun.file(
        "./public/dist/.vite/manifest.json",
      ).json();
      const dashboard = await app.handle(
        new Request(
          `http://localhost/public/dist/${manifest["index.html"].file}`,
        ),
      );
      expect(dashboard.status).toBe(401);
    });

    test("a dashboard page asks for its own code in the head", async () => {
      if (!built) return;
      const { servePage } = await import("../src/static.js");
      const manifest = await Bun.file(
        "./public/dist/.vite/manifest.json",
      ).json();
      const pages = {
        "/": "activity/Activity",
        "/settings": "settings/Settings",
        "/oauth/abc": "api/Consent",
        "/keys/k": "activity/Activity",
        "/keys/k/users": "accounts/Directory",
        "/keys/k/users/ana": "accounts/UserProfile",
        "/keys/k/review/agent": "accounts/AgentRuns",
        "/keys/k/rules": "protection/Protection",
      };
      for (const [pathname, view] of Object.entries(pages)) {
        const html = await servePage(
          "index.html",
          { headers: {} },
          undefined,
          "./",
          "abc",
          pathname,
        );
        const head = html.slice(0, html.indexOf("</head>"));
        const refs = builtRefs(head);
        expect(refs).toContain(
          `dist/${manifest[`src/views/${view}.svelte`].file}`,
        );
        expect(head.match(/href="[^"]+\.js"/g).length).toBe(
          new Set(head.match(/href="[^"]+\.js"/g)).size,
        );
      }
      const none = await servePage(
        "index.html",
        { headers: {} },
        undefined,
        "./",
        "abc",
        "/keys/k/constructor",
      );
      expect(none).not.toContain(
        manifest["src/views/activity/Activity.svelte"].file,
      );
    });

    test("deleting the key removes its share links", async () => {
      const keyC = (
        await call("POST", "/server/keys", {
          body: { level: "balanced", name: "C" },
          auth: admin,
        })
      ).json.siteKey;
      const created = await call("POST", `/server/keys/${keyC}/shares`, {
        body: {},
        auth: admin,
      });
      expect((await call("GET", `/share/${created.json.token}`)).status).toBe(
        200,
      );
      await call("DELETE", `/server/keys/${keyC}`, { auth: admin });
      expect((await call("GET", `/share/${created.json.token}`)).status).toBe(
        404,
      );
      expect(await db.exists(`share:${created.json.id}`)).toBeFalsy();
    });
  });
}
