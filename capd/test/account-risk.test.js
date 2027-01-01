import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { RedisClient } from "bun";
import {
  ACCOUNT_BOUNDS,
  accountConfig,
  evaluateAccount,
  splitAction,
} from "../src/account/policy.js";
import {
  BOT_WEIGHTS,
  botScore,
  castleSignals,
  PROOF_DISCOUNT,
  REASON_SIGNALS,
  riskScores,
  SCORE_WEIGHTS,
  SIGNAL_NAMES,
  splitScore,
} from "../src/account/risk.js";
import { parseAccountInput } from "../src/account/routes.js";
import { effectiveWeights, tunable } from "../src/account/signal-weights.js";
import { validateRules } from "../src/policy/rules.js";

describe("risk scores", () => {
  test("splits a score into points that add up to it", () => {
    const weights = [20, 15, 10, 10];
    const { ato } = riskScores([
      "new_country",
      "new_device",
      "new_isp",
      "new_os",
    ]);
    const points = splitScore(weights);
    expect(points[0]).toBe(20);
    expect(points.reduce((a, b) => a + b, 0)).toBe(ato);
    expect(splitScore([30], 20)).toEqual([20]);
  });

  test("no signals means no risk", () => {
    expect(riskScores([])).toEqual({ ato: 0, abuse: 0 });
  });

  test("one entry gives its own weights", () => {
    expect(riskScores(["leaked_credentials"])).toEqual({ ato: 60, abuse: 0 });
    expect(riskScores(["sms_toll_fraud"])).toEqual({ ato: 0, abuse: 70 });
  });

  test("weights combine without passing 100", () => {
    expect(
      riskScores(["new_network_after_failures", "leaked_credentials"]).ato,
    ).toBe(78);
    const all = riskScores(Object.keys(SCORE_WEIGHTS));
    expect(all.ato).toBeLessThanOrEqual(100);
    expect(all.abuse).toBeLessThanOrEqual(100);
    expect(all.ato).toBeGreaterThan(95);
  });

  test("proof discounts takeover risk but not abuse", () => {
    const names = ["new_country", "high_activity_ip"];
    const plain = riskScores(names);
    const proven = riskScores(names, { proof: true });
    expect(proven.ato).toBe(Math.round(plain.ato * PROOF_DISCOUNT));
    expect(proven.abuse).toBe(plain.abuse);
  });

  test("unknown names count for nothing", () => {
    expect(riskScores(["not_a_signal"])).toEqual({ ato: 0, abuse: 0 });
  });

  test("every signal has a weight between 0 and 100", () => {
    for (const name of SIGNAL_NAMES) expect(SCORE_WEIGHTS[name]).toBeDefined();
    for (const [ato, abuse] of Object.values(SCORE_WEIGHTS)) {
      expect(ato).toBeGreaterThanOrEqual(0);
      expect(abuse).toBeLessThanOrEqual(100);
    }
  });

  test("a weighted reason replaces the signal it maps to", () => {
    for (const [reason, signal] of Object.entries(REASON_SIGNALS))
      if (SCORE_WEIGHTS[reason])
        expect(riskScores([reason, signal])).toEqual(riskScores([reason]));
    expect(SCORE_WEIGHTS.site_stuffing).toBeUndefined();
    expect(SCORE_WEIGHTS.email_alias_reuse).toBeUndefined();
  });
});

describe("castle signals", () => {
  test("come from metrics", () => {
    const names = castleSignals({
      account_new_device: true,
      account_unseen_country: true,
      account_travel_km: 9000,
      account_travel_kmh: 4000,
      device_accounts_24h: 4,
      email_disposable: true,
    });
    expect(names).toEqual([
      "new_device",
      "new_country",
      "impossible_travel",
      "multiple_accounts_per_device",
      "disposable_email_domain",
    ]);
  });

  test("short trips and slow travel are not impossible", () => {
    expect(
      castleSignals({ account_travel_km: 300, account_travel_kmh: 9000 }),
    ).toEqual([]);
    expect(
      castleSignals({ account_travel_km: 900, account_travel_kmh: 400 }),
    ).toEqual([]);
  });

  test("come from built-in reasons", () => {
    expect(
      castleSignals({}, [
        "site_stuffing",
        "ip_many_accounts",
        "email_alias_reuse",
      ]),
    ).toEqual([
      "multiple_aliases_per_email",
      "high_activity_ip",
      "credential_stuffing",
    ]);
  });

  test("come from Cap's bot flags and user agent", () => {
    expect(
      castleSignals({}, [], {
        flags: ["webdriver_true", "bh_linear_path", "viewport_override"],
        browser: "Chrome",
      }),
    ).toEqual(["headless_browser", "bot_behavior", "emulated_device"]);
    expect(castleSignals({}, [], { browser: "Non-browser" })).toEqual([
      "http_client_library",
    ]);
    expect(castleSignals({}, [], { verdict: "automated" })).toEqual([
      "bot_behavior",
    ]);
  });
});

describe("project thresholds", () => {
  const LOGIN = {
    account_failures_24h: 10,
    account_networks_1h: 1,
    account_success_networks_24h: 0,
  };

  test("keep the old values as defaults", () => {
    const c = accountConfig();
    expect(c.accountFailures).toBe(10);
    expect(c.accountNetworks).toBe(4);
    expect(c.ipSignups).toBe(3);
    expect(c.dormantDays).toBe(90);
    expect(c.takeoverScore).toBe(80);
    expect(c.abuseScore).toBe(80);
    expect(c.riskyScore).toBe(70);
    expect(c.deviceAccounts).toBe(3);
    expect(c.travelKm).toBe(500);
  });

  test("clamp values to their bounds", () => {
    const c = accountConfig({
      account: { riskyScore: 500, takeoverScore: 1, dormantDays: 3.4 },
    });
    expect(c.riskyScore).toBe(ACCOUNT_BOUNDS.riskyScore[1]);
    expect(c.takeoverScore).toBe(ACCOUNT_BOUNDS.takeoverScore[0]);
    expect(c.dormantDays).toBe(ACCOUNT_BOUNDS.dormantDays[0]);
  });

  test("change what the built-in checks challenge", () => {
    expect(evaluateAccount("login", LOGIN).reasons).toContain(
      "account_many_failures",
    );
    const config = accountConfig({ account: { accountFailures: 20 } });
    expect(evaluateAccount("login", LOGIN, { config }).reasons).not.toContain(
      "account_many_failures",
    );
    const signup = { ip_signups_1h: 3 };
    expect(evaluateAccount("signup", signup).reasons).toContain(
      "ip_many_signups",
    );
    expect(
      evaluateAccount("signup", signup, {
        config: accountConfig({ account: { ipSignups: 5 } }),
      }).reasons,
    ).toEqual([]);
  });

  test("change when signals fire", () => {
    const s = { device_accounts_24h: 3, ip_kinds: [] };
    expect(castleSignals(s)).toContain("multiple_accounts_per_device");
    expect(
      castleSignals(
        s,
        [],
        {},
        accountConfig({ account: { deviceAccounts: 4 } }),
      ),
    ).not.toContain("multiple_accounts_per_device");
  });

  test("bot weights follow the project's overrides", () => {
    const names = ["headless_browser"];
    expect(botScore(names, { token: true })).toBe(BOT_WEIGHTS.headless_browser);
    expect(
      botScore(names, {
        token: true,
        overrides: { headless_browser: { bot: 20 } },
      }),
    ).toBe(0.2);
    expect(
      botScore(names, {
        token: true,
        overrides: { headless_browser: { off: true } },
      }),
    ).toBe(0);
    expect(effectiveWeights("headless_browser", {}).bot).toBe(80);
    expect(tunable("fast_solve")).toBe(false);
    const agent = { verified: false };
    expect(botScore([], { token: true, agent })).toBe(0.6);
    expect(
      botScore([], {
        token: true,
        agent,
        config: accountConfig({ account: { agentBot: 0 } }),
      }),
    ).toBe(0);
  });
});

describe("castle event vocabulary", () => {
  test("accepts dollar names and registration", () => {
    const r = parseAccountInput({
      event: "$registration",
      identifier: "a@b.co",
    });
    expect(r.event).toBe("signup");
    expect(r.action).toBe("signup");
  });

  test("names custom events", () => {
    const r = parseAccountInput({
      event: "$custom",
      name: "Checkout",
      identifier: "a@b.co",
    });
    expect(r.action).toBe("custom:checkout");
    expect(
      parseAccountInput({ event: "login", name: "x", id: 1 }).error,
    ).toBeDefined();
    expect(
      parseAccountInput({ event: "custom", name: "failed", id: 1 }).error,
    ).toBeDefined();
  });

  test("maps authentication methods onto method and factor", () => {
    const social = parseAccountInput({
      authentication_method: { type: "$social", variant: "google" },
      id: 1,
    });
    expect([social.method, social.provider, social.auth]).toEqual([
      "oauth",
      "google",
      "social",
    ]);
    const totp = parseAccountInput({
      event: "$challenge",
      authentication_method: { type: "$authenticator" },
      id: 1,
    });
    expect([totp.method, totp.factor]).toEqual([null, "totp"]);
    const link = parseAccountInput({
      event: "password_reset_request",
      authentication_method: { type: "$email", variant: "magic_link" },
      id: 1,
    });
    expect([link.method, link.factor]).toEqual(["magic_link", "email"]);
    expect(
      parseAccountInput({
        authentication_method: { type: "$carrier_pigeon" },
        id: 1,
      }).error,
    ).toContain("$password");
  });

  test("takes a user object, params and properties", () => {
    const r = parseAccountInput({
      user: {
        id: 42,
        email: "jane@example.com",
        phone: "+351 912 345 678",
        name: "Jane",
        registered_at: "2024-01-02T00:00:00Z",
        traits: { plan: "pro", nested: { no: 1 } },
      },
      properties: { Cart: 3, bad: { x: 1 } },
    });
    expect(r.id).toBe("42");
    expect(r.identifier).toBe("jane@example.com");
    expect(r.phone.e164).toBe("+351912345678");
    expect(r.label).toBe("jane@example.com");
    expect(r.profile.createdAt).toBe(Date.parse("2024-01-02T00:00:00Z"));
    expect(JSON.parse(r.profile.traits)).toEqual({ plan: "pro" });
    expect(r.properties).toEqual({ cart: "3" });
    expect(
      parseAccountInput({ params: { username: "jdoe" }, user: { id: 1 } })
        .identifier,
    ).toBe("jdoe");
  });

  test("parses trigger_event", () => {
    const r = parseAccountInput({
      event: "$challenge",
      id: 1,
      challenge: { trigger_event: { type: "$login", status: "$attempted" } },
    });
    expect(r.trigger).toBe("login:attempt");
    expect(
      parseAccountInput({
        id: 1,
        trigger_event: { type: "$nope", status: "x" },
      }).error,
    ).toBeDefined();
  });

  test("keeps the old field names", () => {
    const r = parseAccountInput({
      event: "login",
      identifier: "a@b.co",
      method: "oauth",
      provider: "github",
      createdAt: 1_700_000_000,
    });
    expect([r.event, r.method, r.provider]).toEqual([
      "login",
      "oauth",
      "github",
    ]);
    expect(r.profile.createdAt).toBe(1_700_000_000_000);
  });

  test("splits actions with and without a custom name", () => {
    expect(splitAction("custom:checkout:failed:other")).toEqual({
      event: "custom",
      name: "checkout",
      step: "failed",
      detail: "other",
    });
    expect(splitAction("custom:attempt")).toEqual({
      event: "custom",
      name: null,
      step: "attempt",
      detail: "",
    });
    expect(splitAction("login:failed:bad_password").step).toBe("failed");
  });

  test("rules accept the new account fields", () => {
    const r = validateRules([
      {
        name: "Risky carts",
        action: "challenge",
        conditions: [
          { field: "risk_ato", op: "gte", value: 50 },
          { field: "account_signal", op: "has", value: "new_device" },
          {
            field: "account_property",
            op: "eq",
            header: "cart_size",
            value: "3",
          },
        ],
      },
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rules[0].conditions[2].header).toBe("cart_size");
  });
});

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
  test.skip("account risk integration skipped (no redis)", () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `acct-risk-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890abcdef1234";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-acct-risk-${process.pid}-${Date.now()}`;

  const { Elysia } = await import("elysia");
  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { accountServer } = await import("../src/account/routes.js");
  const { privacyRoutes } = await import("../src/account/privacy-routes.js");
  const {
    accountSignals,
    recordOutcome,
    distanceKm,
    seeBrowser,
    browserPrint,
  } = await import("../src/account/store.js");
  const { resolveIdentity } = await import("../src/account/identity.js");
  const { evaluateAccount } = await import("../src/account/policy.js");
  const { db } = await import("../src/db.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { setHeaders } = await import("../src/settings-cache.js");
  const { saveRules, invalidateRules } = await import("../src/policy/rules.js");
  const { addItems, createList, onListChange, removeItems } = await import(
    "../src/policy/lists.js"
  );

  const app = new Elysia()
    .use(auth)
    .use(privacyRoutes)
    .use(capServer)
    .use(siteverifyServer)
    .use(accountServer);
  const SK = `risk${Math.random().toString(16).slice(2, 10)}`;
  const SECRET = "account-risk-secret-0123456789abcdef";
  const JWT = "account-risk-jwt-secret-32-bytes-pad";

  const sha = (s) => createHash("sha256").update(s).digest("hex");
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
  const solve = (token, { c, s, d }) =>
    Array.from({ length: c }, (_, i) => {
      const salt = prng(`${token}${i + 1}`, s);
      const target = prng(`${token}${i + 1}d`, d);
      let n = 0;
      while (!sha(salt + n).startsWith(target)) n++;
      return n;
    });

  const request = (method, path, body, headers = {}) =>
    app.handle(
      new Request(`http://localhost/${path}`, {
        method,
        headers: { "content-type": "application/json", ...headers },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  const post = (path, body, headers) => request("POST", path, body, headers);

  const visitor = (ip, ua = "Mozilla/5.0 Firefox/130.0") => ({
    "x-forwarded-for": ip,
    "x-country": "PT",
    "x-asn": "64500",
    "user-agent": ua,
  });

  async function token(headers) {
    const ch = await (await post(`${SK}/challenge`, {}, headers)).json();
    const res = await (
      await post(
        `${SK}/redeem`,
        { token: ch.token, solutions: solve(ch.token, ch.challenge) },
        headers,
      )
    ).json();
    return res.token;
  }

  const verify = async (response, account) =>
    (await post("siteverify", { secret: SECRET, response, account })).json();
  const report = async (body) =>
    (await post(`${SK}/report`, { secret: SECRET, ...body })).json();

  const seen = [];
  const stop = events.onEvent((e) => {
    if (e.site_key === SK && e.type === "account") seen.push(e);
  });
  const last = () => seen.at(-1);

  let admin = "";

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
        account: { enabled: true, mode: "enforce" },
      }),
      "jwtSecret",
      JWT,
      "secretHash",
      hashSecret(SECRET),
    ]);
    invalidateKeyCache(SK);
    const login = await post("auth/login", {
      admin_key: process.env.ADMIN_KEY,
    });
    const session = await login.json();
    admin = `Bearer ${btoa(
      JSON.stringify({
        token: session.session_token,
        hash: session.hashed_token,
      }),
    )}`;
  });

  afterAll(async () => {
    stop?.();
    const keys = await db.send("KEYS", ["*"]);
    if (keys?.length) await db.send("DEL", keys);
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
  });

  describe("risk responses", () => {
    test("siteverify returns scores, signals, device and metrics", async () => {
      const t = await token(visitor("198.51.100.10"));
      const v = await verify(t, {
        event: "$login",
        user: {
          id: "u-1",
          email: "risk@example.com",
          name: "Risk",
          traits: { plan: "pro" },
        },
        authentication_method: { type: "$password" },
      });
      expect(v.success).toBe(true);
      expect(v.account.verdict).toBe("allow");
      const { scores } = v.account;
      expect(Object.keys(scores)).toEqual([
        "account_takeover",
        "account_abuse",
        "bot",
      ]);
      expect(scores.account_takeover).toBeGreaterThanOrEqual(0);
      expect(scores.account_takeover).toBeLessThanOrEqual(1);
      expect([0, 0.3]).toContain(scores.bot);
      expect(typeof v.account.signals).toBe("object");
      expect(v.account.device).toBeUndefined();
      expect(v.account.metrics.account_failures_24h).toBe(0);
      expect(v.account.policy).toBeUndefined();
      const e = last();
      expect(e.action).toBe("login:attempt");
      expect(e.risk_ato).toBe(Math.round(scores.account_takeover * 100));
      expect(e.risk_abuse).toBe(Math.round(scores.account_abuse * 100));
      expect(e.score).toBe(scores.bot);
      expect(e.flags).toContain("auth:password");
      expect(e.fp).toBe("");
    });

    test("the pawprint siteverify returns is the event's device", async () => {
      const t = await token(visitor("198.51.100.11"));
      const v = await verify(t, {
        event: "$login",
        user: { id: "u-pawprint", email: "paw@example.com" },
        authentication_method: { type: "$password" },
        fingerprint: "visitor-abc",
      });
      expect(v.account.device.pawprint).toMatch(/^[0-9a-f]{16}$/);
      expect(last().fp).toBe(v.account.device.pawprint);
    });

    test("an operator rule shows up as the policy and in the rule column", async () => {
      await saveRules(SK, [
        {
          id: "big-carts",
          name: "Big carts",
          enabled: true,
          match: "all",
          action: "challenge",
          conditions: [
            {
              field: "account_property",
              op: "eq",
              header: "cart",
              value: "3",
            },
          ],
        },
        {
          id: "no-transfers",
          name: "No transfers",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [
            { field: "account_event", op: "eq", value: "transaction" },
            { field: "risk_ato", op: "gte", value: 0 },
          ],
        },
      ]);
      invalidateRules(SK);
      const t = await token(visitor("198.51.100.11"));
      const v = await verify(t, {
        event: "$custom",
        name: "checkout",
        identifier: "cart@example.com",
        properties: { cart: 3 },
      });
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.policy).toEqual({
        id: "big-carts",
        name: "Big carts",
        action: "challenge",
        revision_id: 1,
      });
      expect(last().action).toBe("custom:checkout:attempt");
      expect(last().rule).toBe("big-carts");

      const failed = await report({ response: t, status: "$failed" });
      expect(failed.success).toBe(true);
      expect(last().action).toBe("custom:checkout:failed");
      expect(last().risk_ato).toBe(
        Math.round(v.account.scores.account_takeover * 100),
      );

      const t2 = await token(visitor("198.51.100.12"));
      const deny = await verify(t2, {
        event: "transaction",
        identifier: "cart@example.com",
      });
      expect(deny.account.verdict).toBe("deny");
      expect(deny.account.policy).toEqual({
        id: "no-transfers",
        name: "No transfers",
        action: "deny",
        revision_id: 1,
      });
      await saveRules(SK, []);
      invalidateRules(SK);
    });

    test("built-in checks never deny", async () => {
      const t = await token(visitor("198.51.100.13"));
      const v = await verify(t, {
        event: "password_change",
        identifier: "unproven@example.com",
      });
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.reasons.map((r) => r.id)).toContain(
        "sensitive_unproven",
      );
      expect(v.account.scores.account_takeover).toBeGreaterThan(0);
    });

    test("network type signals come from the visitor's IP data", async () => {
      const dc = await token({ ...visitor("89.187.160.9"), "x-asn": "60068" });
      const v = await verify(dc, {
        event: "login",
        identifier: "dc@example.com",
      });
      expect(Object.keys(v.account.signals)).toEqual(
        expect.arrayContaining(["datacenter_ip", "vpn_access"]),
      );
      expect(v.account.verdict).not.toBe("deny");
      expect(last().flags).toContain("signal:datacenter_ip");
      expect(last().flags).toContain("signal:vpn_access");
      expect(last().risk_abuse).toBeGreaterThan(0);
      expect(last().score).toBeGreaterThan(0.3);

      const tor = await token(visitor("185.220.101.5"));
      const tv = await verify(tor, {
        event: "login",
        identifier: "tor@example.com",
      });
      expect(tv.account.signals.tor_ip).toEqual({});
      expect(tv.account.verdict).not.toBe("deny");
      expect(last().flags).toContain("signal:tor_ip");

      const px = await token({
        ...visitor("198.51.100.40"),
        "x-proxy-id": "4521",
      });
      const pv = await verify(px, {
        event: "login",
        identifier: "proxy@example.com",
      });
      expect(pv.account.signals.proxy_ip).toEqual({});
      expect(last().ip).toBe("198.51.100.40");

      const home = await token(visitor("198.51.100.41"));
      const hv = await verify(home, {
        event: "login",
        identifier: "home@example.com",
      });
      for (const n of ["datacenter_ip", "tor_ip", "vpn_access", "proxy_ip"])
        expect(hv.account.signals[n]).toBeUndefined();
    });

    test("reports carry the bot score from the token, and no token means none", async () => {
      const t = await token(
        visitor(
          "198.51.100.42",
          "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/131.0.0.0 Safari/537.36",
        ),
      );
      const v = await verify(t, {
        event: "login",
        identifier: "client@example.com",
      });
      expect(v.account.signals.headless_browser).toEqual({});
      expect(v.account.scores.bot).toBeGreaterThanOrEqual(
        BOT_WEIGHTS.headless_browser,
      );
      await report({ response: t, status: "failed", reason: "bad_password" });
      expect(last().action).toBe("login:failed:bad_password");
      expect(last().score).toBe(v.account.scores.bot);
      await report({
        status: "failed",
        account: { event: "login", identifier: "client@example.com" },
      });
      expect(last().score).toBeNull();
    });

    test("challenges take requested, succeeded and the trigger event", async () => {
      const t = await token(visitor("198.51.100.14"));
      await verify(t, { event: "login", identifier: "mfa@example.com" });
      const wrong = await report({ response: t, status: "requested" });
      expect(wrong.success).toBe(false);
      const asked = await report({
        response: t,
        status: "$requested",
        account: {
          event: "$challenge",
          trigger_event: { type: "$login", status: "$attempted" },
          authentication_method: { type: "$authenticator" },
        },
      });
      expect(asked.success).toBe(true);
      expect(last().action).toBe("challenge:requested");
      expect(last().flags).toContain("trigger:login:attempt");
      expect(last().flags).toContain("auth:authenticator");
      const passed = await report({
        response: t,
        status: "$succeeded",
        account: {
          event: "$challenge",
          authentication_method: { type: "$authenticator" },
        },
      });
      expect(passed.trusted).toBe(true);
      expect(passed.account.scores).toBeDefined();
      expect(last().flags).toContain("account:proof");
      expect(last().flags).toContain("factor:totp");
    });

    test("password reset requests count as sends and logouts don't count as logins", async () => {
      const t = await token(visitor("198.51.100.15"));
      const v = await verify(t, {
        event: "$password_reset_request",
        identifier: "reset@example.com",
      });
      expect(v.account.verdict).toBe("allow");
      expect(v.account.metrics.account_sends_1h).toBe(0);
      const t2 = await token(visitor("198.51.100.15"));
      const v2 = await verify(t2, {
        event: "password_reset_request",
        identifier: "reset@example.com",
      });
      expect(v2.account.metrics.account_sends_1h).toBe(1);
      const t3 = await token(visitor("198.51.100.15"));
      const out = await verify(t3, {
        event: "$logout",
        identifier: "reset@example.com",
      });
      expect(out.account.verdict).toBe("allow");
      expect(out.account.metrics.account_attempts_1h).toBe(0);
    });

    test("an IP remembers the blocked users who tried it", async () => {
      const headers = visitor("198.51.100.77");
      const bad = await verify(await token(headers), {
        event: "signup",
        identifier: "ipbad@example.com",
      });
      expect(bad.account.signals.blocked_user_ip).toBeUndefined();
      const { applyBlocks } = await import("../src/account/blocking.js");
      const res = await applyBlocks(SK, {
        action: "block",
        targets: [{ kind: "email", value: "ipbad@example.com" }],
      });
      expect(res.applied).toBe(1);
      const next = await verify(await token(headers), {
        event: "signup",
        identifier: "ipnext@example.com",
      });
      expect(next.account.metrics.ip_accounts_24h).toBe(2);
      expect(next.account.metrics.ip_blocked_accounts_7d).toBe(1);
      expect(next.account.signals.blocked_user_ip).toEqual({});
      const away = await verify(await token(visitor("198.51.100.78")), {
        event: "signup",
        identifier: "ipaway@example.com",
      });
      expect(away.account.signals.blocked_user_ip).toBeUndefined();
    });

    test("without a pawprint, one network and browser only adds a weak signal", async () => {
      const headers = visitor("198.51.100.16", "Mozilla/5.0 Chrome/131.0");
      let v;
      for (let i = 0; i < 10; i++) {
        const who = `d${i}@example.com`;
        const t = await token(headers, who);
        v = await verify(t, { event: "login", identifier: who });
        if (i === 2) {
          expect(v.account.metrics.device_accounts_24h).toBe(0);
          expect(
            v.account.signals.multiple_accounts_per_device,
          ).toBeUndefined();
          expect(v.account.signals.busy_network_browser).toBeUndefined();
        }
      }
      expect(v.account.metrics.network_browser_accounts_24h).toBe(10);
      expect(v.account.signals.busy_network_browser).toEqual({});
      expect(v.account.verdict).toBe("allow");
    });

    test("a signup with an abuse score of 80 asks for a code", async () => {
      const { saveCustomSignals, validateCustomSignal } = await import(
        "../src/account/custom-signals.js"
      );
      const { scopeOf } = await import("../src/account/scope.js");
      const sk = await scopeOf(SK);
      const { signal } = validateCustomSignal({
        name: "Abusive domain",
        conditions: [
          { field: "email_domain", op: "eq", value: "abusive.example" },
        ],
        weights: { abuse: 90 },
      });
      await saveCustomSignals(sk, [signal]);
      const t = await token(visitor("203.0.113.90"));
      const v = await verify(t, {
        event: "signup",
        identifier: "new@abusive.example",
      });
      const { invalidateKeyCache } = await import("../src/cap.js");
      const setAbuse = async (abuseScore) => {
        const config = JSON.parse(
          (await db.hget(`key:${SK}`, "config")) || "{}",
        );
        config.account = { ...config.account, abuseScore };
        await db.hset(`key:${SK}`, "config", JSON.stringify(config));
        invalidateKeyCache(SK);
      };
      await setAbuse(100);
      const t2 = await token(visitor("203.0.113.91"));
      const raised = await verify(t2, {
        event: "signup",
        identifier: "other@abusive.example",
      });
      await setAbuse(80);
      await saveCustomSignals(sk, []);
      expect(v.account.scores.account_abuse).toBeGreaterThanOrEqual(0.8);
      expect(v.account.reasons.map((r) => r.id)).toContain("high_abuse_risk");
      expect(raised.account.scores.account_abuse).toBeGreaterThanOrEqual(0.8);
      expect(raised.account.scores.account_abuse).toBeLessThan(1);
      expect(raised.account.reasons.map((r) => r.id)).not.toContain(
        "high_abuse_risk",
      );
    });

    test("a shared fingerprint only counts as one device on one network", async () => {
      const fingerprint = "same-phone-model";
      const ips = ["203.0.113.5", "198.51.100.40", "192.0.2.9"];
      let v;
      for (const [i, ip] of ips.entries()) {
        const who = `model${i}@example.com`;
        const t = await token(visitor(ip), who);
        v = await verify(t, { event: "login", identifier: who, fingerprint });
      }
      expect(v.account.metrics.device_accounts_24h).toBe(1);
      for (const who of ["same1@example.com", "same2@example.com"]) {
        const t = await token(visitor("192.0.2.77"), who);
        v = await verify(t, { event: "login", identifier: who, fingerprint });
      }
      expect(v.account.metrics.device_accounts_24h).toBe(3);
    });

    test("disposable signup domains raise abuse", async () => {
      await db.send("HSET", [
        "list:l_disposable:items",
        "email_domain:mailinator.com",
        '{"e":0}',
      ]);
      const t = await token(visitor("198.51.100.17"));
      const v = await verify(t, {
        event: "$registration",
        identifier: "x@inbox.mailinator.com",
      });
      expect(v.account.signals.disposable_email_domain).toEqual({});
      expect(v.account.scores.account_abuse).toBeGreaterThanOrEqual(0.5);
      expect(last().flags).toContain("email:disposable");
      expect(last().flags).toContain("account:email_disposable");
    });
  });

  describe("similar pawprints", () => {
    const traits = (changes = {}) =>
      Array.from(
        { length: 18 },
        (_, i) => changes[i] ?? `t${i}aa`.slice(0, 4),
      ).join("");
    const browser = (fp, fpc, country = "PT") => ({
      os: "macOS",
      browser: "Chrome",
      platform: "Desktop",
      country,
      asn: 64500,
      fp,
      fpr: fp,
      fpc,
    });
    const seen = async (name) => {
      const identity = await resolveIdentity(SK, { identifier: name });
      const old = browser("aaaaaaaaaaaaaaaa", traits());
      await seeBrowser(
        SK,
        identity.account,
        "ds:faaaaaaaaaaaaaaaa",
        "macOS/Chrome",
        Date.now(),
        browserPrint(old),
      );
      return identity;
    };

    test("two changed traits still count as a seen browser", async () => {
      const identity = await seen("near.update");
      const s = await accountSignals(
        SK,
        identity,
        browser("bbbbbbbbbbbbbbbb", traits({ 3: "zzzz", 14: "yyyy" })),
      );
      expect(s.account_new_device).toBe(false);
      expect(s.account_known_device).toBe(false);
    });

    test("a changed GPU, three changed traits or another country is new", async () => {
      const identity = await seen("near.miss");
      for (const ctx of [
        browser("cccccccccccccccc", traits({ 0: "zzzz" })),
        browser(
          "dddddddddddddddd",
          traits({ 3: "zzzz", 7: "yyyy", 14: "xxxx" }),
        ),
        browser("eeeeeeeeeeeeeeee", traits(), "ES"),
      ])
        expect(
          (await accountSignals(SK, identity, ctx)).account_new_device,
        ).toBe(true);
    });
  });

  describe("history signals", () => {
    const signIn = (identity, ctx, at) =>
      recordOutcome(
        SK,
        identity,
        ctx,
        { status: "succeeded", event: "login", seen: true },
        at,
      );

    test("new os, language, device type and impossible travel", async () => {
      const identity = await resolveIdentity(SK, {
        identifier: "trip.traveler",
      });
      const home = {
        os: "macOS",
        lang: "pt-PT",
        platform: "Desktop",
        country: "PT",
        asn: 64500,
        lat: 38.72,
        lon: -9.14,
      };
      await signIn(identity, home, Date.now() - 3_600_000);
      const same = await accountSignals(SK, identity, home);
      expect(same.account_new_os).toBe(false);
      expect(same.account_new_language).toBe(false);
      expect(same.account_new_isp).toBe(false);
      const away = await accountSignals(SK, identity, {
        os: "Windows",
        lang: "ja-JP",
        platform: "Phone",
        country: "JP",
        asn: 64501,
        lat: 35.68,
        lon: 139.69,
      });
      expect(away.account_new_os).toBe(true);
      expect(away.account_new_language).toBe(true);
      expect(away.account_new_device_type).toBe(true);
      expect(away.account_unseen_country).toBe(true);
      expect(away.account_new_isp).toBe(true);
      expect(away.account_travel_km).toBeGreaterThan(10_000);
      expect(castleSignals(away)).toEqual([
        "new_device",
        "new_country",
        "new_isp",
        "new_os",
        "new_language",
        "new_device_type",
        "impossible_travel",
      ]);
    });

    test("a summary outlives the account record for dormant logins", async () => {
      const identity = await resolveIdentity(SK, {
        identifier: "long.sleeper",
      });
      const year = 400 * 86_400_000;
      const home = {
        os: "macOS",
        platform: "Desktop",
        country: "PT",
        asn: 64500,
      };
      await signIn(identity, home, Date.now() - year);
      await db.send("DEL", [`acct:${SK}:${identity.account}`]);
      const isp = await accountSignals(SK, identity, { ...home, asn: 64999 });
      expect(isp.account_inactive_days).toBeGreaterThanOrEqual(399);
      expect(isp.account_new_isp).toBe(true);
      expect(evaluateAccount("login", isp).reasons).toContain(
        "dormant_new_network",
      );
      const abroad = await accountSignals(SK, identity, {
        ...home,
        country: "JP",
        asn: 64999,
      });
      expect(evaluateAccount("login", abroad).reasons).toContain(
        "dormant_new_country",
      );
      const { exportAccount } = await import("../src/account/privacy.js");
      const exported = await exportAccount(SK, identity);
      expect(exported.history.countries.map((c) => c.value)).toEqual(["PT"]);
      expect(exported.profile.lastSuccess).toBeLessThan(Date.now() - 1000);
    });

    test("distance is great-circle", () => {
      expect(Math.round(distanceKm(38.72, -9.14, 40.42, -3.7))).toBe(503);
    });
  });

  describe("privacy", () => {
    test("exports and deletes one account through both routes", async () => {
      await events.flush();
      const site = await (
        await post(`${SK}/privacy/export`, {
          secret: SECRET,
          account: { id: "u-1" },
        })
      ).json();
      expect(site.success).toBe(true);
      expect(site.profile.traits).toEqual({ plan: "pro" });
      expect(site.profile.label).toBe("risk@example.com");
      expect(site.events.length).toBeGreaterThan(0);
      const short = site.account;
      const exported = await (
        await request("GET", `server/keys/${SK}/users/${short}/export`, null, {
          Authorization: admin,
        })
      ).json();
      expect(exported.account).toBe(short);
      expect(exported.events.length).toBe(site.events.length);
      const erased = await (
        await request("DELETE", `server/keys/${SK}/users/${short}`, null, {
          Authorization: admin,
        })
      ).json();
      expect(erased.success).toBe(true);
      expect(erased.events).toBeGreaterThan(0);
      const gone = await request(
        "GET",
        `server/keys/${SK}/users/${short}/export`,
        null,
        { Authorization: admin },
      );
      expect(gone.status).toBe(404);
      const unauthorized = await request(
        "GET",
        `server/keys/${SK}/users/${short}/export`,
      );
      expect(unauthorized.status).toBe(401);
    });

    test("erasing also clears what the email held on its own", async () => {
      const identifier = "erase.both@example.com";
      const account = { id: "erase-both", identifier };
      const t = await token(visitor("198.51.100.78"));
      await verify(t, account);
      await post(`${SK}/trust`, {
        secret: SECRET,
        response: t,
        factor: "totp",
      });
      const byEmail = async () =>
        (
          await post(`${SK}/privacy/export`, {
            secret: SECRET,
            account: { identifier },
          })
        ).json();
      expect((await byEmail()).trusted.networks).toHaveLength(1);
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: account.id, emails: [identifier] }],
      });
      await post(`${SK}/privacy/delete`, {
        secret: SECRET,
        account: { id: account.id },
      });
      const left = await byEmail();
      expect(left.trusted.networks).toEqual([]);
      expect(left.profile.firstSeen).toBeNull();
    });

    test("the site route needs the secret", async () => {
      const res = await post(`${SK}/privacy/delete`, {
        secret: "wrong",
        account: { id: "u-1" },
      });
      expect(res.status).toBe(403);
    });
  });

  describe("turning account checks off", () => {
    test("deletes every account's data on the key", async () => {
      await verify(await token(visitor("198.51.100.77")), {
        id: "wipe-1",
        email: "wipe@example.com",
      });
      await events.flush();
      const res = await (
        await request("DELETE", `server/keys/${SK}/accounts/data`, null, {
          Authorization: admin,
        })
      ).json();
      expect(res.success).toBe(true);
      expect(res.keys).toBeGreaterThan(0);
      const scan = new RedisClient(REDIS_URL);
      for (const kind of ["ac*", "mt", "mh"]) {
        const [, left] = await scan.send("SCAN", [
          "0",
          "MATCH",
          `${process.env.REDIS_PREFIX}${kind}:${SK}:*`,
          "COUNT",
          "10000",
        ]);
        expect(left).toEqual([]);
      }
      scan.close();
      const missing = await request(
        "DELETE",
        "server/keys/nope/accounts/data",
        null,
        { Authorization: admin },
      );
      expect(missing.status).toBe(404);
    });
  });

  describe("list item changes", () => {
    test("notify listeners on create and remove", async () => {
      const changes = [];
      const off = onListChange((c) => changes.push(c));
      const id = await createList({ name: `risk-${SK}` });
      await addItems(id, [{ kind: "ip", value: "203.0.113.9" }]);
      await removeItems(id, [{ kind: "ip", value: "203.0.113.9" }]);
      await removeItems(id, [{ kind: "ip", value: "203.0.113.9" }]);
      off();
      expect(changes).toEqual([
        {
          id,
          action: "created",
          items: [{ kind: "ip", value: "203.0.113.9" }],
        },
        {
          id,
          action: "removed",
          items: [{ kind: "ip", value: "203.0.113.9" }],
        },
      ]);
    });
  });
}
