import { afterAll, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { RedisClient } from "bun";
import { generateChallenge, generateInstrumentation } from "capjs-core";
import { Elysia } from "elysia";
import { instrPayload } from "./fixtures/instr-payload.js";

let redisAvailable = false;
try {
  const probe = new RedisClient(
    process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379",
  );
  await probe.send("PING", []);
  probe.close();
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip("interaction routes require Redis", () => {});
} else {
  process.env.ADMIN_KEY ||= "local-interaction-test-admin";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { capServer } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia()
    .use(auth)
    .use(server)
    .use(capServer)
    .use(siteverifyServer);
  const created = [];
  const call = async (
    path,
    body,
    authorization,
    method = "POST",
    headers = {},
  ) =>
    (
      await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          headers: {
            "content-type": "application/json",
            "user-agent": "Mozilla/5.0 Chrome/120",
            ...(authorization && { authorization }),
            ...headers,
          },
          ...(body && { body: JSON.stringify(body) }),
        }),
      )
    ).json();
  const issueBound = async (secret, siteKey, instrumentation) => {
    let meta;
    const challenge = await generateChallenge(secret, {
      format: 2,
      protocols: ["instrumentation"],
      scope: siteKey,
      instrumentation,
      instrumentationGenerator: async (o) => {
        meta = await generateInstrumentation(o);
        return meta;
      },
    });
    const solve = (ia, p = null) =>
      instrPayload(meta, {
        v: 1,
        el: 0,
        p,
        vp: null,
        hp: {},
        ag: [],
        ia,
        bh: null,
      });
    return { challenge, meta, solve };
  };
  const login = await call("/auth/login", { admin_key: process.env.ADMIN_KEY });
  const authorization = `Bearer ${btoa(JSON.stringify({ token: login.session_token, hash: login.hashed_token }))}`;
  afterAll(async () => {
    for (const key of created)
      await call(
        `/server/keys/${key.siteKey}`,
        undefined,
        authorization,
        "DELETE",
      );
    await db.del(`session:${login.hashed_token}`);
    await db.srem("sessions", login.hashed_token);
  });

  test("HashWX defaults, interaction opt-in persistence and generated observation", async () => {
    const key = await call(
      "/server/keys",
      { level: "balanced", name: "interaction-default-test" },
      authorization,
    );
    created.push(key);
    let config = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
    expect(config.protocol).toBe("hashwx");
    expect(config.detectAutomatedInteractions).toBe(false);
    await call(
      `/server/keys/${key.siteKey}/config`,
      { instrumentation: true, detectAutomatedInteractions: true },
      authorization,
      "PUT",
    );
    config = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
    expect(config.detectAutomatedInteractions).toBe(true);
    const challenge = await call(`/${key.siteKey}/challenge`, {});
    const blob = challenge.challenges.find(
      (part) => part.protocol === "instrumentation",
    ).payload.blob;
    expect(inflateRawSync(Buffer.from(blob, "base64")).toString()).toContain(
      "cap:finalize",
    );
    await call(
      `/server/keys/${key.siteKey}/config`,
      { detectAutomatedInteractions: false },
      authorization,
      "PUT",
    );
    config = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
    expect(config.detectAutomatedInteractions).toBe(false);
  });

  test("siteverify authenticates reports, consumes tokens and accepts legacy storage", async () => {
    const key = await call(
      "/server/keys",
      {
        level: "balanced",
        name: "interaction-report-test",
        instrumentation: true,
        detectAutomatedInteractions: true,
      },
      authorization,
    );
    created.push(key);
    const jwtSecret = await db.hget(`key:${key.siteKey}`, "jwtSecret");
    const { challenge, solve } = await issueBound(jwtSecret, key.siteKey, {
      detectAutomatedInteractions: true,
    });
    const redeemed = await call(`/${key.siteKey}/redeem`, {
      token: challenge.token,
      solutions: [{ instr: solve([3, 0]) }],
    });
    expect(redeemed.success).toBe(true);
    expect(
      (
        await call("/siteverify", {
          secret: "wrong-secret",
          response: redeemed.token,
        })
      ).success,
    ).toBe(false);
    expect(
      await call("/siteverify", {
        secret: key.secretKey,
        response: redeemed.token,
      }),
    ).toEqual({
      success: true,
      riskFlags: expect.arrayContaining(["interaction_synthetic_clicks"]),
    });
    expect(
      (
        await call("/siteverify", {
          secret: key.secretKey,
          response: redeemed.token,
        })
      ).success,
    ).toBe(false);
    const legacyToken = `${key.siteKey}:legacy:test`;
    await db.set(`token:${legacyToken}`, String(Date.now() + 60_000));
    expect(
      await call("/siteverify", {
        secret: key.secretKey,
        response: legacyToken,
      }),
    ).toEqual({ success: true });
  });
  test("counts sent outside the bound result are rejected", async () => {
    const key = await call(
      "/server/keys",
      {
        level: "balanced",
        name: "interaction-unbound-test",
        instrumentation: true,
      },
      authorization,
    );
    created.push(key);
    const secret = await db.hget(`key:${key.siteKey}`, "jwtSecret");
    const { challenge, solve } = await issueBound(secret, key.siteKey, {
      detectAutomatedInteractions: true,
    });
    const result = await call(`/${key.siteKey}/redeem`, {
      token: challenge.token,
      solutions: [
        {
          instr: {
            ...solve([0, 0]),
            interactions: { version: 1, syntheticClicks: 9 },
          },
        },
      ],
    });
    expect(result.success).not.toBe(true);
    expect(result.reason).toBe("failed_challenge");
  });

  test("interaction blocking returns a rejection and permits no-input solves", async () => {
    const key = await call(
      "/server/keys",
      {
        level: "balanced",
        name: "interaction-block-test",
        instrumentation: true,
        blockAutomatedInteractions: true,
      },
      authorization,
    );
    created.push(key);
    const config = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
    expect(config.blockAutomatedInteractions).toBe(true);
    const issued = await call(`/${key.siteKey}/challenge`, {});
    const blob = issued.challenges.find(
      (part) => part.protocol === "instrumentation",
    ).payload.blob;
    expect(inflateRawSync(Buffer.from(blob, "base64")).toString()).toContain(
      "cap:finalize",
    );
    const secret = await db.hget(`key:${key.siteKey}`, "jwtSecret");
    for (const count of [3, 0]) {
      const { challenge, solve } = await issueBound(secret, key.siteKey, {
        blockAutomatedInteractions: true,
        detectAutomatedInteractions: true,
      });
      const result = await call(`/${key.siteKey}/redeem`, {
        token: challenge.token,
        solutions: [{ instr: solve([count, 0]) }],
      });
      if (count) expect(result.reason).toBe("automated_interaction_detected");
      else expect(result.success).toBe(true);
    }
  });

  test("a browser that randomizes its canvas gets no pawprint marker", async () => {
    const key = await call(
      "/server/keys",
      {
        level: "balanced",
        name: "randomized-pawprint-test",
        instrumentation: true,
      },
      authorization,
    );
    created.push(key);
    const stored = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
    await db.send("HSET", [
      `key:${key.siteKey}`,
      "config",
      JSON.stringify({ ...stored, account: { enabled: true } }),
    ]);
    const jwtSecret = await db.hget(`key:${key.siteKey}`, "jwtSecret");
    const ok = (v) => ({ s: 0, v });
    const sg = Object.fromEntries(
      [
        "platform",
        "hardwareConcurrency",
        "timezone",
        "languages",
        "touchSupport",
        "intlLocale",
        "mathResults",
        "fontList",
        "vendor",
        "vendorGlobals",
        "monochromeDepth",
        "nanSignByte",
        "oscpu",
        "deviceMemory",
        "pdfViewerEnabled",
        "cssTrigonometry",
        "radioFontFamily",
      ].map((name) => [name, ok(name === "hardwareConcurrency" ? 8 : name)]),
    );
    sg.webglRenderer = ok("ANGLE (Apple, Apple M1)");
    sg.webgl2Limits = ok([16384]);
    const probe = (cv) => ({
      mainNav: { platform: "MacIntel" },
      workerNav: { hc: 8 },
      maxTouchPoints: 0,
      cv,
      sg,
    });
    const marker = async (cv) => {
      const { challenge, solve } = await issueBound(jwtSecret, key.siteKey, {});
      const redeemed = await call(`/${key.siteKey}/redeem`, {
        token: challenge.token,
        solutions: [{ instr: solve([0, 0], probe(cv)) }],
      });
      expect(redeemed.success).toBe(true);
      const record = JSON.parse(await db.get(`token:${redeemed.token}`));
      return record.fr ?? null;
    };
    expect(await marker([1, 3])).toBeString();
    expect(await marker([0, 200])).toBeNull();
  });

  test("a Windows touch laptop keeps its pawprint across networks, an iPad doesn't", async () => {
    const { getHeaders, setHeaders } = await import("../src/settings-cache.js");
    const saved = getHeaders();
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "x-test-asn" });
    try {
      const key = await call(
        "/server/keys",
        {
          level: "balanced",
          name: "touch-pawprint-test",
          instrumentation: true,
        },
        authorization,
      );
      created.push(key);
      const stored = JSON.parse(await db.hget(`key:${key.siteKey}`, "config"));
      await db.send("HSET", [
        `key:${key.siteKey}`,
        "config",
        JSON.stringify({ ...stored, account: { enabled: true } }),
      ]);
      const jwtSecret = await db.hget(`key:${key.siteKey}`, "jwtSecret");
      const ok = (v) => ({ s: 0, v });
      const sg = Object.fromEntries(
        [
          "platform",
          "hardwareConcurrency",
          "languages",
          "touchSupport",
          "intlLocale",
          "mathResults",
          "fontList",
          "vendor",
          "vendorGlobals",
          "monochromeDepth",
          "nanSignByte",
          "oscpu",
          "deviceMemory",
          "pdfViewerEnabled",
          "cssTrigonometry",
          "radioFontFamily",
        ].map((name) => [name, ok(name === "hardwareConcurrency" ? 8 : name)]),
      );
      sg.webglRenderer = ok("ANGLE (Intel, Intel(R) Iris(R) Xe)");
      sg.webgl2Limits = ok([16384]);
      const marker = async (ua, asn) => {
        const { challenge, solve } = await issueBound(
          jwtSecret,
          key.siteKey,
          {},
        );
        const redeemed = await call(
          `/${key.siteKey}/redeem`,
          {
            token: challenge.token,
            solutions: [
              {
                instr: solve([0, 0], {
                  mainNav: { platform: "Win32" },
                  workerNav: { hc: 8 },
                  maxTouchPoints: 10,
                  cv: [1, 3],
                  sg,
                }),
              },
            ],
          },
          undefined,
          "POST",
          { "user-agent": ua, "x-test-asn": asn },
        );
        expect(redeemed.success).toBe(true);
        return JSON.parse(await db.get(`token:${redeemed.token}`)).fr;
      };
      const windows =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
      const ipad =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
      expect(await marker(windows, "3352")).toBe(
        await marker(windows, "12430"),
      );
      expect(await marker(ipad, "3352")).not.toBe(await marker(ipad, "12430"));
    } finally {
      setHeaders(saved);
    }
  });
}
