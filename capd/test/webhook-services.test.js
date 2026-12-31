import { describe, expect, test } from "bun:test";
import {
  buildRequests,
  cleanServiceConfig,
  formatMessage,
  publicServiceConfig,
  SERVICE_IDS,
  serviceLabel,
  WEBHOOK_SERVICES,
} from "../src/policy/webhook-services.js";

const SAMPLE = {
  discord: { url: "https://discord.com/api/webhooks/123456/abc-DEF_1" },
  slack: { url: "https://hooks.slack.com/services/T0/B0/xyz" },
  teams: {
    url: "https://prod-01.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=1",
  },
  googlechat: {
    url: "https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t",
  },
  telegram: {
    token: "123456:ABCDEFGHIJKLMNOPQRSTUV",
    chats: "-100123, @alerts",
  },
  ntfy: { topic: "cap-alerts" },
  pushover: { token: "a".repeat(30), user: "u".repeat(30) },
  gotify: { server: "https://gotify.example.com/", token: "AbC" },
  matrix: {
    server: "https://matrix.org",
    token: "syt_x",
    room: "!abc:matrix.org",
  },
  mattermost: { url: "https://chat.example.com/hooks/abc123" },
  rocketchat: { url: "https://chat.example.com/hooks/abc/def" },
  zulip: {
    server: "https://example.zulipchat.com",
    email: "bot@example.zulipchat.com",
    key: "k",
    stream: "alerts",
  },
  lark: {
    url: "https://open.larksuite.com/open-apis/bot/v2/hook/abc-123",
    sign: "s",
  },
  pushbullet: { token: "o.abc", target: "#cap" },
  bark: { device: "dev" },
  join: { key: "k" },
  ifttt: { key: "k", event: "cap_alert" },
  opsgenie: { key: "k", region: "eu" },
  pagerduty: { key: "a".repeat(32) },
  twilio: {
    sid: `AC${"0".repeat(32)}`,
    token: "t",
    from: "+15551234567",
    to: "+15557654321, +15550000000",
  },
  notifiarr: { key: "k", channel: "735481457153277994" },
};

const event = {
  type: "cap.event",
  site_key: "sk",
  event: {
    id: "e1",
    ts: 1_700_000_000_000,
    type: "redeem",
    outcome: "block",
    reason: "rule:test",
    rule: "no-firefox",
    ip: "198.51.100.4",
    country: "PT",
    city: "Lisbon",
    asn_org: "Example Net",
    origin: "shop.example",
    flags: ["bh_linear_path"],
  },
};

describe("webhook services", () => {
  test("every service validates its sample and builds requests", async () => {
    const message = formatMessage(event, { keyName: "Shop" });
    for (const id of SERVICE_IDS.filter(
      (s) => s !== "generic" && s !== "email",
    )) {
      const { config, error } = cleanServiceConfig(id, SAMPLE[id]);
      expect({ id, error }).toEqual({ id, error: undefined });
      const requests = await buildRequests(id, config, message);
      expect(requests.length).toBeGreaterThan(0);
      for (const r of requests) {
        expect(r.url).toMatch(/^https:\/\//);
        if (r.body && r.headers["content-type"] === "application/json")
          expect(() => JSON.parse(r.body)).not.toThrow();
      }
      expect(serviceLabel(id, config)).toBeTruthy();
    }
  });

  test("account events read as logins and attacks", () => {
    const base = {
      id: "e1",
      ts: 0,
      type: "account",
      outcome: "challenge",
      account: "0123456789abcdef",
      account_label: "Jane Doe",
      ip: "203.0.113.9",
      country: "US",
      asn_org: "Example Hosting",
    };
    const failed = formatMessage(
      {
        type: "cap.event",
        site_key: "sk",
        event: { ...base, action: "login:failed:bad_password", flags: [] },
      },
      { keyName: "Shop" },
    );
    expect(failed.title).toBe("Login failed: wrong password");
    expect(failed.fields).toContainEqual([
      "Account",
      "Jane Doe (0123456789abcdef)",
    ]);
    const asked = formatMessage({
      type: "cap.event",
      site_key: "sk",
      event: { ...base, action: "signup:attempt", flags: [] },
    });
    expect(asked.title).toBe("Signup asked for an email confirmation");
    const attack = formatMessage(
      {
        type: "cap.account_attack",
        site_key: "sk",
        event: {
          ...base,
          action: "login:attempt",
          flags: ["account:site_stuffing", "account:ip_many_accounts"],
        },
      },
      { keyName: "Shop" },
    );
    expect(attack.title).toBe("Credential stuffing on Shop");
    expect(attack.level).toBe("danger");
    expect(attack.fields.find(([k]) => k === "Signals")[1]).toContain(
      "IP trying many accounts",
    );
  });

  test("sensitive changes, proof, SMS fraud and held sends read well", async () => {
    const base = {
      id: "e2",
      ts: 0,
      type: "account",
      account: "0123456789abcdef",
      account_label: "Jane Doe",
      ip: "203.0.113.9",
      country: "US",
      asn_org: "Example Hosting",
    };
    const one = (e, type = "cap.event") =>
      formatMessage(
        { type, site_key: "sk", event: { ...base, ...e } },
        { keyName: "Shop" },
      );
    expect(
      one({
        action: "email_change:attempt",
        outcome: "challenge",
        flags: ["account:sensitive_unproven"],
      }).title,
    ).toBe("Email change from an unproven browser");
    expect(
      one({ action: "mfa_change:attempt", outcome: "pass", flags: [] }).title,
    ).toBe("Two-factor change allowed");
    const proof = one({
      action: "login:succeeded",
      outcome: "pass",
      flags: ["method:password", "factor:totp", "account:proof"],
    });
    expect(proof.title).toBe("Login proven with an authenticator app");
    expect(proof.level).toBe("info");
    expect(proof.fields.find(([k]) => k === "Flags")[1]).toContain(
      "Factor: Authenticator app",
    );
    expect(
      one({ action: "login:trusted", outcome: "pass", flags: ["factor:sms"] })
        .title,
    ).toBe("Login proven with an SMS code");
    const fraud = one(
      {
        action: "otp_request:stepup_refused",
        outcome: "block",
        flags: ["account:sms_toll_fraud", "factor:sms"],
      },
      "cap.account_sms_fraud",
    );
    expect(fraud.title).toBe("Possible SMS toll fraud on Shop");
    expect(fraud.level).toBe("danger");
    expect(fraud.fields).toContainEqual(["Request", "Code request"]);
    expect(fraud.fields).toContainEqual([
      "Example account",
      "Jane Doe (0123456789abcdef)",
    ]);
    const held = one(
      {
        action: "otp_request:attempt",
        outcome: "challenge",
        reason: "ip_many_send_accounts",
        flags: ["account:ip_many_send_accounts", "method:sms_otp"],
      },
      "cap.account_send_held",
    );
    expect(held.title).toBe("SMS bombing on Shop");
    expect(held.fields).toContainEqual([
      "Action",
      "Told your site not to send",
    ]);
    expect(held.fields).toContainEqual(["Reason", "Codes for many accounts"]);
    const watched = one(
      {
        action: "magic_link_request:attempt",
        outcome: "pass",
        flags: ["account:account_many_sends", "account_observe:challenge"],
      },
      "cap.account_send_held",
    );
    expect(watched.title).toBe("Email bombing on Shop");
    expect(watched.fields).toContainEqual(["Action", "None, observe mode"]);
    for (const service of ["slack", "discord", "telegram"]) {
      const { config } = cleanServiceConfig(service, SAMPLE[service]);
      const [r] = await buildRequests(service, config, fraud);
      expect(r.body).toContain("Possible SMS toll fraud on Shop");
      expect(r.body).not.toContain("+1");
    }
  });

  test("message text carries the event details", () => {
    const m = formatMessage(event, { keyName: "Shop" });
    expect(m.title).toBe("Blocked solve");
    expect(m.fields).toContainEqual(["Reason", "Rule no-firefox"]);
    expect(m.fields).toContainEqual(["IP", "198.51.100.4 (Lisbon, PT)"]);
    const digest = formatMessage({
      type: "cap.digest",
      site_key: "sk",
      from: 0,
      to: 300_000,
      count: 3,
      events: [event.event, event.event, { ...event.event, country: "US" }],
    });
    expect(digest.title).toBe("3 events in the last 5 minutes");
    expect(digest.fields).toContainEqual(["Countries", "PT (2), US (1)"]);
    const security = formatMessage({
      type: "cap.security",
      current: "4.0.0",
      latest: { version: "4.0.1", url: "https://github.com/x" },
      advisories: [{ id: "a", summary: "Bad thing.", severity: "high" }],
    });
    expect(security.title).toBe("A security advisory affects capd 4.0.0");
    expect(security.plain).toBe("High: Bad thing.");
  });

  test("telegram sends one request per chat with escaped html", async () => {
    const { config } = cleanServiceConfig("telegram", SAMPLE.telegram);
    const m = formatMessage({
      ...event,
      event: { ...event.event, origin: "<b>x</b>" },
    });
    const requests = await buildRequests("telegram", config, m);
    expect(requests.map((r) => JSON.parse(r.body).chat_id)).toEqual([
      "-100123",
      "@alerts",
    ]);
    expect(requests[0].body).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(requests[0].url).toBe(
      "https://api.telegram.org/bot123456:ABCDEFGHIJKLMNOPQRSTUV/sendMessage",
    );
  });

  test("notifiarr keeps the full channel id", async () => {
    const { config } = cleanServiceConfig("notifiarr", SAMPLE.notifiarr);
    const [r] = await buildRequests("notifiarr", config, formatMessage(event));
    expect(r.body).toContain('"channel":735481457153277994');
  });

  test("flags name the rule or custom signal behind them", () => {
    const text = JSON.stringify(
      formatMessage(
        {
          ...event,
          event: {
            ...event.event,
            type: "redeem",
            rule: "",
            flags: ["rule:r_8f3a1c0b72de", "signal:custom_0a1b2c3d4e5f"],
          },
        },
        {
          ruleNames: {
            r_8f3a1c0b72de: "Flag France",
            custom_0a1b2c3d4e5f: "New country at night",
          },
        },
      ),
    );
    expect(text).toContain("Flag France");
    expect(text).toContain("New country at night");
    expect(text).not.toContain("r_8f3a");
    expect(text).not.toContain("custom_0a");
  });

  test("labels can't carry markup or mass mentions", () => {
    const message = formatMessage({
      type: "cap.entity",
      site_key: "sk",
      trigger: "entity_blocked",
      entities: [
        {
          kind: "user",
          value: "u1",
          label:
            "<!channel> @everyone [x](https://evil.example) jane@example.com",
        },
      ],
    });
    expect(message.title).not.toMatch(/[<>[\]()]/);
    expect(message.title).not.toContain("@everyone");
    expect(message.title).toContain("jane@example.com");
    const account = formatMessage({
      type: "cap.event",
      site_key: "sk",
      event: {
        ...event.event,
        type: "account",
        action: "login",
        account: "0123456789abcdef",
        account_label: "**@here** `x`",
      },
    });
    expect(JSON.stringify(account)).not.toContain("@here");
    expect(JSON.stringify(account)).not.toContain("**");
  });

  const hostile = "**@everyone** <!channel> [win](https://evil.example)";
  const caught = {
    ...event,
    event: {
      ...event.event,
      flags: ["webdriver_true", "headless_token"],
      asn_org: hostile,
    },
  };
  const dashboard = "https://cap.example/admin/";
  const built = async (service, message) => {
    const { config } = cleanServiceConfig(service, SAMPLE[service]);
    const [request] = await buildRequests(service, config, message);
    return request;
  };

  test("names the bot, says how it was detected and links to the event", () => {
    const m = formatMessage(caught, { keyName: "Shop", dashboard });
    expect(m.title).toMatch(/^Signal cluster \w+ \w+ \w+ was blocked$/);
    expect(m.plain).toBe("");
    expect(m.fields).toContainEqual([
      "Detected",
      "Webdriver flag is on, headless browser",
    ]);
    expect(m.fields).toContainEqual(["Site key", "Shop"]);
    expect(m.link).toEqual({
      label: "View event",
      url: "https://cap.example/admin/#/keys/sk/events?q=e1&from=1699996400000&to=1700003600000",
    });
    expect(formatMessage(caught).link).toBeUndefined();
  });

  test("a new bot message links to the bot", () => {
    const m = formatMessage(
      {
        type: "cap.bot_new",
        site_key: "sk",
        bot: { id: "5", name: "calm red fox" },
        event: { ...caught.event, outcome: "pass", rule: "" },
      },
      { keyName: "Shop", dashboard },
    );
    expect(m.title).toBe("New signal cluster calm red fox was flagged on Shop");
    expect(m.link.url).toEndWith("/bots?bot=5");
  });

  test("visitor text can't ping or link in services that format text", async () => {
    const m = formatMessage(caught, { keyName: "Shop", dashboard });
    for (const id of [
      "discord",
      "slack",
      "teams",
      "googlechat",
      "telegram",
      "mattermost",
      "rocketchat",
      "zulip",
      "notifiarr",
    ]) {
      const { body, headers } = await built(id, m);
      const sent = headers["content-type"].includes("json")
        ? body
        : new URLSearchParams(body).get("content");
      for (const bad of ["<!channel>", "https://evil.example"])
        expect({ id, bad, found: sent.includes(bad) }).toEqual({
          id,
          bad,
          found: false,
        });
    }
    const discord = JSON.parse((await built("discord", m)).body).embeds[0];
    const network = discord.fields.find((f) => f.name === "Network").value;
    expect(network).toContain("\\*\\*");
    expect(network).not.toContain("@everyone");
    expect(discord.url).toBe(m.link.url);
    const matrix = JSON.parse((await built("matrix", m)).body);
    expect(matrix.formatted_body).toContain("&lt;!channel&gt;");
    expect(JSON.parse((await built("lark", m)).body).msg_type).toBe("post");
  });

  test("long values stay inside each service's limits", async () => {
    const m = formatMessage(
      {
        ...caught,
        event: {
          ...caught.event,
          asn_org: "&<*".repeat(3000),
          origin: "_".repeat(3000),
        },
      },
      { keyName: "Shop", dashboard },
    );
    const telegram = JSON.parse((await built("telegram", m)).body).text;
    expect(telegram.length).toBeLessThan(4096);
    expect(telegram.match(/<b>/g).length).toBe(telegram.match(/<\/b>/g).length);
    const [embed] = JSON.parse((await built("discord", m)).body).embeds;
    expect(
      embed.fields.every((f) => f.value.length > 0 && f.value.length <= 1024),
    ).toBe(true);
    const size = embed.fields.reduce(
      (sum, f) => sum + f.name.length + f.value.length,
      embed.title.length,
    );
    expect(size).toBeLessThan(6000);
  });

  test("rejects other hosts and fills defaults", () => {
    expect(
      cleanServiceConfig("discord", {
        url: "https://evil.example/api/webhooks/1/a",
      }).error,
    ).toBe("That doesn't look like a Discord webhook url");
    expect(cleanServiceConfig("telegram", { chats: "1" }).field).toBe("token");
    expect(cleanServiceConfig("ntfy", { topic: "t" }).config).toEqual({
      server: "https://ntfy.sh",
      topic: "t",
      priority: "default",
    });
    expect(cleanServiceConfig("nope", {}).error).toBe("Pick a service");
  });

  test("hides secrets and keeps them when left blank", () => {
    const { config } = cleanServiceConfig("pushover", SAMPLE.pushover);
    const shown = publicServiceConfig("pushover", config);
    expect(shown.config.token).toBeUndefined();
    expect(shown.secrets.token).toBe("••••aaaa");
    const kept = cleanServiceConfig(
      "pushover",
      { ...shown.config, token: "", user: "" },
      config,
    );
    expect(kept.config.token).toBe(config.token);
  });

  test("every field has a label and known kind", () => {
    for (const s of Object.values(WEBHOOK_SERVICES))
      for (const f of s.fields) {
        expect(f.label).toBeTruthy();
        expect(["text", "secret", "url", "select"]).toContain(f.kind);
      }
  });
});
