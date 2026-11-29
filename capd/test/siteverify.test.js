import { afterAll, beforeAll, expect, test } from "bun:test";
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
  test.skip(`siteverify routes skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  const PREFIX = `svtest:${process.pid}:`;
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = PREFIX;

  const { swagger } = await import("@elysiajs/swagger");
  const { CALLER_LIMIT, KEY_LIMIT, siteverifyServer } = await import(
    "../src/siteverify.js"
  );
  const { db } = await import("../src/db.js");
  const { windowKey } = await import("../src/ratelimit.js");
  const { setHeaders } = await import("../src/settings-cache.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { SITEVERIFY_DEFAULT } = await import(
    "../dashboard/src/views/config/form.js"
  );

  const app = new Elysia().use(siteverifyServer);
  const SECRET = "siteverify-test-secret";
  const run = Math.random().toString(16).slice(2, 8);
  let n = 0;

  beforeAll(() => setHeaders({ ipHeader: "x-test-ip" }));
  afterAll(async () => {
    setHeaders(null);
    const client = new RedisClient(REDIS_URL);
    const keys = await client.send("KEYS", [`${PREFIX}*`]);
    if (keys.length) await client.send("DEL", keys);
    client.close();
  });

  const makeKey = async (config = {}) => {
    const sk = `sv${run}${n++}`;
    await db.send("HSET", [
      `key:${sk}`,
      "secretHash",
      hashSecret(SECRET),
      "config",
      JSON.stringify(config),
    ]);
    return sk;
  };
  const makeToken = async (sk) => {
    const token = `${sk}:${Math.random().toString(16).slice(2)}:x`;
    await db.set(`token:${token}`, String(Date.now() + 60_000));
    return token;
  };
  const newIp = () => `10.20.${Math.floor(n / 250) % 250}.${n++ % 250}`;

  const call = async ({
    path = "/siteverify",
    method = "POST",
    body,
    headers = {},
    from,
  } = {}) => {
    const h = { ...headers, ...(from && { "x-test-ip": from }) };
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return {
      status: res.status,
      json: await res.json(),
      limit: res.headers.get("x-ratelimit-limit"),
      remaining: res.headers.get("x-ratelimit-remaining"),
    };
  };

  const fill = async (name, count, duration) => {
    if (Date.now() % duration > duration - 2_000)
      await Bun.sleep(duration - (Date.now() % duration) + 10);
    await db.set(windowKey(name, duration), String(count));
  };
  const counted = async (name, duration) =>
    Number(await db.get(windowKey(name, duration))) || 0;
  const callerCount = (from) => counted(`sv:ip:${from}`, CALLER_LIMIT.duration);

  test("GET with headers verifies and consumes the token", async () => {
    const sk = await makeKey();
    const headers = {
      "x-cap-secret": SECRET,
      "x-cap-token": await makeToken(sk),
    };
    const path = `/${sk}/siteverify`;
    expect(await call({ path, method: "GET", headers })).toMatchObject({
      status: 200,
      json: { success: true },
    });
    expect(await call({ path, method: "GET", headers })).toMatchObject({
      status: 404,
      json: { error: "Token not found" },
    });
  });

  test("POST with headers works with no body or an empty JSON body", async () => {
    const sk = await makeKey();
    const noBody = await call({
      headers: { "x-cap-secret": SECRET, "x-cap-token": await makeToken(sk) },
    });
    expect(noBody.status).toBe(200);
    const res = await app.handle(
      new Request("http://localhost/siteverify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cap-secret": SECRET,
          "x-cap-token": await makeToken(sk),
        },
      }),
    );
    expect(res.status).toBe(200);
  });

  test("a header secret means both values come from the headers", async () => {
    const sk = await makeKey();
    const token = await makeToken(sk);
    const body = { secret: SECRET, response: token };
    const wrong = await call({
      body,
      headers: { "x-cap-secret": "wrong", "x-cap-token": token },
    });
    expect(wrong.status).toBe(403);
    const noToken = await call({ body, headers: { "x-cap-secret": SECRET } });
    expect(noToken).toMatchObject({
      status: 400,
      json: { error: "Missing required parameters" },
    });
    expect(await db.get(`token:${token}`)).not.toBeNull();
  });

  test("the path site key pins header tokens to that key", async () => {
    const a = await makeKey();
    const token = await makeToken(await makeKey());
    const r = await call({
      path: `/${a}/siteverify`,
      method: "GET",
      headers: { "x-cap-secret": SECRET, "x-cap-token": token },
    });
    expect(r).toMatchObject({
      status: 404,
      json: { error: "Invalid site key or secret" },
    });
    expect(await db.get(`token:${token}`)).not.toBeNull();
  });

  test("bad requests keep their answers", async () => {
    const sk = await makeKey();
    await db.send("HSET", [`key:${sk}old`, "secretHash", "legacy"]);
    const missing = [400, "Missing required parameters"];
    const invalid = "Invalid site key or secret";
    const cases = [
      [{ method: "GET" }, missing],
      [{ body: {} }, missing],
      [{ body: { secret: SECRET, response: "a:b" } }, missing],
      [{ body: { secret: SECRET, response: `${sk}::b` } }, missing],
      [{ body: { secret: "", response: `${sk}:a:b` } }, missing],
      [{ body: { secret: 1, response: `${sk}:a:b` } }, missing],
      [{ body: { secret: SECRET, response: "nokey:a:b" } }, [404, invalid]],
      [{ body: { secret: "wrong", response: `${sk}:a:b` } }, [403, invalid]],
      [
        { body: { secret: SECRET, response: `${sk}:a:b` } },
        [404, "Token not found"],
      ],
      [
        {
          path: "/zz/siteverify",
          body: { secret: SECRET, response: `${sk}:a:b` },
        },
        [404, invalid],
      ],
    ];
    for (const [req, [status, error]] of cases)
      expect([req, await call(req)]).toMatchObject([
        req,
        { status, json: { success: false, error } },
      ]);
    const old = await call({
      body: { secret: SECRET, response: `${sk}old:a:b` },
    });
    expect(old.status).toBe(403);
    expect(old.json.error).not.toBe(invalid);
  });

  test("valid secrets don't use the caller budget, even with junk tokens", async () => {
    const sk = await makeKey();
    const from = newIp();
    await fill(`sv:ip:${from}`, CALLER_LIMIT.max - 1, CALLER_LIMIT.duration);
    for (let i = 0; i < 3; i++) {
      const r = await call({
        from,
        body: { secret: SECRET, response: `${sk}:junk${i}:x` },
      });
      expect(r.status).toBe(404);
    }
    expect(await callerCount(from)).toBe(CALLER_LIMIT.max - 1);
    const ok = await call({
      from,
      body: { secret: SECRET, response: await makeToken(sk) },
    });
    expect([ok.status, ok.limit]).toEqual([200, String(KEY_LIMIT.max)]);
  });

  test("failed requests count against the caller and get limited", async () => {
    const sk = await makeKey();
    const from = newIp();
    await fill(`sv:ip:${from}`, CALLER_LIMIT.max - 2, CALLER_LIMIT.duration);
    const bad = { secret: "wrong", response: `${sk}:a:b` };
    const first = await call({ from, body: bad });
    expect([first.status, first.limit, first.remaining]).toEqual([
      403,
      String(CALLER_LIMIT.max),
      "1",
    ]);
    expect((await call({ from, body: {} })).status).toBe(400);
    const blocked = await call({ from, body: bad });
    expect([blocked.status, blocked.remaining]).toEqual([429, "0"]);
    expect(await callerCount(from)).toBe(CALLER_LIMIT.max);
  });

  test("a limited caller is refused before the secret or token is checked", async () => {
    const sk = await makeKey({ siteverifyMax: 5, siteverifyDuration: 60_000 });
    const from = newIp();
    await fill(`sv:ip:${from}`, CALLER_LIMIT.max, CALLER_LIMIT.duration);
    const token = await makeToken(sk);
    const r = await call({ from, body: { secret: SECRET, response: token } });
    expect(r.status).toBe(429);
    expect(await db.get(`token:${token}`)).not.toBeNull();
    expect(await counted(`sv:key:${sk}`, 60_000)).toBe(0);
  });

  test("the per key limit applies, keeps the token and spares other keys", async () => {
    const sk = await makeKey({ siteverifyMax: 2, siteverifyDuration: 60_000 });
    const from = newIp();
    const seen = [];
    for (let i = 0; i < 2; i++) {
      const r = await call({
        from,
        body: { secret: SECRET, response: await makeToken(sk) },
      });
      seen.push([r.status, r.limit, r.remaining]);
    }
    expect(seen).toEqual([
      [200, "2", "1"],
      [200, "2", "0"],
    ]);
    const token = await makeToken(sk);
    const blocked = await call({
      from,
      body: { secret: SECRET, response: token },
    });
    expect(blocked).toMatchObject({
      status: 429,
      json: { success: false, error: "Rate limit exceeded" },
    });
    expect(await db.get(`token:${token}`)).not.toBeNull();
    expect(await callerCount(from)).toBe(0);
    const other = await makeKey();
    const fine = await call({
      from,
      body: { secret: SECRET, response: await makeToken(other) },
    });
    expect(fine.status).toBe(200);
  });

  test("OpenAPI lists GET and the headers", async () => {
    const docs = new Elysia().use(swagger()).use(siteverifyServer);
    const spec = await (
      await docs.handle(new Request("http://localhost/swagger/json"))
    ).json();
    const route = Object.entries(spec.paths).find(([p]) =>
      p.endsWith("/siteverify"),
    )[1];
    const names = route.get.parameters.map((p) => `${p.in}:${p.name}`);
    expect(names).toEqual(
      expect.arrayContaining(["header:x-cap-secret", "header:x-cap-token"]),
    );
    expect(route.post).toBeDefined();
  });

  test("the dashboard default matches the server", () => {
    expect(SITEVERIFY_DEFAULT).toEqual(KEY_LIMIT);
  });
}
