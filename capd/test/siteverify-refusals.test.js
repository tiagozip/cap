import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  await new RedisClient(REDIS_URL).send("PING", []);
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`siteverify refusals skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { onEvent } = await import("../src/events/index.js");
  const { db } = await import("../src/db.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { reasonLabel, UNPROVEN_CALLS } = await import(
    "../src/policy/reasons.js"
  );

  const app = new Elysia().use(siteverifyServer);
  const SECRET = "sk-the-right-secret";
  const events = [];
  const stop = onEvent((e) => {
    if (e.type === "siteverify") events.push(e);
  });
  let site;

  const newSite = async () => {
    site = `sv_${Math.random().toString(16).slice(2)}`;
    await db.send("HSET", [`key:${site}`, "secretHash", hashSecret(SECRET)]);
    return site;
  };
  const verify = (body, path = "/siteverify") =>
    app
      .handle(
        new Request(`http://localhost${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      )
      .then(async (r) => ({ status: r.status, body: await r.json() }));
  const reasons = () =>
    events.filter((e) => e.site_key === site).map((e) => e.reason);

  beforeAll(newSite);
  beforeEach(newSite);
  afterAll(() => stop?.());

  for (const [name, reason, status, body] of [
    ["a wrong secret", "secret_wrong", 403, { secret: "sk-other" }],
    ["the admin key", "secret_not_a_secret", 403, { secret: "admin-key-123" }],
    ["no secret", "secret_missing", 400, {}],
  ])
    test(`${name} is recorded as ${reason}`, async () => {
      const r = await verify({ response: `${site}:id:token`, ...body });
      expect(r.status).toBe(status);
      expect(reasons()).toEqual([reason]);
      expect(UNPROVEN_CALLS.has(reason)).toBe(true);
      expect(reasonLabel(reason)).not.toBe(reason);
    });

  test("the site key sent as the secret is named", async () => {
    await verify({ response: `${site}:id:token`, secret: site });
    expect(reasons()).toEqual(["secret_is_site_key"]);
  });

  test("a missing token and another key's token are recorded for the key in the address", async () => {
    const path = `/${site}/siteverify`;
    expect((await verify({ secret: SECRET }, path)).status).toBe(400);
    expect(
      (await verify({ secret: SECRET, response: "other:id:token" }, path))
        .status,
    ).toBe(404);
    expect(reasons()).toEqual(["token_missing", "token_other_key"]);
  });

  test("repeats within a minute are recorded once and never hold the secret", async () => {
    for (let i = 0; i < 5; i++)
      await verify({ response: `${site}:id:token`, secret: `sk-guess-${i}` });
    expect(reasons()).toEqual(["secret_wrong"]);
    expect(JSON.stringify(events)).not.toContain("sk-guess");
  });

  const ask = (headers, path = "/siteverify") =>
    app
      .handle(new Request(`http://localhost${path}`, { headers }))
      .then((r) => ({ status: r.status, error: r.headers.get("x-cap-error") }));
  const store = async (id, ms, extra = {}) => {
    const token = `${site}:${id}:token`;
    await db.set(
      `token:${token}`,
      JSON.stringify({ e: Date.now() + ms, ...extra }),
    );
    return token;
  };

  for (const [name, error, headers, path] of [
    ["no token", "missing", () => ({ "x-cap-secret": SECRET })],
    [
      "an empty token",
      "missing",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": "" }),
    ],
    [
      "a malformed token",
      "invalid",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": "junk" }),
    ],
    [
      "another key's token",
      "invalid",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": "other:id:token" }),
    ],
    [
      "a token naming an unknown key",
      "invalid",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": "nokey:id:token" }),
      () => "/siteverify",
    ],
    [
      "a token for another action",
      "invalid",
      async () => ({
        "x-cap-secret": SECRET,
        "x-cap-token": await store("action", 60_000, { ac: "login" }),
        "x-cap-action": "signup",
      }),
    ],
    [
      "an expired token",
      "expired",
      async () => ({
        "x-cap-secret": SECRET,
        "x-cap-token": await store("old", -1000),
      }),
    ],
    [
      "an unknown token",
      "not_found",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": `${site}:id:token` }),
    ],
    ["no secret", "server", () => ({ "x-cap-token": `${site}:id:token` })],
    ["no secret and no token", "server", () => ({})],
    [
      "a wrong secret",
      "server",
      () => ({ "x-cap-secret": "sk-other", "x-cap-token": `${site}:id:token` }),
    ],
    [
      "an outdated secret",
      "server",
      async () => {
        await db.send("HSET", [`key:${site}`, "secretHash", "$argon2id$old"]);
        return { "x-cap-secret": SECRET, "x-cap-token": `${site}:id:token` };
      },
    ],
    [
      "an address with an unknown key",
      "server",
      () => ({ "x-cap-secret": SECRET, "x-cap-token": `${site}:id:token` }),
      () => "/nokey/siteverify",
    ],
    [
      "an address with an unknown key and no token",
      "server",
      () => ({ "x-cap-secret": SECRET }),
      () => "/nokey/siteverify",
    ],
  ])
    test(`header mode answers ${error} for ${name}`, async () => {
      const sent = await headers();
      const at = path?.() ?? `/${site}/siteverify`;
      expect(await ask(sent, at)).toEqual({ status: 403, error });
    });

  test("header mode sends no error on a pass, then not_found for the used token", async () => {
    const headers = {
      "x-cap-secret": SECRET,
      "x-cap-token": await store("good", 60_000),
    };
    const path = `/${site}/siteverify/signup`;
    expect(await ask(headers, path)).toEqual({ status: 200, error: null });
    expect(await ask(headers, path)).toEqual({
      status: 403,
      error: "not_found",
    });
  });

  test("a JSON request never gets the error header", async () => {
    const r = await app.handle(
      new Request("http://localhost/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: SECRET, response: `${site}:id:token` }),
      }),
    );
    expect(r.status).toBe(404);
    expect(r.headers.has("x-cap-error")).toBe(false);
  });

  test("a key that doesn't exist records nothing", async () => {
    const before = events.length;
    const r = await verify({ response: "nokey:id:token", secret: "sk-x" });
    expect(r.status).toBe(404);
    expect(events.length).toBe(before);
  });
}
