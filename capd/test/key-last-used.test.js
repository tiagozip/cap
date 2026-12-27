import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

const redisAvailable = await new RedisClient(REDIS_URL)
  .send("PING", [])
  .then(() => true)
  .catch(() => false);

if (!redisAvailable) {
  test.skip(`API key use skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR ||= `${tmpdir()}/cap-key-used-${process.pid}`;

  await (await import("../src/events/index.js")).initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia().use(auth).use(server);

  const call = async (method, path, authorization, body) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(authorization && { Authorization: authorization }),
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: res.status, json: await res.json() };
  };

  const login = await call("POST", "/auth/login", null, {
    admin_key: process.env.ADMIN_KEY,
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: login.json.session_token,
      hash: login.json.hashed_token,
    }),
  )}`;

  const create = async () => {
    const { json } = await call("POST", "/server/settings/apikeys", admin, {
      name: "last used",
    });
    return { key: json.apiKey, id: json.apiKey.split("_")[0] };
  };
  const listed = async (id) =>
    (await call("GET", "/server/settings/apikeys", admin)).json.find(
      (k) => k.id === id,
    );

  describe("when an API key was last used", () => {
    test("is null until the first request, then the time of it", async () => {
      const { key, id } = await create();
      expect((await listed(id)).lastUsed).toBeNull();

      const before = Date.now();
      expect((await call("GET", "/server/keys", `Bot ${key}`)).status).toBe(
        200,
      );
      expect(Date.parse((await listed(id)).lastUsed)).toBeGreaterThanOrEqual(
        before,
      );
      await call("DELETE", `/server/settings/apikeys/${id}`, admin);
    });

    test("doesn't change when the token is wrong", async () => {
      const { id } = await create();
      expect((await call("GET", "/server/keys", `Bot ${id}_no`)).status).toBe(
        401,
      );
      expect((await listed(id)).lastUsed).toBeNull();
      await call("DELETE", `/server/settings/apikeys/${id}`, admin);
    });

    test("is left out for keys made before Cap recorded it", async () => {
      const { id } = await create();
      await db.hdel("apikeys:used", id);
      expect(await listed(id)).not.toHaveProperty("lastUsed");
      await call("DELETE", `/server/settings/apikeys/${id}`, admin);
    });

    test("is removed with the key", async () => {
      const { key, id } = await create();
      await call("GET", "/server/keys", `Bot ${key}`);
      await call("DELETE", `/server/settings/apikeys/${id}`, admin);
      expect((await call("GET", "/server/keys", `Bot ${key}`)).status).toBe(
        401,
      );
      expect(await db.hget("apikeys:used", id)).toBeNull();
    });
  });
}
