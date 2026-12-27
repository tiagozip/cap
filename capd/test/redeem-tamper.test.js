import { afterAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`redeem tamper tests skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { db } = await import("../src/db.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { generateChallenge, generateInstrumentation } = await import(
    "capjs-core"
  );
  const { instrPayload } = await import("./fixtures/instr-payload.js");

  const app = new Elysia().use(capServer).use(siteverifyServer);
  const tag = Math.random().toString(16).slice(2, 10);
  const SITE_A = `ta${tag}`;
  const SITE_B = `${SITE_A}b`;
  const SITE_AGENTS = `${SITE_A}g`;
  const SITE_ALLOW = `${SITE_A}w`;
  const JWT_SECRET = "redeem-tamper-jwt-secret-32-bytes!!!!";
  const SECRET_A = "redeem-tamper-secret-a";
  const SECRET_B = "redeem-tamper-secret-b";

  for (const [key, secret, extra] of [
    [SITE_A, SECRET_A],
    [SITE_B, SECRET_B],
    [SITE_AGENTS, SECRET_A, { blockAgents: "all" }],
    [
      SITE_ALLOW,
      SECRET_A,
      {
        blockAutomatedBrowsers: true,
        signalActions: { csp_eval_blocked: "allow" },
      },
    ],
  ]) {
    await db.send("HSET", [
      `key:${key}`,
      "config",
      JSON.stringify({
        protocol: "sha256-pow",
        challengeCount: 1,
        saltSize: 8,
        difficulty: 1,
        instrumentation: true,
        behavior: "off",
        ...extra,
      }),
      "jwtSecret",
      JWT_SECRET,
      "secretHash",
      hashSecret(secret),
    ]);
    invalidateKeyCache(key);
  }

  afterAll(async () => {
    await db.send("DEL", [
      `key:${SITE_A}`,
      `key:${SITE_B}`,
      `key:${SITE_AGENTS}`,
      `key:${SITE_ALLOW}`,
    ]);
  });

  const post = async (path, body, raw) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: raw ?? JSON.stringify(body),
      }),
    );
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  async function redeem(siteKey, extra = {}, fields = {}, claims) {
    let meta;
    const ch = await generateChallenge(JWT_SECRET, {
      ...(claims && { extra: claims }),
      format: 2,
      protocols: ["instrumentation"],
      scope: siteKey,
      instrumentation: { obfuscationLevel: 1 },
      instrumentationGenerator: async (o) => {
        meta = await generateInstrumentation(o);
        return meta;
      },
    });
    const instr = instrPayload(meta, {
      v: 1,
      el: 0,
      p: null,
      vp: null,
      hp: {},
      ag: [],
      ia: null,
      bh: null,
      ...fields,
    });
    return post(`/${siteKey}/redeem`, {
      token: ch.token,
      solutions: [{ instr }],
      ...extra,
    });
  }

  describe("redeem and siteverify tampering", () => {
    test("a redeem token verifies exactly once", async () => {
      const r = await redeem(SITE_A);
      expect(r.status).toBe(200);
      const first = await post("/siteverify", {
        secret: SECRET_A,
        response: r.body.token,
      });
      expect(first.body.success).toBe(true);
      const second = await post("/siteverify", {
        secret: SECRET_A,
        response: r.body.token,
      });
      expect(second.body.success).toBe(false);
    });

    test("a proxy verifies through headers, and every failure is a 403", async () => {
      const r = await redeem(SITE_A);
      const check = async (method, headers) => {
        const res = await app.handle(
          new Request(`http://localhost/${SITE_A}/siteverify`, {
            method,
            headers,
          }),
        );
        return {
          status: res.status,
          cache: res.headers.get("cache-control"),
          body: await res.json(),
        };
      };
      for (const headers of [
        {},
        { "x-cap-secret": SECRET_A, "x-cap-token": "junk" },
        { "x-cap-secret": SECRET_B, "x-cap-token": r.body.token },
        { "x-cap-secret": SECRET_A, "x-cap-token": `${SITE_A}:x:y` },
      ]) {
        const res = await check("GET", headers);
        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.cache).toBe("no-store");
      }
      const ok = await check("GET", {
        "x-cap-secret": SECRET_A,
        "x-cap-token": r.body.token,
      });
      expect(ok.status).toBe(200);
      expect(ok.body.success).toBe(true);
      expect(ok.cache).toBe("no-store");
      const again = await check("POST", {
        "x-cap-secret": SECRET_A,
        "x-cap-token": r.body.token,
      });
      expect(again.status).toBe(403);
    });

    test("siteverify only answers on siteverify paths", async () => {
      for (const method of ["GET", "POST"])
        for (const path of ["/swagger", `/${SITE_A}`, "/server"]) {
          const res = await app.handle(
            new Request(`http://localhost${path}`, { method }),
          );
          expect(res.status).toBe(404);
        }
    });

    test("an ext_authz proxy that appends the request path still verifies", async () => {
      const r = await redeem(SITE_A);
      const send = (path, method, token, body) =>
        app.handle(
          new Request(`http://localhost${path}`, {
            method,
            headers: {
              "x-cap-secret": SECRET_A,
              "x-cap-token": token,
              "content-type": "application/json",
            },
            body,
          }),
        );
      const bad = await send(
        `/${SITE_B}/siteverify/signup`,
        "POST",
        r.body.token,
      );
      expect(bad.status).toBe(403);
      const ok = await send(
        `/${SITE_A}/siteverify/signup/step`,
        "PUT",
        r.body.token,
        JSON.stringify({ secret: "x", response: "y" }),
      );
      expect(ok.status).toBe(200);
      expect((await ok.json()).success).toBe(true);
      const again = await send(`/siteverify/signup`, "DELETE", r.body.token);
      expect(again.status).toBe(403);
    });

    test("the challenge route signs a valid action and drops anything else", async () => {
      const claimsOf = async (q) => {
        const r = await post(`/${SITE_A}/challenge${q}`, {});
        return JSON.parse(
          Buffer.from(r.body.token.split(".")[1], "base64url").toString(),
        ).x;
      };
      expect((await claimsOf("?action=signup/step_2.v1"))?.a).toBe(
        "signup/step_2.v1",
      );
      for (const bad of [
        "",
        "?action=",
        "?action=a%20b",
        `?action=${"x".repeat(65)}`,
      ])
        expect((await claimsOf(bad))?.a).toBeUndefined();
    });

    test("siteverify returns the action and rejects a mismatched one", async () => {
      const verify = (token, more = {}, headers) =>
        headers
          ? app
              .handle(
                new Request(`http://localhost/${SITE_A}/siteverify`, {
                  headers: {
                    "x-cap-secret": SECRET_A,
                    "x-cap-token": token,
                    ...headers,
                  },
                }),
              )
              .then(async (res) => ({
                status: res.status,
                body: await res.json(),
              }))
          : post("/siteverify", { secret: SECRET_A, response: token, ...more });
      const solve = async (a) =>
        (await redeem(SITE_A, {}, {}, a ? { a } : undefined)).body.token;

      const plain = await verify(await solve("login"));
      expect(plain.body).toMatchObject({ success: true, action: "login" });
      expect(
        (await verify(await solve("login"), { action: "login" })).status,
      ).toBe(200);
      const wrong = await verify(await solve("newsletter"), {
        action: "login",
      });
      expect(wrong.status).toBe(403);
      expect(wrong.body.error).toBe("Action mismatch");
      expect((await verify(await solve(), { action: "login" })).status).toBe(
        403,
      );
      const noAction = await verify(await solve());
      expect(noAction.body.success).toBe(true);
      expect(noAction.body.action).toBeUndefined();
      expect(
        (await verify(await solve("login"), {}, { "x-cap-action": "login" }))
          .status,
      ).toBe(200);
      expect(
        (await verify(await solve("signup"), {}, { "x-cap-action": "login" }))
          .status,
      ).toBe(403);
    });

    test("json bodies keep their status codes", async () => {
      const res = await post(`/${SITE_A}/siteverify`, {
        secret: SECRET_A,
        response: `${SITE_A}:x:y`,
      });
      expect(res.status).toBe(404);
    });

    test("a token cannot be verified with another key's secret or path", async () => {
      const r = await redeem(SITE_A);
      const wrongSecret = await post("/siteverify", {
        secret: SECRET_B,
        response: r.body.token,
      });
      expect(wrongSecret.body.success).toBe(false);
      const wrongPath = await post(`/${SITE_B}/siteverify`, {
        secret: SECRET_A,
        response: r.body.token,
      });
      expect(wrongPath.body.success).toBe(false);
      const prefixPath = await post(`/${SITE_A}/siteverify`, {
        secret: SECRET_B,
        response: `${SITE_B}:${r.body.token.split(":").slice(1).join(":")}`,
      });
      expect(prefixPath.body.success).toBe(false);
      const ok = await post(`/${SITE_A}/siteverify`, {
        secret: SECRET_A,
        response: r.body.token,
      });
      expect(ok.body.success).toBe(true);
    });

    test("a token issued for one site key does not verify under a key it prefixes", async () => {
      const r = await redeem(SITE_B);
      const res = await post(`/${SITE_A}/siteverify`, {
        secret: SECRET_B,
        response: r.body.token,
      });
      expect(res.body.success).toBe(false);
    });

    test("a challenge for one site key cannot be redeemed on another", async () => {
      let meta;
      const ch = await generateChallenge(JWT_SECRET, {
        challengeCount: 1,
        challengeSize: 8,
        challengeDifficulty: 1,
        scope: SITE_A,
        instrumentationGenerator: async (o) => {
          meta = await generateInstrumentation(o);
          return meta;
        },
      });
      expect(meta).toBeUndefined();
      const r = await post(`/${SITE_B}/redeem`, {
        token: ch.token,
        solutions: [0],
      });
      expect(r.status).toBe(403);
    });

    test("expired and malformed records fail", async () => {
      const expired = `${SITE_A}:old:${tag}`;
      await db.set(`token:${expired}`, JSON.stringify({ e: Date.now() - 1 }));
      expect(
        (await post("/siteverify", { secret: SECRET_A, response: expired }))
          .body.success,
      ).toBe(false);
      const noExpiry = `${SITE_A}:none:${tag}`;
      await db.set(`token:${noExpiry}`, JSON.stringify({ f: [] }));
      expect(
        (await post("/siteverify", { secret: SECRET_A, response: noExpiry }))
          .body.success,
      ).toBe(false);
      const legacyNaN = `${SITE_A}:nan:${tag}`;
      await db.set(`token:${legacyNaN}`, "soon");
      expect(
        (await post("/siteverify", { secret: SECRET_A, response: legacyNaN }))
          .body.success,
      ).toBe(false);
    });

    test("non-string or malformed responses are rejected", async () => {
      for (const response of [
        ["a", "b"],
        { toString: "x" },
        123,
        `${SITE_A}::x`,
        `${SITE_A}:x`,
        `${SITE_A}:x:y:z`,
      ]) {
        const r = await post("/siteverify", { secret: SECRET_A, response });
        expect(r.body.success).toBe(false);
      }
      const r = await post("/siteverify", {
        secret: [SECRET_A],
        response: `${SITE_A}:x:y`,
      });
      expect(r.body.success).toBe(false);
    });

    test("a redeem body over 256 KB is refused before parsing", async () => {
      const r = await post(
        `/${SITE_A}/redeem`,
        null,
        JSON.stringify({ token: "x", pad: "y".repeat(300 * 1024) }),
      );
      expect(r.status).toBe(413);
    });

    test("fields outside the bound result do not reach siteverify", async () => {
      const r = await redeem(SITE_A, {
        behavior: { v: 1, a: { k: 2 } },
        interactions: { version: 1, syntheticClicks: 9 },
        riskFlags: ["x"],
      });
      expect(r.status).toBe(200);
      const v = await post("/siteverify", {
        secret: SECRET_A,
        response: r.body.token,
      });
      expect(v.body.success).toBe(true);
      expect(
        (v.body.riskFlags ?? []).filter((f) => f !== "probe_incomplete"),
      ).toEqual([]);
      expect(v.body.behavior).toBeUndefined();
    });

    test("a token with anything after its signature is not a valid token", async () => {
      const key = `${SITE_A}m`;
      await db.send("HSET", [
        `key:${key}`,
        "config",
        JSON.stringify({
          protocol: "sha256-pow",
          challengeCount: 1,
          saltSize: 8,
          difficulty: 6,
          instrumentation: false,
          behavior: "off",
        }),
        "jwtSecret",
        JWT_SECRET,
      ]);
      invalidateKeyCache(key);
      const { body } = await post(`/${key}/challenge`, {});
      const plain = await post(`/${key}/redeem`, {
        token: body.token,
        solutions: [1],
      });
      expect(plain.body.error).toBe("Invalid solution");
      for (const junk of ["!$~abc", "AAAA", "=", " "]) {
        const r = await post(`/${key}/redeem`, {
          token: `${body.token}${junk}`,
          solutions: [1],
        });
        expect(r.status).toBe(403);
        expect(r.body.error).toBe("Invalid challenge token");
      }
      await db.send("DEL", [`key:${key}`]);
    });

    test("a browser check that couldn't run keeps the reason the widget sent", async () => {
      const { onEvent } = await import("../src/events/index.js");
      const { createHash } = await import("node:crypto");
      const events = [];
      const stop = onEvent((e) => events.push(e));
      const hex = (seed, length) => {
        let state = 2166136261;
        for (const c of seed)
          state = Math.imul(state ^ c.charCodeAt(0), 16777619);
        state >>>= 0;
        let out = "";
        while (out.length < length) {
          state ^= state << 13;
          state ^= state >>> 17;
          state ^= state << 5;
          state >>>= 0;
          out += state.toString(16).padStart(8, "0");
        }
        return out.slice(0, length);
      };
      const send = async (extra) => {
        const { body } = await post(`/${SITE_A}/challenge`, {});
        const salt = hex(`${body.token}1`, 8);
        const target = hex(`${body.token}1d`, 1);
        let nonce = 0;
        while (
          !createHash("sha256")
            .update(salt + nonce)
            .digest("hex")
            .startsWith(target)
        )
          nonce++;
        const r = await post(`/${SITE_A}/redeem`, {
          token: body.token,
          solutions: [nonce],
          ...extra,
        });
        expect(r.status).toBe(403);
        expect(r.body.success).not.toBe(true);
        expect(r.body.token).toBeUndefined();
        expect(r.body.instr_error).toBe(true);
        return events.findLast((e) => e.type === "redeem").reason;
      };
      try {
        expect(await send({ instr_error: "csp_blocked" })).toBe(
          "instr_csp_blocked",
        );
        expect(await send({ instr_error: "made up" })).toBe("instr_failed");
        expect(await send({})).toBe("instr_missing");
      } finally {
        stop();
      }
    });

    test("agent-blocking keys reject isolated and legacy frames without behavior scoring", async () => {
      expect((await redeem(SITE_A, {}, { is: 1 })).status).toBe(200);
      const isolated = await redeem(SITE_AGENTS, {}, { is: 1 });
      expect(isolated.status).toBe(403);
      expect(isolated.body.reason).toBe("instr_isolated");
      const legacy = await redeem(SITE_AGENTS, {}, { lw: 1 });
      expect(legacy.status).toBe(403);
      expect(legacy.body.reason).toBe("instr_widget_outdated");
      expect((await redeem(SITE_AGENTS)).status).toBe(200);
    });

    test("an allowed signal gets a solve through a key that blocks automation", async () => {
      const { body } = await post(`/${SITE_ALLOW}/challenge`, {});
      const claims = JSON.parse(
        Buffer.from(body.token.split(".")[1], "base64url").toString(),
      );
      expect(claims.x.df).toBe(1);
      const blocked = await redeem(SITE_ALLOW, {}, {}, { df: 1 });
      expect(blocked.status).toBe(403);
      expect(blocked.body.reason).toBe("automated_browser_detected");
      const allowed = await redeem(SITE_ALLOW, {}, { ce: 1 }, { df: 1 });
      expect(allowed.status).toBe(200);
      expect(allowed.body.token).toBeString();
    });
  });
}
