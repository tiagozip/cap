import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { RedisClient } from "bun";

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
  test.skip(`connectors skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `conn-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";

  const { saveServerSettings } = await import("../src/server-settings.js");
  await saveServerSettings({ webhookAllowPrivate: true });

  const {
    connectorStatus,
    listConnectors,
    publicConnector,
    runConnectors,
    saveConnector,
    testConnector,
    validateConnector,
  } = await import("../src/account/connectors.js");
  const { validateRules, testCondition } = await import(
    "../src/policy/rules.js"
  );
  const { db } = await import("../src/db.js");

  const scope = `conn${Date.now().toString(36)}`;
  const realFetch = globalThis.fetch;
  const answers = new Map();
  let hook;
  let received = null;

  const setup = async (id, input) => {
    const { connector, error } = validateConnector(scope, id, {
      enabled: true,
      ...input,
    });
    expect(error).toBeUndefined();
    await saveConnector(scope, id, connector);
    return connector;
  };

  beforeAll(() => {
    globalThis.fetch = async (input, init) => {
      const url = String(input?.url ?? input);
      for (const [match, body] of answers)
        if (url.includes(match))
          return typeof body === "function"
            ? body(url, init)
            : new Response(JSON.stringify(body), {
                headers: { "content-type": "application/json" },
              });
      return realFetch(input, init);
    };
    hook = Bun.serve({
      port: 0,
      async fetch(req) {
        received = {
          body: await req.text(),
          signature: req.headers.get("cap-signature"),
        };
        return Response.json({
          signals: [
            "known_fraudster",
            { id: "chargeback", label: "Chargeback", takeover: 5, abuse: 80 },
            "Bad Name!",
          ],
          score: 77,
          values: { plan: "free", orders: 0 },
        });
      },
    });
  });

  afterAll(async () => {
    await saveServerSettings({ webhookAllowPrivate: false });
    globalThis.fetch = realFetch;
    hook?.stop(true);
    const keys = await db.send("KEYS", [`*${scope}*`]);
    if (keys?.length) await db.send("DEL", keys);
  });

  describe("connector settings", () => {
    test("keys are sealed and never shown", async () => {
      const c = await setup("spur", { secret: "spur-token-123" });
      expect(c.secret).not.toContain("spur-token");
      expect(publicConnector("spur", c).secret).toBe("set");
      await saveConnector(scope, "spur", null);
    });

    test("saving two connectors at once keeps both", async () => {
      const make = (id) =>
        validateConnector(scope, id, { enabled: true, secret: `${id}-key` })
          .connector;
      await Promise.all([
        saveConnector(scope, "spur", make("spur")),
        saveConnector(scope, "ipinfo", make("ipinfo")),
      ]);
      expect(Object.keys(await listConnectors(scope)).sort()).toEqual([
        "ipinfo",
        "spur",
      ]);
      await saveConnector(scope, "spur", null);
      await saveConnector(scope, "ipinfo", null);
    });

    test("a connector needs its key before it turns on", () => {
      expect(
        validateConnector(scope, "ipqs", { enabled: true }).error,
      ).toContain("API key");
      expect(validateConnector(scope, "nope", {}).error).toBeDefined();
      expect(
        validateConnector(scope, "webhook", { enabled: true }).error,
      ).toContain("URL");
    });

    test("webhook URLs must be public https unless private ones are allowed", async () => {
      await saveServerSettings({ webhookAllowPrivate: false });
      expect(
        validateConnector(scope, "webhook", {
          options: { url: "http://example.com/x" },
        }).error,
      ).toContain("https");
      expect(
        validateConnector(scope, "webhook", {
          options: { url: "https://127.0.0.1/x" },
        }).error,
      ).toContain("private");
      await saveServerSettings({ webhookAllowPrivate: true });
    });

    test("events, thresholds and timeouts are checked", () => {
      const { connector } = validateConnector(scope, "ipqs", {
        secret: "k",
        events: ["login", "signup"],
        options: { threshold: 500, timeout: 50 },
      });
      expect(connector.events).toEqual(["login", "signup"]);
      expect(connector.options.threshold).toBe(100);
      expect(connector.options.timeout).toBe(200);
      expect(
        validateConnector(scope, "ipqs", { events: ["nope"] }).error,
      ).toBeDefined();
      expect(
        validateConnector(scope, "ipqs", { events: ["mfa_challenge"] }).error,
      ).toBeDefined();
      expect(
        validateConnector(scope, "ipqs", {
          secret: "k",
          events: ["password_change", "magic_link_request"],
        }).connector.events,
      ).toEqual(["password_change", "magic_link_request"]);
    });

    test("a test with an unsaved key leaves the status alone", async () => {
      answers.set("api.abuseipdb.com", () => new Response("", { status: 401 }));
      const { connector } = validateConnector(scope, "abuseipdb", {
        secret: "unsaved",
      });
      const before = (await connectorStatus(scope)).abuseipdb ?? null;
      const r = await testConnector(
        scope,
        "abuseipdb",
        connector,
        { event: "login", ip: "203.0.113.7" },
        false,
      );
      expect(r.ok).toBe(false);
      expect((await connectorStatus(scope)).abuseipdb ?? null).toEqual(before);
      answers.delete("api.abuseipdb.com");
    });
  });

  describe("providers", () => {
    test("fingerprint maps smart signals and catches a different visitor", async () => {
      answers.set("api.fpjs.io/events/req-1", {
        products: {
          identification: {
            data: {
              visitorId: "other",
              timestamp: Date.now(),
              confidence: { score: 0.98 },
            },
          },
          botd: { data: { bot: { result: "bad" } } },
          tampering: { data: { result: true } },
          incognito: { data: { result: true } },
          vpn: { data: { result: false } },
          suspectScore: { data: { result: 23 } },
        },
      });
      await setup("fingerprint", { secret: "fp-secret" });
      const r = await runConnectors(scope, {
        event: "login",
        fingerprint: "mine",
        deviceTokens: { fingerprint: "req-1" },
      });
      expect(r.signals).toEqual(
        expect.arrayContaining([
          "bot_behavior",
          "browser_tampering",
          "private_browsing",
          "fingerprint_mismatch",
        ]),
      );
      expect(r.signals).not.toContain("vpn_access");
      expect(r.values).toEqual({
        "fingerprint.suspect_score": 23,
        "fingerprint.confidence": 98,
      });
      const again = await runConnectors(scope, {
        event: "login",
        fingerprint: "other",
        deviceTokens: { fingerprint: "req-1" },
      });
      expect(again.signals).toContain("replayed_device_data");
      expect(again.signals).not.toContain("fingerprint_mismatch");
      await saveConnector(scope, "fingerprint", null);
    });

    test("stytch reads the verdict and treats unknown telemetry as invalid", async () => {
      let sent;
      answers.set(
        "telemetry.stytch.com/v1/fingerprint/lookup",
        (_url, init) => {
          sent = {
            auth: init.headers.authorization,
            body: JSON.parse(init.body),
          };
          if (sent.body.telemetry_id === "gone")
            return new Response("{}", { status: 404 });
          return Response.json({
            verdict: {
              action: "BLOCK",
              is_authentic_device: false,
              reasons: ["HEADLESS_BROWSER_AUTOMATION", "USER_AGENT_DECEPTION"],
            },
          });
        },
      );
      await setup("stytch", {
        secret: "st-secret",
        options: { account: "project-live-abc" },
      });
      const r = await runConnectors(scope, {
        event: "login",
        account: "u1",
        deviceTokens: { stytch: "tel-1" },
      });
      expect(sent.auth).toBe(`Basic ${btoa("project-live-abc:st-secret")}`);
      expect(sent.body).toEqual({
        telemetry_id: "tel-1",
        external_metadata: { external_id: "u1" },
      });
      expect(r.signals).toEqual(
        expect.arrayContaining([
          "headless_browser",
          "spoofed_device",
          "device_flagged",
        ]),
      );
      expect(r.values["stytch.verdict"]).toBe("block");
      const gone = await runConnectors(scope, {
        event: "login",
        deviceTokens: { stytch: "gone" },
      });
      expect(gone.signals).toEqual(["invalid_device_data"]);
      await saveConnector(scope, "stytch", null);
    });

    test("seon sends the session to the picked region and scores it", async () => {
      let sent;
      answers.set("api.us-east-1-main.seon.io", (_url, init) => {
        sent = { key: init.headers["x-api-key"], body: JSON.parse(init.body) };
        return Response.json({
          success: true,
          data: {
            state: "REVIEW",
            fraud_score: 92.4,
            device_details: { private: true, vpn: false, proxy: true },
          },
        });
      });
      await setup("seon", { secret: "seon-key", options: { region: "us" } });
      const r = await runConnectors(scope, {
        event: "signup",
        account: "u2",
        ip: "203.0.113.9",
        deviceTokens: { seon: "c2Vzc2lvbg==" },
      });
      expect(sent.key).toBe("seon-key");
      expect(sent.body).toMatchObject({
        config: { device_fingerprinting: true },
        session: "c2Vzc2lvbg==",
        ip: "203.0.113.9",
        user_id: "u2",
        action_type: "signup",
      });
      expect(r.signals).toEqual(
        expect.arrayContaining([
          "private_browsing",
          "proxy_ip",
          "device_flagged",
        ]),
      );
      expect(r.values).toEqual({
        "seon.fraud_score": 92,
        "seon.state": "review",
      });
      await saveConnector(scope, "seon", null);
    });

    test("verisoul maps the decision and a missing session", async () => {
      answers.set("api.prod.verisoul.ai/session/authenticate", (_url, init) => {
        const body = JSON.parse(init.body);
        if (body.session_id === "missing")
          return Response.json(
            { statusCode: 400, message: "Session ID not found" },
            { status: 400 },
          );
        return Response.json({
          decision: "Fake",
          account_score: 0.91,
          bot: 0.8,
          multiple_accounts: 0.2,
          session: { risk_signals: { tor: true, impossible_travel: true } },
        });
      });
      await setup("verisoul", { secret: "vs-key" });
      const r = await runConnectors(scope, {
        event: "login",
        account: "u3",
        deviceTokens: { verisoul: "sess-1" },
      });
      expect(r.signals).toEqual(
        expect.arrayContaining([
          "device_flagged",
          "bot_behavior",
          "tor_ip",
          "impossible_travel",
        ]),
      );
      expect(r.signals).not.toContain("multiple_accounts_per_device");
      expect(r.values["verisoul.account_score"]).toBe(91);
      const missing = await runConnectors(scope, {
        event: "login",
        account: "u3",
        deviceTokens: { verisoul: "missing" },
      });
      expect(missing.signals).toEqual(["invalid_device_data"]);
      await saveConnector(scope, "verisoul", null);
    });

    test("spur finds residential proxies and only runs on its events", async () => {
      answers.set("api.spur.us/v2/context/", {
        tunnels: [{ type: "VPN" }],
        risks: ["CALLBACK_PROXY"],
        infrastructure: "DATACENTER",
      });
      await setup("spur", { secret: "t", events: ["signup"] });
      expect(
        await runConnectors(scope, { event: "login", ip: "203.0.113.5" }),
      ).toBeNull();
      const r = await runConnectors(scope, {
        event: "signup",
        ip: "203.0.113.5",
      });
      expect(r.signals.sort()).toEqual([
        "datacenter_ip",
        "residential_proxy",
        "vpn_access",
      ]);
      await saveConnector(scope, "spur", null);
    });

    test("kickbox turns an undeliverable address into email signals", async () => {
      answers.set("api.kickbox.com", {
        result: "undeliverable",
        reason: "rejected_email",
        disposable: true,
        sendex: 0.12,
      });
      await setup("kickbox", { secret: "k" });
      const r = await runConnectors(scope, {
        event: "signup",
        email: "a@b.test",
      });
      expect(r.signals.sort()).toEqual([
        "disposable_email_domain",
        "unreachable_email",
      ]);
      expect(r.values["kickbox.sendex"]).toBe(12);
      await saveConnector(scope, "kickbox", null);
    });

    test("maxmind needs an account ID and signs in with it", async () => {
      expect(
        validateConnector(scope, "maxmind", { enabled: true, secret: "lic" })
          .error,
      ).toContain("account ID");
      let auth = null;
      answers.set("geoip.maxmind.com", (_, init) => {
        auth = init.headers.authorization;
        return Response.json({
          traits: {
            is_residential_proxy: true,
            is_hosting_provider: false,
            user_count: 40,
          },
        });
      });
      await setup("maxmind", { secret: "lic", options: { account: "12345" } });
      const r = await runConnectors(scope, {
        event: "login",
        ip: "203.0.113.8",
      });
      expect(auth).toBe(`Basic ${btoa("12345:lic")}`);
      expect(r.signals).toEqual(["residential_proxy"]);
      expect(r.values["maxmind.users"]).toBe(40);
      await saveConnector(scope, "maxmind", null);
    });

    test("proxycheck reads the answer under the IP and scores risk", async () => {
      answers.set("proxycheck.io", {
        status: "ok",
        "203.0.113.9": { proxy: "yes", type: "VPN", risk: 80 },
      });
      await setup("proxycheck", { secret: "k" });
      const r = await runConnectors(scope, {
        event: "login",
        ip: "203.0.113.9",
      });
      expect(r.signals.sort()).toEqual(["ip_high_fraud_score", "vpn_access"]);
      await saveConnector(scope, "proxycheck", null);
    });

    test("vpndetection sends a bearer key and reads a missing is_vpn as no signal", async () => {
      let auth = null;
      answers.set("api.vpndetection.io", (url, init) => {
        auth = init.headers.authorization;
        return Response.json(
          url.endsWith("203.0.113.10")
            ? { ip: "203.0.113.10", is_vpn: true, is_tor: false }
            : { ip: "203.0.113.11", is_tor: true },
        );
      });
      await setup("vpndetection", { secret: "k" });
      const vpn = await runConnectors(scope, {
        event: "login",
        ip: "203.0.113.10",
      });
      expect(auth).toBe("Bearer k");
      expect(vpn.signals).toEqual(["vpn_access"]);
      const tor = await runConnectors(scope, {
        event: "login",
        ip: "203.0.113.11",
      });
      expect(tor.signals).toEqual(["tor_ip"]);
      await saveConnector(scope, "vpndetection", null);
    });

    test("zerobounce splits bad syntax from missing mailboxes", async () => {
      answers.set("api.zerobounce.net", {
        status: "invalid",
        sub_status: "mailbox_not_found",
      });
      await setup("zerobounce", { secret: "k" });
      const r = await runConnectors(scope, {
        event: "signup",
        email: "a@b.test",
      });
      expect(r.signals).toEqual(["unreachable_email"]);
      await saveConnector(scope, "zerobounce", null);
    });

    test("a rejected key shows on the connector's status", async () => {
      answers.set(
        "api.greynoise.io",
        () => new Response("{}", { status: 401 }),
      );
      await setup("greynoise", { secret: "bad" });
      expect(
        await runConnectors(scope, { event: "login", ip: "198.51.100.9" }),
      ).toEqual({ signals: [], weights: {}, values: {}, ran: [] });
      const status = await connectorStatus(scope);
      expect(status.greynoise.failed).toBe(1);
      expect(status.greynoise.lastError).toBe("The service rejected the key");
      await saveConnector(scope, "greynoise", null);
    });

    test("parallel lookups all count on the connector's status", async () => {
      await setup("webhook", {
        options: { url: `http://127.0.0.1:${hook.port}/count` },
      });
      await db.send("HDEL", [`connst:${scope}`, "webhook"]);
      await Promise.all(
        Array.from({ length: 20 }, () =>
          runConnectors(scope, { event: "login", account: "b".repeat(16) }),
        ),
      );
      expect((await connectorStatus(scope)).webhook.ok).toBe(20);
      await saveConnector(scope, "webhook", null);
    });

    test("your own service gets a signed event and adds its signals", async () => {
      await setup("webhook", {
        secret: "whsec",
        options: { url: `http://127.0.0.1:${hook.port}/check`, email: false },
      });
      const r = await runConnectors(scope, {
        event: "signup",
        account: "a".repeat(16),
        ip: "198.51.100.10",
        email: "x@y.test",
      });
      expect(r.signals).toEqual(["hook_known_fraudster", "hook_chargeback"]);
      expect(r.weights.hook_chargeback).toEqual([5, 80]);
      expect(r.weights.hook_known_fraudster).toEqual([20, 20]);
      expect(r.values).toEqual({
        "webhook.score": 77,
        "webhook.plan": "free",
        "webhook.orders": 0,
      });
      const body = JSON.parse(received.body);
      expect(body.email).toBeUndefined();
      expect(body.ip).toBe("198.51.100.10");
      const [, stamp, v1] = received.signature.match(
        /^t=(\d+),v1=([0-9a-f]+)$/,
      );
      expect(v1).toBe(
        createHmac("sha256", "whsec")
          .update(`${stamp}.${received.body}`)
          .digest("hex"),
      );
      const t = await testConnector(
        scope,
        "webhook",
        { secret: null, options: { url: `http://127.0.0.1:${hook.port}/` } },
        { event: "login", account: "test" },
      );
      expect(t.ok).toBe(true);
      expect(t.signals).toContain("hook_chargeback");
      await saveConnector(scope, "webhook", null);
    });
  });

  describe("rules", () => {
    test("connector_value compares numbers and needs a provider.key name", async () => {
      expect(
        validateRules([
          {
            name: "x",
            action: "challenge",
            conditions: [
              { field: "connector_value", header: "fraud", op: "gt", value: 1 },
            ],
          },
        ]).error,
      ).toContain("connector value");
      const { rules } = validateRules([
        {
          name: "x",
          action: "challenge",
          conditions: [
            {
              field: "connector_value",
              header: "ipqs.fraud_score",
              op: "gt",
              value: "80",
            },
          ],
        },
      ]);
      const [c] = rules[0].conditions;
      expect(c.value).toBe(80);
      expect(
        await testCondition(c, {
          connector_values: { "ipqs.fraud_score": 81 },
        }),
      ).toBe(true);
      expect(await testCondition(c, { connector_values: {} })).toBe(false);
    });
  });
}
