import { afterAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { Elysia } from "elysia";
import { defersBlocks, judgeSolve } from "../src/policy/decide.js";
import { agentIgnored } from "../src/policy/signals.js";
import { strictConfig } from "../src/strict.js";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip(`harder puzzle tests skipped (no redis at ${REDIS_URL})`, () => {});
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

  const { invalidateRules } = await import("../src/policy/rules.js");
  const app = new Elysia().use(capServer).use(siteverifyServer);
  const tag = Math.random().toString(16).slice(2, 10);
  const JWT_SECRET = "harder-puzzle-jwt-secret-32-bytes!!!!";
  const SECRET = "harder-puzzle-secret";
  const keys = [];

  const site = async (extra, rules) => {
    const key = `hp${tag}${keys.length}`;
    keys.push(key);
    await db.send("HSET", [
      `key:${key}`,
      "config",
      JSON.stringify({
        protocol: "sha256-pow",
        challengeCount: 10,
        saltSize: 8,
        difficulty: 1,
        instrumentation: false,
        behavior: "off",
        ...extra,
      }),
      "jwtSecret",
      JWT_SECRET,
      "secretHash",
      hashSecret(SECRET),
    ]);
    if (rules) await db.set(`rules:${key}`, JSON.stringify(rules));
    invalidateKeyCache(key);
    invalidateRules();
    return key;
  };

  afterAll(async () => {
    for (const key of keys)
      await db.send("DEL", [`key:${key}`, `rules:${key}`]);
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

  const MARKED = { ce: 1 };
  const asks = { signalActions: { csp_eval_blocked: "harder" } };
  const count = async (key) =>
    (await post(`/${key}/challenge`, {})).body.challenge?.c;
  const paid = { hx: 2 };

  describe("harder puzzles asked for after a solve", () => {
    test("a detection asks for one second puzzle, then lets the visitor in", async () => {
      const key = await site(asks);
      expect(await count(key)).toBe(10);
      const first = await redeem(key, {}, MARKED);
      expect(first.status).toBe(403);
      expect(first.body.reason).toBe("expired");
      expect(await count(key)).toBe(20);
      const second = await redeem(key, {}, MARKED, paid);
      expect(second.status).toBe(200);
      expect(await count(key)).toBe(10);
    });

    test("clean visitors never see it", async () => {
      const key = await site(asks);
      expect((await redeem(key)).status).toBe(200);
      expect(await count(key)).toBe(10);
    });

    test("a puzzle already at its highest difficulty isn't asked for again", async () => {
      const key = await site(asks);
      const r = await redeem(key, {}, MARKED, { hc: 1 });
      expect(r.status).toBe(200);
    });
  });

  describe("which action wins", () => {
    const flags = { riskFlags: ["webdriver_true"] };
    const none = { action: null, flags: [] };
    const judge = (config, result = flags, decision = none) =>
      judgeSolve(config, result, decision, defersBlocks(config));

    test("harder reports what asked for it", () => {
      expect(judge({ harder: ["automation"] }).harder).toBe(
        "detection:automation",
      );
      expect(
        judge({ signalActions: { webdriver_true: "harder" } }).harder,
      ).toBe("signal:webdriver_true");
      expect(judge({}).harder).toBeNull();
    });

    test("allow and block both win over harder", () => {
      const config = { harder: ["automation"] };
      expect(
        judge({ ...config, bypass: ["automation"] }).harder ?? null,
      ).toBeNull();
      expect(
        judge({ ...config, signalActions: { webdriver_true: "block" } }).reason,
      ).toBe("signal:webdriver_true");
    });

    test("a signal's own action wins over its detection", () => {
      expect(
        judge({
          harder: ["automation"],
          signalActions: { webdriver_true: "report" },
        }).harder,
      ).toBeNull();
    });

    test("ignoring automation drops its flags but not a signal with its own action", () => {
      const config = { ignore: ["automation"] };
      expect(judge(config).flags).toEqual([]);
      expect(
        judge({ ...config, signalActions: { webdriver_true: "report" } }).flags,
      ).toEqual(["webdriver_true"]);
    });

    test("ignoring agents keeps the ones with their own action", () => {
      const agent = { detected: true, name: "browser-use", verified: false };
      const config = { ignore: ["agents"] };
      expect(agentIgnored(config, agent)).toBe(true);
      expect(
        agentIgnored(
          { ...config, agentActions: { "browser-use": "report" } },
          agent,
        ),
      ).toBe(false);
      expect(
        agentIgnored({ agentActions: { "browser-use": "off" } }, agent),
      ).toBe(true);
    });

    test("Strict clears both", () => {
      expect(
        strictConfig({ harder: ["agents"], ignore: ["automation"] }),
      ).toMatchObject({ harder: [], ignore: [] });
    });
  });
}
