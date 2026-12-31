import { afterAll, expect, test } from "bun:test";
import { tmpdir } from "node:os";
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
  test.skip(`email domains skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `email-domains-test-${process.pid}:`;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.HIDE_RATELIMIT_IP_WARNING = "true";
  process.env.DATA_DIR = `${tmpdir()}/cap-email-domains-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { auth } = await import("../src/auth.js");
  const { server } = await import("../src/server.js");
  const { clusterRoutes } = await import("../src/cluster-routes.js");
  const { listEmailDomains } = await import("../src/account/email-domains.js");
  const { domainClass, domainKinds } = await import("../src/account/email.js");
  const { DISPOSABLE_LIST_ID } = await import("../src/policy/lists.js");
  const { db } = await import("../src/db.js");
  const app = new Elysia().use(auth).use(server).use(clusterRoutes);

  const call = async (method, path, authorization, body) => {
    const res = await app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(authorization && { Authorization: authorization }),
        },
        body: body && JSON.stringify(body),
      }),
    );
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };

  const { json: session } = await call("POST", "/auth/login", null, {
    admin_key: process.env.ADMIN_KEY,
  });
  const admin = `Bearer ${btoa(
    JSON.stringify({
      token: session.session_token,
      hash: session.hashed_token,
    }),
  )}`;
  const makeKey = async (enabled) => {
    const { json } = await call("POST", "/server/keys", admin, {
      level: "balanced",
      name: "Domains",
    });
    await call("PUT", `/server/keys/${json.siteKey}/config`, admin, {
      account: { enabled },
    });
    return json.siteKey;
  };
  const siteKey = await makeKey(true);
  const other = await makeKey(true);
  const off = await makeKey(false);
  const HOUR = 3_600_000;
  const now = Date.now();
  const hash = (n) => n.toString(16).padStart(16, "0");

  const PEOPLE = [
    ["anna@gmail.com", ["signup:succeeded", "login:succeeded"]],
    ["ben@Gmail.com", ["login:succeeded", "login:attempt!", "login:attempt!"]],
    ["cleo@shop.co.uk", ["login:succeeded"]],
    ["dan@mail.shop.co.uk", ["signup:succeeded"]],
    ["eve@tempbox.example.org", ["signup:attempt!"]],
    ["fay@duck.com", ["login:succeeded"]],
    ["plainname", ["login:succeeded"]],
    ["two words@odd.com", ["login:succeeded"]],
    [null, ["login:succeeded"]],
  ];
  for (const [i, [label, actions]] of PEOPLE.entries()) {
    const account = hash(i + 1);
    if (label) await db.set(`acl:${siteKey}:${account}`, label);
    for (const action of actions)
      events.recordEvent({
        site_key: siteKey,
        type: "account",
        account,
        action: action.replace("!", ""),
        outcome: action.endsWith("!") ? "block" : "pass",
        ts: now - (i + 1) * HOUR,
      });
  }
  await db.set(`acl:${siteKey}:${hash(99)}`, "old@ancient.net");
  events.recordEvent({
    site_key: siteKey,
    type: "account",
    account: hash(99),
    action: "login:succeeded",
    outcome: "pass",
    ts: now - 20 * 24 * HOUR,
  });
  await db.hset(`list:${DISPOSABLE_LIST_ID}:items`, {
    "email_domain:example.org": "{}",
  });
  await events.flush();

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys.length) await db.send("DEL", keys);
  });

  const list = (query = "", key = siteKey, authorization = admin) =>
    call("GET", `/server/keys/${key}/email-domains${query}`, authorization);
  const named = (json) => json.rows.map((row) => row.name);

  test("groups accounts by domain with counts and kinds", async () => {
    const { status, json } = await list();
    expect(status).toBe(200);
    expect(json).toMatchObject({ by: "domain", total: 5, truncated: false });
    expect(json.rows[0]).toEqual({
      name: "gmail.com",
      users: 2,
      signups: 1,
      logins: 2,
      blocked: 1,
      last: now - HOUR,
      kind: "free",
    });
    const kinds = Object.fromEntries(json.rows.map((r) => [r.name, r.kind]));
    expect(kinds).toEqual({
      "gmail.com": "free",
      "shop.co.uk": null,
      "mail.shop.co.uk": null,
      "tempbox.example.org": "disposable",
      "duck.com": "relay",
    });
  });

  test("groups by ending, with co.uk as one ending", async () => {
    const { json } = await list("?by=ending");
    expect(json.rows.map((r) => [r.name, r.users])).toEqual([
      [".com", 3],
      [".co.uk", 2],
      [".org", 1],
    ]);
    expect(json.rows[0]).not.toHaveProperty("kind");
  });

  test("searches, sorts and pages", async () => {
    expect(named((await list("?search=SHOP")).json)).toEqual([
      "mail.shop.co.uk",
      "shop.co.uk",
    ]);
    expect(named((await list("?search=@gmail.com")).json)).toEqual([
      "gmail.com",
    ]);
    expect((await list("?search=anna")).json.total).toBe(0);
    expect(named((await list("?sort=blocked")).json).slice(0, 2)).toEqual([
      "tempbox.example.org",
      "gmail.com",
    ]);
    expect(named((await list("?sort=last")).json)[1]).toBe("shop.co.uk");
    const second = (await list("?sort=last&limit=2&page=2")).json;
    expect(second.total).toBe(5);
    expect(named(second)).toEqual(["mail.shop.co.uk", "tempbox.example.org"]);
    expect((await list("?sort=name")).status).toBe(422);
  });

  test("reads only the range asked for", async () => {
    expect(named((await list("?range=7d")).json)).not.toContain("ancient.net");
    expect(named((await list("?range=30d")).json)).toContain("ancient.net");
  });

  test("answers with domains and no email or account hash", async () => {
    const { text } = await list("?range=all");
    expect(text).not.toContain("@");
    expect(text).not.toMatch(/anna|cleo|plainname|two words/);
    expect(text).not.toContain(hash(1));
  });

  test("says when it read only the latest accounts", async () => {
    const ctx = { siteKey: [siteKey], from: now - 7 * 24 * HOUR, to: now + 1 };
    const cut = await listEmailDomains(siteKey, ctx, { cap: 2 });
    expect(cut).toMatchObject({ truncated: true, accounts: 2, total: 1 });
    const exact = await listEmailDomains(siteKey, ctx, { cap: 9 });
    expect(exact).toMatchObject({ truncated: false, accounts: 9 });
  });

  test("batched kinds agree with the single lookup", async () => {
    await db.set("emxh:hosted-relay.com", "mx1.simplelogin.co");
    await db.set("emxh:hosted-temp.com", "mail.burner-mx.net");
    await db.send("SADD", ["emxd:mail.burner-mx.net", "a.io", "b.io", "c.io"]);
    const domains = [
      "gmail.com",
      "duck.com",
      "tempbox.example.org",
      "shop.co.uk",
      "hosted-relay.com",
      "hosted-temp.com",
    ];
    const kinds = await domainKinds(domains);
    for (const domain of domains) {
      const one = await domainClass(domain);
      expect([domain, kinds[domain] === "disposable"]).toEqual([
        domain,
        one.disposable,
      ]);
      expect([domain, kinds[domain] === "relay"]).toEqual([domain, one.relay]);
    }
    expect(kinds["hosted-temp.com"]).toBe("disposable");
  });

  test("refuses keys without access, no login and projects without accounts", async () => {
    const { json } = await call("POST", "/server/settings/apikeys", admin, {
      name: "scoped",
      siteKeys: [other],
      readonly: true,
    });
    const bot = `Bot ${json.apiKey}`;
    expect((await list("", siteKey, bot)).status).toBe(403);
    expect((await list("", other, bot)).status).toBe(200);
    expect((await list("", siteKey, null)).status).toBe(401);
    expect((await list("", off)).status).toBe(403);
    expect((await list("", "nope")).status).toBe(404);
  });
}
