import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { Elysia } from "elysia";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
let probeClient;
try {
  probeClient = new RedisClient(REDIS_URL);
  await probeClient.send("PING", []);
  redisAvailable = true;
} catch (e) {
  console.warn(
    "[capd-test] redis not available, skipping integration tests:",
    e.message,
  );
}

if (!redisAvailable) {
  test.skip(`capd integration skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;

  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { db } = await import("../src/db.js");
  const { generateChallenge: cgChallenge } = await import("capjs-core");
  const { createHash } = await import("node:crypto");
  const { setHeaders } = await import("../src/settings-cache.js");

  function sha256Hex(s) {
    return createHash("sha256").update(s).digest("hex");
  }

  const app = new Elysia().use(capServer);
  const SITE_KEY = `test_site_key_${Math.random().toString(16).slice(2)}`;
  const SECRET = "test-jwt-secret-32-bytes-padding-junk-1!";
  const IP = "198.51.100.7";
  const WIDGET_HEADERS = {
    "X-Forwarded-For": IP,
    "User-Agent": "Mozilla/5.0 Chrome/120",
  };

  setHeaders({ ipHeader: "X-Forwarded-For", countryHeader: "", asnHeader: "" });

  beforeAll(async () => {
    const config = {
      challengeCount: 3,
      saltSize: 16,
      difficulty: 2,
      instrumentation: false,
    };
    await db.send("HSET", [
      `key:${SITE_KEY}`,
      "config",
      JSON.stringify(config),
      "jwtSecret",
      SECRET,
    ]);
  });

  afterAll(async () => {
    await db.send("DEL", [`key:${SITE_KEY}`]);
    const keys = await db.send("KEYS", [`metrics:*:${SITE_KEY}`]);
    if (Array.isArray(keys) && keys.length > 0) {
      await db.send("DEL", keys);
    }
  });

  function solve(challenges) {
    const solutions = [];
    for (const [salt, target] of challenges) {
      let n = 0;
      while (true) {
        const hash = sha256Hex(salt + n);
        if (hash.startsWith(target)) {
          solutions.push(n);
          break;
        }
        n++;
        if (n > 1_000_000) throw new Error("solver gave up");
      }
    }
    return solutions;
  }

  describe("capd /:siteKey/challenge", () => {
    test("issues a JWT challenge", async () => {
      const res = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/challenge`, {
          method: "POST",
          headers: WIDGET_HEADERS,
        }),
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.challenge).toHaveLength(3);
      expect(body.challenge[0][0]).toMatch(/^[0-9a-f]{16}$/);
      expect(body.challenge[0][1]).toMatch(/^[0-9a-f]{2}$/);
      expect(typeof body.token).toBe("string");
      expect(body.token.split(".")).toHaveLength(3);
      expect(body.expires).toBeGreaterThan(Date.now());
    });

    test("returns 404 for unknown site key", async () => {
      const res = await app.handle(
        new Request("http://localhost/nonexistent_key/challenge", {
          method: "POST",
          headers: WIDGET_HEADERS,
        }),
      );
      expect(res.status).toBe(404);
    });

    test("serves cached key config until the cache is invalidated", async () => {
      const issue = () =>
        app
          .handle(
            new Request(`http://localhost/${SITE_KEY}/challenge`, {
              method: "POST",
              headers: WIDGET_HEADERS,
            }),
          )
          .then((r) => r.json());
      const base = {
        challengeCount: 3,
        saltSize: 16,
        difficulty: 2,
        instrumentation: false,
      };
      invalidateKeyCache(SITE_KEY);
      expect((await issue()).challenge).toHaveLength(3);
      await db.send("HSET", [
        `key:${SITE_KEY}`,
        "config",
        JSON.stringify({ ...base, challengeCount: 5 }),
      ]);
      try {
        expect((await issue()).challenge).toHaveLength(3);
        invalidateKeyCache(SITE_KEY);
        expect((await issue()).challenge).toHaveLength(5);
      } finally {
        await db.send("HSET", [
          `key:${SITE_KEY}`,
          "config",
          JSON.stringify(base),
        ]);
        invalidateKeyCache(SITE_KEY);
      }
    });
  });

  describe("capd /:siteKey/redeem", () => {
    test("rejects invalid solutions", async () => {
      const res = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/challenge`, {
          method: "POST",
          headers: WIDGET_HEADERS,
        }),
      );
      const ch = await res.json();
      const bogus = [0, 0, 0];
      const r = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/redeem`, {
          method: "POST",
          headers: { ...WIDGET_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({ token: ch.token, solutions: bogus }),
        }),
      );
      expect(r.status).toBe(403);
    });

    test("accepts valid solutions and returns a redeem token", async () => {
      const ch = await app
        .handle(
          new Request(`http://localhost/${SITE_KEY}/challenge`, {
            method: "POST",
            headers: WIDGET_HEADERS,
          }),
        )
        .then((r) => r.json());
      const solutions = solve(ch.challenge);
      const r = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/redeem`, {
          method: "POST",
          headers: { ...WIDGET_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({ token: ch.token, solutions }),
        }),
      );
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.success).toBe(true);
      expect(body.token.startsWith(`${SITE_KEY}:`)).toBe(true);
      const ttl = await db.send("TTL", [`token:${body.token}`]);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(2 * 60 * 60);
    }, 30_000);

    test("rejects a valid challenge without request binding data", async () => {
      const ch = await cgChallenge(SECRET, {
        challengeCount: 1,
        challengeSize: 8,
        challengeDifficulty: 1,
        scope: SITE_KEY,
      });
      const r = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/redeem`, {
          method: "POST",
          headers: { ...WIDGET_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({
            token: ch.token,
            solutions: solve(ch.challenge),
          }),
        }),
      );
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "Invalid challenge token" });
    });

    test("rejects replay (already_redeemed)", async () => {
      const ch = await app
        .handle(
          new Request(`http://localhost/${SITE_KEY}/challenge`, {
            method: "POST",
            headers: WIDGET_HEADERS,
          }),
        )
        .then((r) => r.json());
      const solutions = solve(ch.challenge);
      const a = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/redeem`, {
          method: "POST",
          headers: { ...WIDGET_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({ token: ch.token, solutions }),
        }),
      );
      expect(a.status).toBe(200);
      const b = await app.handle(
        new Request(`http://localhost/${SITE_KEY}/redeem`, {
          method: "POST",
          headers: { ...WIDGET_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({ token: ch.token, solutions }),
        }),
      );
      expect(b.status).toBe(403);
    }, 30_000);

    test("legacy rsw keys are served hashwx challenges", async () => {
      const legacyKey = `rsw_site_key_${Math.random().toString(16).slice(2)}`;
      await db.send("HSET", [
        `key:${legacyKey}`,
        "config",
        JSON.stringify({ rsw: true, rswT: 10_000, instrumentation: false }),
        "jwtSecret",
        SECRET,
      ]);
      try {
        const ch = await app
          .handle(
            new Request(`http://localhost/${legacyKey}/challenge`, {
              method: "POST",
              headers: WIDGET_HEADERS,
            }),
          )
          .then((r) => r.json());
        expect(ch.format).toBe(2);
        expect(ch.challenges[0].protocol).toBe("hashwx");
      } finally {
        await db.send("DEL", [`key:${legacyKey}`]);
      }
    });

    test("rejects scope mismatch (token from another site key)", async () => {
      const otherKey = `other_site_key_${Math.random().toString(16).slice(2)}`;
      await db.send("HSET", [
        `key:${otherKey}`,
        "config",
        JSON.stringify({}),
        "jwtSecret",
        SECRET,
      ]);
      try {
        const challengeFromOther = await cgChallenge(SECRET, {
          challengeCount: 1,
          challengeSize: 4,
          challengeDifficulty: 1,
          scope: otherKey,
        });
        const r = await app.handle(
          new Request(`http://localhost/${SITE_KEY}/redeem`, {
            method: "POST",
            headers: {
              ...WIDGET_HEADERS,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              token: challengeFromOther.token,
              solutions: [0],
            }),
          }),
        );
        expect(r.status).toBe(403);
      } finally {
        await db.send("DEL", [`key:${otherKey}`]);
      }
    });
  });
}
