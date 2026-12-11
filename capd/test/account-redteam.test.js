import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { RedisClient } from "bun";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip("account redteam skipped (no redis)", () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  const { Elysia } = await import("elysia");
  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { accountServer } = await import("../src/account/routes.js");
  const { db } = await import("../src/db.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { setHeaders } = await import("../src/settings-cache.js");

  const app = new Elysia()
    .use(capServer)
    .use(siteverifyServer)
    .use(accountServer);
  const SK = `redt${Math.random().toString(16).slice(2, 10)}`;
  const SECRET = "account-redteam-secret-0123456789abcd";
  const JWT = "account-redteam-jwt-secret-32-bytes!";

  const prng = (seed, length) => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    let state = h >>> 0;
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
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const solve = (token, { c, s, d }) =>
    Array.from({ length: c }, (_, i) => {
      const salt = prng(`${token}${i + 1}`, s);
      const target = prng(`${token}${i + 1}d`, d);
      let n = 0;
      while (!sha(salt + n).startsWith(target)) n++;
      return n;
    });

  const post = (path, body, headers = {}) =>
    app.handle(
      new Request(`http://localhost/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body ?? {}),
      }),
    );

  const visitor = (ip, country = "PT", net = 64500) => ({
    "x-forwarded-for": ip,
    "x-country": country,
    "x-asn": String(net),
  });

  const plainToken = async (headers, device) => {
    const ch = await (await post(`${SK}/challenge`, {}, headers)).json();
    return (
      await post(
        `${SK}/redeem`,
        {
          token: ch.token,
          solutions: solve(ch.token, ch.challenge),
          ...(device && { device }),
        },
        headers,
      )
    ).json();
  };

  const boundToken = (headers, _account, device) => plainToken(headers, device);

  const verify = async (response, account) =>
    (await post("siteverify", { secret: SECRET, response, account })).json();

  beforeAll(async () => {
    setHeaders({
      ipHeader: "X-Forwarded-For",
      countryHeader: "X-Country",
      asnHeader: "X-Asn",
    });
    await db.send("HSET", [
      `key:${SK}`,
      "config",
      JSON.stringify({
        challengeCount: 2,
        saltSize: 8,
        difficulty: 1,
        instrumentation: false,
        account: { enabled: true, maxFactor: 3, mode: "enforce" },
      }),
      "jwtSecret",
      JWT,
      "secretHash",
      hashSecret(SECRET),
    ]);
    invalidateKeyCache(SK);
  });

  afterAll(async () => {
    const keys = await db.send("KEYS", [`*${SK}*`]);
    if (keys?.length) await db.send("DEL", keys);
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
  });

  describe("account redteam", () => {
    test("redteam: omitting the device id turns same-ASN network trust into proof for a sensitive change", async () => {
      const victim = "devicevictim@example.com";
      const ownerDevice = "b".repeat(32);
      const home = visitor("198.18.0.10", "PT", 65200);
      const owner = await boundToken(home, victim, ownerDevice);
      await verify(owner.token, { identifier: victim });
      const trusted = await (
        await post(`${SK}/trust`, {
          secret: SECRET,
          response: owner.token,
          factor: "totp",
        })
      ).json();
      expect(trusted.success).toBe(true);

      const proxy = visitor("198.18.77.200", "PT", 65200);
      const withDevice = await boundToken(proxy, victim, "c".repeat(32));
      const a = await verify(withDevice.token, {
        identifier: victim,
        event: "email_change",
      });
      expect(a.account.verdict).toBe("challenge");

      const noDevice = await boundToken(proxy, victim);
      const b = await verify(noDevice.token, {
        identifier: victim,
        event: "email_change",
      });
      expect(b.account.verdict).toBe("challenge");
    });

    test("redteam: a stranger burns the step-up code cap with recovery siteverifies and the owner can't get a code", async () => {
      const victim = "recoveryvictim@example.com";
      for (let i = 0; i < 3; i++) {
        const t = await plainToken(visitor(`203.0.113.${50 + i}`, "BR", 65300));
        const v = await verify(t.token, {
          identifier: victim,
          event: "recovery",
        });
        expect(v.account.verdict).toBe("challenge");
      }
      const owner = await boundToken(
        visitor("198.51.100.90", "PT", 65301),
        victim,
      );
      await verify(owner.token, { identifier: victim, event: "login" });
      const res = await post(`${SK}/stepup`, {
        secret: SECRET,
        response: owner.token,
        channel: "email",
      });
      const body = await res.json();
      expect(body.error).toBeUndefined();
      expect(res.status).toBe(200);
    });

    test("redteam: parallel stepup/verify calls get more than 5 guesses on one code", async () => {
      const issued = await (
        await post(`${SK}/stepup`, {
          secret: SECRET,
          account: { identifier: "guessme@example.com" },
        })
      ).json();
      expect(issued.success).toBe(true);
      const { id, code } = issued.stepup;
      const wrong = Array.from({ length: 40 }, (_, i) =>
        String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"),
      );
      const results = await Promise.all(
        wrong.map(async (c) =>
          (
            await post(`${SK}/stepup/verify`, { secret: SECRET, id, code: c })
          ).json(),
        ),
      );
      const guesses = results.filter((r) => r.error === "wrong_code").length;
      expect(guesses).toBeLessThanOrEqual(5);
    });

    test("redteam: a challenge stockpiled before the IP was flagged can't be redeemed after", async () => {
      const headers = visitor("73.40.1.9", "US", 7922);
      const stock = await (await post(`${SK}/challenge`, {}, headers)).json();
      expect(stock.challenge.c).toBe(2);
      for (let i = 0; i < 12; i++) {
        const t = await plainToken(headers);
        await verify(t.token, { identifier: `stock${i}@example.com` });
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
      }
      const late = await post(
        `${SK}/redeem`,
        { token: stock.token, solutions: solve(stock.token, stock.challenge) },
        headers,
      );
      expect(late.status).toBe(403);
      const fresh = await (await post(`${SK}/challenge`, {}, headers)).json();
      expect(fresh.challenge.c).toBeGreaterThan(2);
      const paid = await post(
        `${SK}/redeem`,
        { token: fresh.token, solutions: solve(fresh.token, fresh.challenge) },
        headers,
      );
      expect(paid.status).toBe(200);
    });

    test("redteam: siteverify writes the raw identifier into acctx in Valkey", async () => {
      const raw = "rawleak.person@example.com";
      const t = await boundToken(visitor("198.51.100.140"), raw);
      await verify(t.token, { identifier: raw, id: "user-raw-77" });
      const stored = await db.get(`acctx:${SK}:${t.token.split(":")[1]}`);
      expect(stored).toBeTruthy();
      expect(stored).not.toContain("rawleak.person");
      expect(stored).not.toContain("user-raw-77");
    });

    test("redteam: SMS otp_request floods one phone across many identifiers and networks without a challenge", async () => {
      const phone = "+351912000111";
      const verdicts = [];
      for (let i = 0; i < 12; i++) {
        const identifier = `bomb${i}@example.com`;
        const t = await boundToken(
          visitor(`100.64.${i}.9`, "PT", 65500 + i),
          identifier,
        );
        const v = await verify(t.token, {
          identifier,
          event: "otp_request",
          method: "sms_otp",
          phone,
        });
        verdicts.push(v.account.verdict);
      }
      expect(verdicts.slice(-4)).toContain("challenge");
    });
  });
}
