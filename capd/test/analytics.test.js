import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const backends = [["duckdb"]];
if (process.env.TEST_CLICKHOUSE_URL) backends.push(["clickhouse"]);

if (!redisAvailable) {
  test.skip(`analytics integration skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.DATA_DIR = join(
    tmpdir(),
    `cap-events-${process.pid}-${Date.now()}`,
  );

  const { saveServerSettings } = await import("../src/server-settings.js");

  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { db } = await import("../src/db.js");
  const events = await import("../src/events/index.js");
  const analytics = await import("../src/events/analytics.js");
  const { saveRules } = await import("../src/policy/rules.js");
  const lists = await import("../src/policy/lists.js");
  const webhooks = await import("../src/policy/webhooks.js");
  const { hashSecret } = await import("../src/secret-hash.js");

  const { setHeaders } = await import("../src/settings-cache.js");
  setHeaders({ ipHeader: "X-Forwarded-For", countryHeader: "", asnHeader: "" });

  await events.initEvents();
  webhooks.startWebhooks();

  const fnv1a = (str) => {
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash +=
        (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return hash >>> 0;
  };
  const prng = (seed, length) => {
    let state = fnv1a(seed);
    let result = "";
    while (result.length < length) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      result += state.toString(16).padStart(8, "0");
    }
    return result.substring(0, length);
  };
  const solve = (token, c, s, d) =>
    Array.from({ length: c }, (_, i) => {
      const salt = prng(`${token}${i + 1}`, s);
      const target = prng(`${token}${i + 1}d`, d);
      for (let n = 0; ; n++) {
        if (
          createHash("sha256")
            .update(salt + n)
            .digest("hex")
            .startsWith(target)
        )
          return n;
      }
    });

  const app = new Elysia().use(capServer).use(siteverifyServer);
  const SITE_KEY = `t${Math.random().toString(16).slice(2, 11)}`;
  const SECRET_KEY = "sk-analytics-test-secret";
  const baseConfig = {
    challengeCount: 2,
    saltSize: 16,
    difficulty: 1,
    instrumentation: false,
  };

  const setConfig = async (extra = {}) => {
    await db.send("HSET", [
      `key:${SITE_KEY}`,
      "config",
      JSON.stringify({ ...baseConfig, ...extra }),
    ]);
    invalidateKeyCache(SITE_KEY);
  };

  const call = (
    path,
    { ip = "198.51.100.7", ua = "Mozilla/5.0 Chrome/142.0", body } = {},
  ) =>
    app.handle(
      new Request(`http://localhost/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
          "user-agent": ua,
          origin: "https://shop.example",
          "accept-language": "pt-PT,pt;q=0.9",
        },
        ...(body && { body: JSON.stringify(body) }),
      }),
    );

  const fullSolve = async (opts = {}) => {
    const res = await call(`${SITE_KEY}/challenge`, opts);
    if (res.status !== 200)
      return { status: res.status, stage: "challenge", body: await res.json() };
    const ch = await res.json();
    const solutions = solve(
      ch.token,
      ch.challenge.c,
      ch.challenge.s,
      ch.challenge.d,
    );
    const red = await call(`${SITE_KEY}/redeem`, {
      ...opts,
      body: { token: ch.token, solutions },
    });
    return {
      status: red.status,
      stage: "redeem",
      body: await red.json(),
      challenge: ch,
    };
  };

  beforeAll(async () => {
    await db.send("HSET", [
      `key:${SITE_KEY}`,
      "jwtSecret",
      "analytics-test-jwt-secret-32-bytes!!",
      "secretHash",
      hashSecret(SECRET_KEY),
      "name",
      "analytics test",
    ]);
    await db.sadd("keys", SITE_KEY);
    await setConfig();
  });

  afterAll(async () => {
    await db.send("DEL", [
      `key:${SITE_KEY}`,
      `rules:${SITE_KEY}`,
      `webhooks:${SITE_KEY}`,
    ]);
    await db.srem("keys", SITE_KEY);
    await events.getStore().deleteSite(SITE_KEY);
  });

  describe("event log", () => {
    test("records challenge, redeem and siteverify with request context", async () => {
      const r = await fullSolve();
      expect(r.status).toBe(200);
      const verify = await call("siteverify", {
        ip: "203.0.113.250",
        body: { secret: SECRET_KEY, response: r.body.token },
      });
      expect(await verify.json()).toEqual({ success: true });
      await events.flush();

      const { events: rows } = await analytics.listEvents(SITE_KEY, {
        range: "1h",
      });
      const types = rows.map((e) => `${e.type}:${e.outcome}`);
      expect(types).toContain("challenge:pass");
      expect(types).toContain("redeem:pass");
      expect(types).toContain("siteverify:pass");
      const redeem = rows.find((e) => e.type === "redeem");
      expect(redeem.ip).toBe("198.51.100.7");
      expect(redeem.origin).toBe("shop.example");
      expect(redeem.lang).toBe("pt-PT");
      expect(redeem.browser).toBe("Chrome");
      expect(redeem.solve_ms).toBeGreaterThanOrEqual(0);
      expect(redeem.token_id).toBe(r.body.token.split(":")[1]);
      const check = rows.find((e) => e.type === "siteverify");
      expect(check.ip).toBe("198.51.100.7");

      const detail = await analytics.eventDetail(SITE_KEY, redeem.id);
      expect(detail.related.chain.some((e) => e.type === "siteverify")).toBe(
        true,
      );
    });

    test("a refused solve returns a reference that finds its event", async () => {
      const res = await call(`${SITE_KEY}/redeem`, {
        body: { token: "nope", solutions: [1] },
      });
      const { reference } = await res.json();
      await events.flush();
      const { event } = await analytics.eventDetail(SITE_KEY, reference);
      expect(event.type).toBe("redeem");
      expect(event.outcome).toBe("fail");
    });

    test("overview counts outcomes and top dimensions", async () => {
      await call(`${SITE_KEY}/redeem`, {
        body: { token: "nope", solutions: [1] },
      });
      await events.flush();
      const o = await analytics.overview(SITE_KEY, { range: "24h" });
      expect(o.summary.solved).toBeGreaterThanOrEqual(1);
      expect(o.summary.failed).toBeGreaterThanOrEqual(1);
      expect(o.summary.verified).toBeGreaterThanOrEqual(1);
      expect(o.series.reduce((s, b) => s + b.solved, 0)).toBe(o.summary.solved);
      const top = await analytics.topDimensions(SITE_KEY, {
        range: "24h",
        dims: ["reason", "browser", "origin"],
      });
      expect(top.reason.some((r) => r.value === "invalid_token")).toBe(true);
      expect(top.origin[0].value).toBe("shop.example");
    });

    test("city dimension carries country and coordinates", async () => {
      for (const lat of [38.7, 38.74])
        events.recordEvent({
          site_key: SITE_KEY,
          type: "siteverify",
          outcome: "pass",
          reason: "ok",
          country: "PT",
          city: "Lisbon",
          lat,
          lon: -9.14,
        });
      await events.flush();
      const top = await analytics.topDimensions(SITE_KEY, {
        range: "1h",
        dims: ["city"],
      });
      const lisbon = top.city.find((r) => r.value === "Lisbon");
      expect(lisbon.n).toBe(2);
      expect(lisbon.label).toBe("PT");
      expect(lisbon.lat).toBeCloseTo(38.72, 1);
      expect(lisbon.lon).toBeCloseTo(-9.14, 1);
      expect(top.city.some((r) => r.value === "")).toBe(false);
      const only = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        filters: analytics.parseFilters(["city:Lisbon"]),
      });
      expect(only.events).toHaveLength(2);
      expect(only.events.every((e) => e.city === "Lisbon")).toBe(true);
    });

    test("account overview breaks down reasons, failures, IPs and verdicts", async () => {
      const base = {
        site_key: SITE_KEY,
        type: "account",
        country: "US",
        asn: 64500,
        asn_org: "Example Hosting",
        ip: "203.0.113.77",
      };
      for (const [i, account] of ["a1", "a2", "a3"].entries()) {
        events.recordEvent({
          ...base,
          account: `${account}`.padEnd(16, "0"),
          action: "login:attempt",
          outcome: i ? "challenge" : "pass",
          reason: i ? "ip_many_accounts" : "",
          flags: i
            ? ["account:ip_many_accounts"]
            : ["account_observe:challenge"],
        });
        events.recordEvent({
          ...base,
          account: `${account}`.padEnd(16, "0"),
          action: "login:failed:bad_password",
          outcome: "challenge",
          reason: "bad_password",
          flags: [],
        });
      }
      await events.flush();
      const o = await analytics.accountOverview(SITE_KEY, { range: "1h" });
      expect(o.reasons[0]).toMatchObject({ v: "ip_many_accounts", n: 2 });
      expect(o.failures[0]).toMatchObject({ v: "bad_password", n: 3 });
      expect(o.ips[0]).toMatchObject({ v: "203.0.113.77", accounts: 3 });
      expect(o.countries[0]).toMatchObject({ v: "US", failed: 3 });
      expect(o.verdicts).toMatchObject({
        allowed: 1,
        challenged: 2,
        observed: 1,
      });
      expect(o.recent.length).toBeGreaterThanOrEqual(5);
      expect(o.recent[0].flags).toBeArray();
    });

    test("account events filter by event, step, method and factor", async () => {
      const base = {
        site_key: SITE_KEY,
        type: "account",
        account: "f1".padEnd(16, "0"),
        ip: "203.0.113.88",
        outcome: "pass",
        reason: "",
      };
      const rows = [
        ["email_change:attempt", ["method:password"]],
        ["email_change:stepup", ["factor:email"]],
        ["email_changes:attempt", []],
        [
          "login:succeeded",
          ["method:passkey", "factor:passkey", "account:proof"],
        ],
        ["login:trusted", ["method:password", "factor:totp"]],
      ];
      for (const [action, flags] of rows)
        events.recordEvent({ ...base, action, flags });
      await events.flush();
      const list = async (...f) =>
        (
          await analytics.listEvents(SITE_KEY, {
            range: "1h",
            filters: analytics.parseFilters([...f, "ip:203.0.113.88"]),
          })
        ).events
          .map((e) => e.action)
          .sort();
      expect(await list("action:email_change")).toEqual([
        "email_change:attempt",
        "email_change:stepup",
      ]);
      expect(await list("action:email_change:stepup")).toEqual([
        "email_change:stepup",
      ]);
      expect(await list("-action:email_change", "action:login")).toEqual([
        "login:succeeded",
        "login:trusted",
      ]);
      expect(await list("flag:method:passkey")).toEqual(["login:succeeded"]);
      expect(await list("flag:factor:totp")).toEqual(["login:trusted"]);
      expect(await list("flag:factor:totp", "flag:factor:passkey")).toEqual([
        "login:succeeded",
        "login:trusted",
      ]);
    });

    test("filters and text search narrow the list", async () => {
      await fullSolve({ ip: "192.0.2.44" });
      await events.flush();
      const only = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        filters: analytics.parseFilters(["ip:192.0.2.44"]),
      });
      expect(only.events.length).toBeGreaterThan(0);
      expect(only.events.every((e) => e.ip === "192.0.2.44")).toBe(true);
      const excluded = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        filters: analytics.parseFilters(["-ip:192.0.2.44"]),
      });
      expect(excluded.events.some((e) => e.ip === "192.0.2.44")).toBe(false);
      const searched = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        q: "192.0.2",
      });
      expect(searched.events.every((e) => e.ip.startsWith("192.0.2"))).toBe(
        true,
      );
      expect(searched.events.length).toBeGreaterThan(0);
      for (const q of ["%", "192_0", "192.0.%"]) {
        const wild = await analytics.listEvents(SITE_KEY, { range: "1h", q });
        expect(wild.events).toHaveLength(0);
      }
      expect(analytics.parseFilters(["bogus:1", "ip:", "flag:bh_x"])).toEqual([
        { field: "flag", neg: false, value: "bh_x" },
      ]);
    });

    test("samples events across the whole range", async () => {
      const to = Date.now();
      const from = to - 3_600_000;
      const sample = await analytics.sampleEvents(SITE_KEY, {
        from,
        to,
        filters: [],
      });
      const { events } = await analytics.listEvents(SITE_KEY, {
        from,
        to,
        limit: 200,
      });
      expect(sample.windows).toHaveLength(12);
      expect(sample.windows.map((w) => w.total)).toEqual(
        sample.windows.map((w) => w.events.length),
      );
      expect(events.length).toBeGreaterThan(0);
      expect(
        sample.windows
          .flatMap((w) => w.events)
          .map((e) => e.id)
          .toSorted(),
      ).toEqual(events.map((e) => e.id).toSorted());
      sample.windows.forEach((w, i) => {
        for (const e of w.events)
          expect(Math.min(11, Math.floor((e.ts - from) / 300_000))).toBe(i);
      });
    });

    test("paginates with a cursor", async () => {
      const first = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        limit: 2,
      });
      expect(first.events).toHaveLength(2);
      expect(first.next).toBeTruthy();
      const second = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        limit: 2,
        cursor: first.next,
      });
      expect(second.events[0].id).not.toBe(first.events[1].id);
      expect(second.events[0].ts).toBeLessThanOrEqual(first.events[1].ts);
    });
  });

  describe("account protection toggle", () => {
    test("an off project does no account work at /challenge and /redeem", async () => {
      const { noteNetworkOutcome } = await import(
        "../src/account/reputation.js"
      );
      const flagsFor = async (ip) => {
        await events.flush();
        const rows = await analytics.listEvents(SITE_KEY, {
          range: "1h",
          filters: analytics.parseFilters([`ip:${ip}`, "type:challenge"]),
        });
        expect(rows.events.length).toBeGreaterThan(0);
        return rows.events.flatMap((e) => e.flags ?? []);
      };
      for (const ip of ["203.0.113.61", "203.0.113.62"])
        for (let i = 0; i < 40; i++)
          await noteNetworkOutcome(SITE_KEY, { ip, asn: 0 }, true);

      await setConfig({ account: { enabled: true, mode: "observe" } });
      expect((await fullSolve({ ip: "203.0.113.61" })).status).toBe(200);
      expect(
        (await flagsFor("203.0.113.61")).some((f) => f.startsWith("observe_")),
      ).toBe(true);

      await setConfig({ account: { mode: "observe" } });
      const off = await fullSolve({ ip: "203.0.113.62" });
      expect(off.status).toBe(200);
      const flags = await flagsFor("203.0.113.62");
      expect(flags.some((f) => f.startsWith("observe_"))).toBe(false);
      const record = JSON.parse(await db.get(`token:${off.body.token}`));
      expect(record.fr).toBeUndefined();
      expect(record.c.ua).toBeUndefined();
      expect(record.c.ik).toBeUndefined();
      await setConfig();
    });
  });

  describe("rules and lists", () => {
    test("a list rule blocks at the challenge", async () => {
      const id = await lists.createList({ name: "test bad ips" });
      await lists.addItems(id, [{ kind: "cidr", value: "203.0.113.0/24" }]);
      await saveRules(SITE_KEY, [
        {
          id: "bad-ips",
          name: "bad ips",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "list", op: "in_list", value: id }],
        },
      ]);
      const blocked = await fullSolve({ ip: "203.0.113.9" });
      expect(blocked.stage).toBe("challenge");
      expect(blocked.status).toBe(403);
      const fine = await fullSolve({ ip: "198.51.100.9" });
      expect(fine.status).toBe(200);
      await events.flush();
      const rows = await analytics.listEvents(SITE_KEY, {
        range: "1h",
        filters: analytics.parseFilters(["rule:bad-ips"]),
      });
      expect(rows.events[0].outcome).toBe("block");
      expect(rows.events[0].reason).toBe("rule:bad-ips");
      await lists.deleteList(id);
    });

    test("harder multiplies the puzzle, flag reaches siteverify", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "pt",
          name: "pt",
          enabled: true,
          match: "all",
          action: "harder",
          factor: 3,
          conditions: [{ field: "lang", op: "starts_with", value: "pt" }],
        },
        {
          id: "chrome-flag",
          name: "chrome",
          enabled: true,
          match: "all",
          action: "flag",
          conditions: [{ field: "browser", op: "eq", value: "chrome" }],
        },
      ]);
      const r = await fullSolve();
      expect(r.challenge.challenge.c).toBe(6);
      const verify = await (
        await call("siteverify", {
          body: { secret: SECRET_KEY, response: r.body.token },
        })
      ).json();
      expect(verify.riskFlags).toContain("rule:chrome-flag");
      expect(verify.rules).toEqual(["pt", "chrome-flag"]);
    });

    test("a puzzle fetched where a harder rule doesn't apply can't be redeemed where it does", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "chrome-harder",
          name: "chrome",
          enabled: true,
          match: "all",
          action: "harder",
          factor: 4,
          conditions: [{ field: "browser", op: "eq", value: "chrome" }],
        },
      ]);
      const ch = await (
        await call(`${SITE_KEY}/challenge`, {
          ua: "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
        })
      ).json();
      expect(ch.challenge.c).toBe(2);
      const moved = await call(`${SITE_KEY}/redeem`, {
        body: {
          token: ch.token,
          solutions: solve(
            ch.token,
            ch.challenge.c,
            ch.challenge.s,
            ch.challenge.d,
          ),
        },
      });
      expect(moved.status).toBe(403);
      expect((await moved.json()).reason).toBe("expired");
      expect((await fullSolve()).status).toBe(200);
    });

    test("result rules block at redeem, allow rules skip signal blocks", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "slow",
          name: "slow",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "solve_ms", op: "gte", value: 0 }],
        },
      ]);
      const r = await fullSolve();
      expect(r.stage).toBe("redeem");
      expect(r.status).toBe(403);
      await saveRules(SITE_KEY, [
        {
          id: "office",
          name: "office",
          enabled: true,
          match: "all",
          action: "allow",
          conditions: [{ field: "ip", op: "in", value: ["10.9.0.0/16"] }],
        },
        {
          id: "slow",
          name: "slow",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "solve_ms", op: "gte", value: 0 }],
        },
      ]);
      expect((await fullSolve({ ip: "10.9.3.3" })).status).toBe(200);
      expect((await fullSolve({ ip: "10.8.3.3" })).status).toBe(403);
      await saveRules(SITE_KEY, []);
    });

    test("ip velocity counts challenges per minute", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "burst",
          name: "burst",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "ip_velocity", op: "gt", value: 3 }],
        },
      ]);
      const ip = `198.18.0.${Math.floor(Math.random() * 200) + 1}`;
      const statuses = [];
      for (let i = 0; i < 5; i++)
        statuses.push((await call(`${SITE_KEY}/challenge`, { ip })).status);
      expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
      expect(statuses.at(-1)).toBe(403);
      await saveRules(SITE_KEY, []);
    });

    test("legacy block-ip entries become a list and a rule", async () => {
      const { migrateLegacyBlocks } = await import("../src/policy/rules.js");
      await db.send("HSET", [
        `blocked:${SITE_KEY}`,
        "192.0.2.200",
        "0",
        "asn:SomeHost",
        "0",
      ]);
      await migrateLegacyBlocks();
      expect(await db.exists(`blocked:${SITE_KEY}`)).toBe(false);
      const list = await lists.getList(lists.keyBlocklistId(SITE_KEY));
      expect(list.items.map((i) => `${i.kind}:${i.value}`).sort()).toEqual([
        "ip:192.0.2.200",
        "org:somehost",
      ]);
      expect((await fullSolve({ ip: "192.0.2.200" })).status).toBe(403);
      await saveRules(SITE_KEY, []);
      await lists.deleteList(lists.keyBlocklistId(SITE_KEY));
    });

    test("validation rejects bad rules", async () => {
      const { validateRules } = await import("../src/policy/rules.js");
      expect(
        validateRules([{ name: "x", action: "nuke", conditions: [] }]).error,
      ).toBeTruthy();
      expect(
        validateRules([
          {
            name: "x",
            action: "block",
            conditions: [{ field: "score", op: "contains", value: "a" }],
          },
        ]).error,
      ).toBeTruthy();
      expect(
        validateRules([
          {
            name: "x",
            action: "block",
            conditions: [{ field: "ua", op: "matches", value: "(" }],
          },
        ]).error,
      ).toBeTruthy();
      const ok = validateRules([
        {
          name: "Same",
          action: "flag",
          conditions: [{ field: "country", op: "in", value: "US, CA" }],
        },
        {
          name: "Same",
          action: "flag",
          conditions: [
            { field: "header", header: "Sec-Fetch-Site", op: "exists" },
          ],
        },
      ]);
      const ids = ok.rules.map((r) => r.id);
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) expect(id).toMatch(/^r_[0-9a-f]{12}$/);
      expect(ok.rules[0].conditions[0].value).toEqual(["US", "CA"]);
    });
  });

  describe("signal policy", () => {
    test("off strips a flag, block rejects it, agents follow per-agent actions", async () => {
      const { applySignalPolicy } = await import("../src/policy/signals.js");
      const result = {
        riskFlags: ["bh_center_hit", "viewport_override", "agent:browser-use"],
        behavior: {
          agent: {
            detected: true,
            name: "browser-use",
            confidence: "high",
            verified: false,
          },
        },
      };
      const p = applySignalPolicy(
        { signalActions: { bh_center_hit: "off", viewport_override: "block" } },
        result,
      );
      expect(p.flags).toEqual(["viewport_override", "agent:browser-use"]);
      expect(p.blockedBy).toBe("viewport_override");
      expect(p.agentBlocked).toBe(false);
      expect(
        applySignalPolicy({ blockAgents: "identified" }, result).agentBlocked,
      ).toBe(true);
      expect(
        applySignalPolicy(
          {
            blockAgents: "identified",
            agentActions: { "browser-use": "allow" },
          },
          result,
        ).agentBlocked,
      ).toBe(false);
      expect(
        applySignalPolicy({ agentActions: { "*": "block" } }, result)
          .agentBlocked,
      ).toBe(true);
      const verified = {
        behavior: {
          agent: {
            detected: true,
            name: "chatgpt-agent",
            confidence: "high",
            verified: true,
          },
        },
      };
      expect(
        applySignalPolicy(
          { blockAgents: "all", allowVerifiedAgents: true },
          verified,
        ).agentBlocked,
      ).toBe(false);
      const claimed = {
        behavior: {
          agent: { ...verified.behavior.agent, verified: false },
        },
      };
      const allowChatgpt = {
        blockAgents: "all",
        agentActions: { "chatgpt-agent": "allow" },
      };
      expect(applySignalPolicy(allowChatgpt, verified).agentBlocked).toBe(
        false,
      );
      expect(applySignalPolicy(allowChatgpt, claimed).agentBlocked).toBe(true);
    });
  });

  describe("webhooks", () => {
    test("delivers signed events for blocks", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const received = [];
      const server = Bun.serve({
        port: 0,
        async fetch(req) {
          received.push({
            sig: req.headers.get("cap-signature"),
            body: await req.text(),
          });
          return new Response("ok");
        },
      });
      const secret = webhooks.newWebhookSecret();
      await webhooks.saveWebhooks(SITE_KEY, [
        {
          id: "wh_test",
          url: `http://localhost:${server.port}/hook`,
          triggers: ["block"],
          enabled: true,
          secret,
        },
      ]);
      await saveRules(SITE_KEY, [
        {
          id: "no-firefox",
          name: "no firefox",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "browser", op: "eq", value: "Firefox" }],
        },
      ]);
      await fullSolve({ ua: "Mozilla/5.0 Firefox/145.0" });
      await fullSolve();
      for (let i = 0; i < 50 && !received.length; i++) await Bun.sleep(20);
      server.stop(true);
      expect(received).toHaveLength(1);
      const [, t, v1] = received[0].sig.match(/^t=(\d+),v1=([0-9a-f]+)$/);
      expect(
        createHmac("sha256", secret)
          .update(`${t}.${received[0].body}`)
          .digest("hex"),
      ).toBe(v1);
      const payload = JSON.parse(received[0].body);
      expect(payload.event.reason).toBe("rule:no-firefox");
      let log = [];
      for (let i = 0; i < 50 && !log.length; i++) {
        log = await webhooks.deliveryLog("wh_test");
        await Bun.sleep(20);
      }
      expect(log[0].ok).toBe(true);
      await saveRules(SITE_KEY, []);
      await webhooks.saveWebhooks(SITE_KEY, []);
      await db.del("webhook:wh_test:log");
      await saveServerSettings({ webhookAllowPrivate: false });
    });

    test("refuses private targets and hides the reason", async () => {
      await saveServerSettings({ webhookAllowPrivate: false });
      let hits = 0;
      const server = Bun.serve({
        port: 0,
        fetch() {
          hits++;
          return new Response("internal");
        },
      });
      const hook = {
        id: "wh_private",
        url: `http://localhost:${server.port}/`,
        triggers: ["all"],
        enabled: true,
        secret: webhooks.newWebhookSecret(),
      };
      for (const url of [
        `http://localhost:${server.port}/`,
        `http://127.0.0.1:${server.port}/`,
        `http://[::ffff:127.0.0.1]:${server.port}/`,
        `http://2130706433:${server.port}/`,
      ]) {
        const res = await webhooks.deliver({ ...hook, url }, { type: "t" });
        expect(res).toEqual({
          ok: false,
          status: 0,
          error: "Couldn't reach the URL",
        });
      }
      const closed = await webhooks.deliver(
        { ...hook, url: "http://127.0.0.1:1/" },
        { type: "t" },
      );
      expect(closed.error).toBe("Couldn't reach the URL");
      server.stop(true);
      expect(hits).toBe(0);
      expect(
        webhooks.validateWebhook({
          url: "http://169.254.169.254/latest",
          triggers: ["all"],
        }).error,
      ).toBe("Webhooks can't point at private or local addresses");
      expect(
        webhooks.validateWebhook({
          url: "http://localhost:8123/?query=SELECT%201",
          triggers: ["all"],
        }).error,
      ).toBe("Webhooks can't point at private or local addresses");
      expect(
        webhooks.validateWebhook({
          url: "https://hooks.example.com/cap",
          triggers: ["all"],
        }).hook.url,
      ).toBe("https://hooks.example.com/cap");
      await db.del("webhook:wh_private:log");
    });

    test("retries drop a hook that was deleted or moved", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const received = [];
      let fail = true;
      const server = Bun.serve({
        port: 0,
        fetch(req) {
          received.push(new URL(req.url).pathname);
          return new Response("", { status: fail ? 503 : 200 });
        },
      });
      await webhooks.saveWebhooks(SITE_KEY, [
        {
          id: "wh_retry",
          url: `http://127.0.0.1:${server.port}/old`,
          triggers: ["all"],
          enabled: true,
          secret: webhooks.newWebhookSecret(),
        },
      ]);
      await fullSolve();
      for (let i = 0; i < 100 && !received.length; i++) await Bun.sleep(20);
      await Bun.sleep(400);
      expect(received.length).toBeGreaterThan(0);
      const before = received.length;
      await webhooks.saveWebhooks(SITE_KEY, [
        {
          id: "wh_retry",
          url: `http://127.0.0.1:${server.port}/new`,
          triggers: ["block"],
          enabled: true,
          secret: webhooks.newWebhookSecret(),
        },
      ]);
      fail = false;
      await Bun.sleep(1_300);
      server.stop(true);
      expect(received.slice(before).filter((p) => p === "/old")).toEqual([]);
      await webhooks.saveWebhooks(SITE_KEY, []);
      await db.del("webhook:wh_retry:log");
      await saveServerSettings({ webhookAllowPrivate: false });
    });

    test("saved secrets stay with the host they were saved for", () => {
      const triggers = ["all"];
      const generic = webhooks.validateWebhook({
        url: "https://example.com/hook",
        triggers,
        headers: [{ name: "X-Upstream-Key", value: "HEADERSECRET" }],
      }).hook;
      const samePath = webhooks.validateWebhook(
        { url: "https://example.com/other", triggers },
        generic,
      );
      expect(samePath.hook.headers).toEqual(generic.headers);
      const moved = webhooks.validateWebhook(
        { url: "https://attacker.example/x", triggers },
        generic,
      );
      expect(moved.hook.headers).toEqual([]);
      const blank = webhooks.validateWebhook(
        {
          url: "https://attacker.example/x",
          triggers,
          headers: [{ name: "X-Upstream-Key", value: "" }],
        },
        generic,
      );
      expect(blank.error).toBeDefined();
      const ntfy = webhooks.validateWebhook({
        service: "ntfy",
        triggers,
        config: { topic: "cap", token: "tk_SUPERSECRET" },
      }).hook;
      const kept = webhooks.validateWebhook(
        { service: "ntfy", triggers, config: { topic: "other" } },
        ntfy,
      );
      expect(kept.hook.config.token).toBe("tk_SUPERSECRET");
      const stolen = webhooks.validateWebhook(
        {
          service: "ntfy",
          triggers,
          config: { server: "https://attacker.example" },
        },
        ntfy,
      );
      expect(stolen.hook.config.token).toBeUndefined();
    });

    test("conditions and filters pick the right events", () => {
      const hook = (triggers, filters = {}) => {
        const r = webhooks.validateWebhook({
          url: "https://example.com/hook",
          triggers,
          filters,
        });
        expect(r.error).toBeUndefined();
        return { ...r.hook, enabled: true };
      };
      const ev = (e) => ({
        type: "redeem",
        outcome: "pass",
        flags: [],
        country: "DE",
        ...e,
      });
      const score = hook(["score"], { score: 0.6 });
      expect(score.filters.score).toBe(0.6);
      expect(webhooks.matches(score, ev({ score: 0.61 }))).toBe(true);
      expect(webhooks.matches(score, ev({ score: 0.4 }))).toBe(false);
      expect(webhooks.matches(score, ev({}))).toBe(false);
      const rules = hook(["rule"], { rules: ["r_one"] });
      expect(webhooks.matches(rules, ev({ rule: "r_one" }))).toBe(true);
      expect(webhooks.matches(rules, ev({ rule: "r_two" }))).toBe(false);
      const anyRule = hook(["rule"]);
      expect(webhooks.matches(anyRule, ev({ rule: "r_two" }))).toBe(true);
      const reason = hook(["reason"], { reasons: ["rate_limited"] });
      expect(
        webhooks.matches(
          reason,
          ev({ outcome: "limit", reason: "rate_limited" }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(reason, ev({ outcome: "fail", reason: "expired" })),
      ).toBe(false);
      const solve = hook(["solve"]);
      expect(webhooks.matches(solve, ev({}))).toBe(true);
      expect(webhooks.matches(solve, ev({ type: "challenge" }))).toBe(false);
      const flagged = hook(["flagged"]);
      expect(webhooks.matches(flagged, ev({ flags: undefined }))).toBe(false);
      const away = hook(["all"], { countries: ["de"], exceptCountries: true });
      expect(away.filters.countries).toEqual(["DE"]);
      expect(webhooks.matches(away, ev({ country: "DE" }))).toBe(false);
      expect(webhooks.matches(away, ev({ country: "US" }))).toBe(true);
      expect(
        webhooks.validateWebhook({
          url: "https://example.com/hook",
          triggers: ["score"],
          filters: { score: 2 },
        }).field,
      ).toBe("score");
      const acct = (e) => ({
        type: "account",
        outcome: "pass",
        flags: [],
        country: "PT",
        ...e,
      });
      const failed = hook(["account_failed"], {
        accountReasons: ["bad_password"],
      });
      expect(
        webhooks.matches(failed, acct({ action: "login:failed:bad_password" })),
      ).toBe(true);
      expect(
        webhooks.matches(
          failed,
          acct({ action: "login:failed:unknown_account" }),
        ),
      ).toBe(false);
      expect(
        webhooks.validateWebhook({
          url: "https://example.com/hook",
          triggers: ["account_failed"],
          filters: { accountReasons: ["nope"] },
        }).field,
      ).toBe("accountReasons");
      const asked = hook(["account_challenge"]);
      expect(
        webhooks.matches(
          asked,
          acct({ action: "login:attempt", outcome: "challenge" }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          asked,
          acct({
            action: "login:attempt",
            flags: ["account_observe:challenge"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          asked,
          acct({ action: "login:succeeded", outcome: "challenge" }),
        ),
      ).toBe(false);
      expect(
        webhooks.matches(
          hook(["account_attack"]),
          acct({ action: "login:attempt", flags: ["account:site_stuffing"] }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(hook(["account_stepup"]), ev({ action: "x:stepup" })),
      ).toBe(false);
      const sensitive = hook(["account_sensitive"], {
        sensitiveEvents: ["email_change", "mfa_change"],
        sensitiveChallenged: true,
      });
      expect(sensitive.filters).toMatchObject({
        sensitiveEvents: ["email_change", "mfa_change"],
        sensitiveChallenged: true,
      });
      expect(
        webhooks.matches(
          sensitive,
          acct({ action: "email_change:attempt", outcome: "challenge" }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          sensitive,
          acct({ action: "email_change:attempt", outcome: "pass" }),
        ),
      ).toBe(false);
      expect(
        webhooks.matches(
          sensitive,
          acct({ action: "password_change:attempt", outcome: "challenge" }),
        ),
      ).toBe(false);
      expect(
        webhooks.matches(
          hook(["account_sensitive"]),
          acct({ action: "recovery:attempt" }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          hook(["account_sensitive"]),
          acct({ action: "login:attempt", outcome: "challenge" }),
        ),
      ).toBe(false);
      expect(
        webhooks.validateWebhook({
          url: "https://example.com/hook",
          triggers: ["account_sensitive"],
          filters: { sensitiveEvents: ["login"] },
        }).field,
      ).toBe("sensitiveEvents");
      expect(
        hook(["account_failed"], { sensitiveChallenged: true }).filters
          .sensitiveChallenged,
      ).toBeUndefined();
      const fraud = hook(["account_sms_fraud"]);
      expect(
        webhooks.matches(
          fraud,
          acct({
            action: "login:stepup_refused",
            outcome: "block",
            flags: ["account:sms_toll_fraud", "factor:sms"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          fraud,
          acct({
            action: "otp_request:attempt",
            outcome: "challenge",
            flags: ["account:sms_toll_fraud", "method:sms_otp"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(fraud, acct({ action: "login:stepup_refused" })),
      ).toBe(false);
      const held = hook(["account_send_held"]);
      expect(
        webhooks.matches(
          held,
          acct({
            action: "magic_link_request:attempt",
            outcome: "challenge",
            flags: ["account:account_many_sends"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          held,
          acct({
            action: "otp_request:attempt",
            flags: ["account_observe:challenge"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(held, acct({ action: "magic_link_request:attempt" })),
      ).toBe(false);
      expect(
        webhooks.matches(
          held,
          acct({ action: "login:attempt", outcome: "challenge" }),
        ),
      ).toBe(false);
      const proof = hook(["account_proof"], { proofFactors: ["totp"] });
      expect(
        webhooks.matches(
          proof,
          acct({
            action: "login:succeeded",
            flags: ["factor:totp", "account:proof"],
          }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          proof,
          acct({
            action: "login:succeeded",
            flags: ["method:passkey", "factor:passkey", "account:proof"],
          }),
        ),
      ).toBe(false);
      expect(
        webhooks.matches(
          hook(["account_proof"]),
          acct({ action: "login:trusted", flags: ["factor:security_key"] }),
        ),
      ).toBe(true);
      expect(
        webhooks.matches(
          hook(["account_proof"]),
          acct({ action: "login:succeeded", flags: ["factor:totp"] }),
        ),
      ).toBe(false);
      expect(
        webhooks.validateWebhook({
          url: "https://example.com/hook",
          triggers: ["account_proof"],
          filters: { proofFactors: ["recovery_codes"] },
        }).field,
      ).toBe("proofFactors");
    });

    test("SMS fraud and send-held alerts send once per cooldown without raw identifiers", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const received = [];
      const server = Bun.serve({
        port: 0,
        async fetch(req) {
          received.push(await req.json().catch(() => null));
          return new Response("", { status: 200 });
        },
      });
      const made = webhooks.validateWebhook({
        url: `http://127.0.0.1:${server.port}/acct`,
        triggers: ["account_sms_fraud", "account_send_held"],
      });
      expect(made.error).toBeUndefined();
      await webhooks.saveWebhooks(SITE_KEY, [
        { ...made.hook, id: "wh_acct", secret: "whsec_d", enabled: true },
      ]);
      await db.del(
        `webhook:wh_acct:sms_fraud:${SITE_KEY}`,
        `webhook:wh_acct:send_held:${SITE_KEY}`,
      );
      const base = {
        site_key: SITE_KEY,
        type: "account",
        ip: "203.0.113.50",
        country: "PT",
        account: "0123456789abcdef",
        rule: "",
        token_id: "",
      };
      for (let i = 0; i < 3; i++)
        events.recordEvent({
          ...base,
          action: "otp_request:stepup_refused",
          outcome: "block",
          reason: "sms_toll_fraud",
          flags: ["account:sms_toll_fraud", "factor:sms"],
        });
      for (let i = 0; i < 3; i++)
        events.recordEvent({
          ...base,
          action: "magic_link_request:attempt",
          outcome: "challenge",
          reason: "account_many_sends",
          flags: ["account:account_many_sends", "method:magic_link"],
        });
      for (let i = 0; i < 100 && received.length < 2; i++) await Bun.sleep(20);
      await Bun.sleep(200);
      server.stop(true);
      expect(received.map((r) => r.type).sort()).toEqual([
        "cap.account_send_held",
        "cap.account_sms_fraud",
      ]);
      const text = JSON.stringify(received);
      expect(text).not.toContain("+351");
      expect(text).not.toContain("@");
      expect(received[0].event.account).toBe("0123456789abcdef");
      await webhooks.saveWebhooks(SITE_KEY, []);
      await db.del(
        "webhook:wh_acct:log",
        `webhook:wh_acct:sms_fraud:${SITE_KEY}`,
        `webhook:wh_acct:send_held:${SITE_KEY}`,
      );
      await saveServerSettings({ webhookAllowPrivate: false });
    });

    test("services, digests, auto-pause, resend and update notices", async () => {
      await saveServerSettings({ webhookAllowPrivate: true });
      const received = [];
      let status = 200;
      const server = Bun.serve({
        port: 0,
        async fetch(req) {
          received.push({
            path: new URL(req.url).pathname,
            auth: req.headers.get("x-token"),
            body: await req.json().catch(() => null),
          });
          return new Response("", { status });
        },
      });
      const base = `http://127.0.0.1:${server.port}`;
      const mm = webhooks.validateWebhook({
        service: "mattermost",
        config: { url: `${base}/hooks/abc` },
        triggers: ["all"],
      });
      expect(mm.error).toBeUndefined();
      const generic = webhooks.validateWebhook({
        url: `${base}/generic`,
        headers: [{ name: "X-Token", value: "s3cret" }],
        triggers: ["block"],
        digest: 60,
      });
      expect(
        webhooks.validateWebhook({
          url: `${base}/g`,
          headers: [{ name: "Host", value: "x" }],
          triggers: ["all"],
        }).error,
      ).toBe("Cap sets the Host header itself");
      const shown = webhooks.publicWebhook({
        ...generic.hook,
        id: "wh_g",
        secret: "whsec_x",
      });
      expect(shown.headers).toEqual([{ name: "X-Token", value: "" }]);
      const kept = webhooks.validateWebhook(
        { ...generic.hook, headers: shown.headers },
        generic.hook,
      );
      expect(kept.hook.headers[0].value).toBe("s3cret");
      await webhooks.saveWebhooks(SITE_KEY, [
        { ...mm.hook, id: "wh_mm", secret: "whsec_a", enabled: true },
        {
          ...generic.hook,
          id: "wh_gen",
          secret: "whsec_b",
          enabled: true,
          digest: 0,
        },
      ]);
      expect(
        webhooks.validateWebhook({
          service: "gotify",
          config: { server: base, token: "tok" },
          triggers: ["update"],
        }).error,
      ).toBe("Pick at least one trigger");
      const notices = webhooks.validateWebhook(
        {
          service: "gotify",
          config: { server: base, token: "tok" },
          triggers: ["update", "security", "login_failed", "automation"],
          digest: 60,
        },
        null,
        webhooks.INSTANCE,
      );
      expect(notices.hook.digest).toBe(0);
      await webhooks.saveWebhooks(webhooks.INSTANCE, [
        { ...notices.hook, id: "wh_up", secret: "whsec_c", enabled: true },
      ]);
      await fullSolve();
      for (
        let i = 0;
        i < 100 && !received.some((r) => r.path === "/hooks/abc");
        i++
      )
        await Bun.sleep(20);
      const chat = received.find((r) => r.path === "/hooks/abc");
      expect(chat.body.username).toBe("Cap");
      expect(chat.body.text).toContain("####");
      expect(received.some((r) => r.path === "/message")).toBe(false);

      received.length = 0;
      const sent = await webhooks.notifyUpdates({
        current: "4.0.0",
        latest: { version: "4.0.1", url: "https://github.com/x" },
        advisories: [],
      });
      expect(sent).toBe(1);
      const update = () => received.find((r) => r.path === "/message");
      for (let i = 0; i < 100 && !update(); i++) await Bun.sleep(20);
      expect(update().body.title).toBe("capd 4.0.1 is out");

      received.length = 0;
      expect(
        await webhooks.notifyInstance({
          trigger: "keys",
          summary: 'Changed the rules of "Shop"',
          actor: { type: "dashboard", name: "Dashboard" },
        }),
      ).toBe(0);
      expect(
        await webhooks.notifyInstance({
          trigger: "keys",
          summary: 'Changed the rules of "Shop"',
          actor: { type: "mcp", name: "Claude" },
        }),
      ).toBe(1);
      expect(
        await webhooks.notifyInstance({
          trigger: "login_failed",
          summary: "A dashboard sign-in failed",
          ip: "198.51.100.9",
        }),
      ).toBe(1);
      for (let i = 0; i < 100 && received.length < 2; i++) await Bun.sleep(20);
      expect(received.map((r) => r.body.title).sort()).toEqual([
        "A dashboard sign-in failed",
        'Changed the rules of "Shop"',
      ]);
      expect(
        received.find((r) => r.body.title.startsWith("Changed")).body.message,
      ).toContain("By: MCP app Claude");
      await Bun.sleep(200);

      const [eventId] = (await webhooks.deliveryLog("wh_mm"))
        .map((d) => d.event)
        .filter(Boolean);
      await events.flush();
      received.length = 0;
      const hooks = await webhooks.getWebhooks(SITE_KEY);
      const resent = await webhooks.resendEvent(
        SITE_KEY,
        hooks.find((h) => h.id === "wh_mm"),
        eventId,
      );
      expect(resent.ok).toBe(true);
      expect(received.some((r) => r.path === "/hooks/abc")).toBe(true);
      expect(
        await webhooks.resendEvent(
          SITE_KEY,
          hooks.find((h) => h.id === "wh_mm"),
          "missing",
        ),
      ).toBe(null);

      await webhooks.saveWebhooks(SITE_KEY, [
        {
          ...generic.hook,
          id: "wh_gen",
          secret: "whsec_b",
          enabled: true,
          digest: 1,
        },
      ]);
      received.length = 0;
      for (let i = 0; i < 3; i++)
        events.recordEvent({
          site_key: SITE_KEY,
          type: "redeem",
          outcome: "block",
          reason: "rule:x",
        });
      await events.flush();
      await Bun.sleep(1_300);
      expect(received).toHaveLength(1);
      expect(received[0].auth).toBe("s3cret");
      expect(received[0].body.type).toBe("cap.digest");
      expect(received[0].body.count).toBe(3);

      status = 400;
      await webhooks.saveWebhooks(SITE_KEY, [
        { ...mm.hook, id: "wh_mm", secret: "whsec_a", enabled: true },
      ]);
      for (let i = 0; i < 20; i++)
        events.recordEvent({
          site_key: SITE_KEY,
          type: "siteverify",
          outcome: "fail",
          reason: "x",
        });
      await events.flush();
      let paused = null;
      for (let i = 0; i < 100 && !paused; i++) {
        await Bun.sleep(30);
        paused = (await webhooks.getWebhooks(SITE_KEY))[0]?.paused;
      }
      expect(paused.fails).toBe(20);
      expect((await webhooks.getWebhooks(SITE_KEY))[0].enabled).toBe(false);

      const atRest = await db.get(`webhooks:${SITE_KEY}`);
      expect(atRest).not.toContain("whsec_a");
      expect(atRest).not.toContain("s3cret");
      expect(JSON.parse(atRest)[0].sealed).toStartWith("v1:");
      expect((await webhooks.getWebhooks(SITE_KEY))[0].secret).toBe("whsec_a");

      const flaky = { ...mm.hook, id: "wh_mm", secret: "whsec_a" };
      await webhooks.saveWebhooks(SITE_KEY, [{ ...flaky, enabled: true }]);
      const event = {
        type: "cap.event",
        site_key: SITE_KEY,
        event: { id: "e1", ts: Date.now(), type: "redeem", outcome: "block" },
      };
      for (let i = 0; i < 40; i++)
        await webhooks.settle(flaky, event, false, 429);
      for (let i = 0; i < 40; i++)
        await webhooks.settle(flaky, event, false, 503);
      expect((await webhooks.getWebhooks(SITE_KEY))[0].enabled).toBe(true);
      await db.set("webhook:wh_mm:failing", String(Date.now() - 11 * 60_000));
      await webhooks.settle(flaky, event, false, 0);
      expect((await webhooks.getWebhooks(SITE_KEY))[0].enabled).toBe(false);

      status = 200;
      const slow = { ...flaky, id: "wh_full", enabled: true };
      await webhooks.saveWebhooks(SITE_KEY, [slow]);
      for (let i = 0; i < 1300; i++) webhooks.enqueue(slow, event);
      webhooks.enqueue(slow, {
        type: "cap.entity",
        site_key: SITE_KEY,
        trigger: "entity_blocked",
        entities: [{ kind: "user", value: "kept" }],
      });
      let skipped = null;
      for (let i = 0; i < 80 && !skipped; i++) {
        await Bun.sleep(100);
        skipped = (await webhooks.deliveryLog("wh_full")).find(
          (d) => d.dropped,
        );
      }
      expect(skipped.dropped).toBeGreaterThan(200);
      expect(skipped.dropped).toBeLessThanOrEqual(300);
      expect(skipped.error).toContain("because the queue was full");

      server.stop(true);
      await webhooks.saveWebhooks(SITE_KEY, []);
      for (const id of ["wh_mm", "wh_gen", "wh_up"])
        await db.del(`webhook:${id}:log`);
      await saveServerSettings({ webhookAllowPrivate: false });
    });
  });

  describe("review fixes", () => {
    const context = () => import("../src/events/context.js");

    test("client IPs are validated and unmapped", async () => {
      const { getClientIp } = await context();
      const req = (xff) =>
        new Request("http://localhost/", {
          headers: xff ? { "x-forwarded-for": xff } : {},
        });
      const srv = { requestIP: () => ({ address: "::ffff:192.0.2.1" }) };
      expect(getClientIp(req("::ffff:203.0.113.9"), srv)).toBe("203.0.113.9");
      expect(getClientIp(req("not-an-ip"), srv)).toBe("192.0.2.1");
      expect(getClientIp(req("1.2.3.4, <script>"), srv)).toBe("192.0.2.1");
      expect(getClientIp(req(), srv)).toBe("192.0.2.1");
      expect(getClientIp(req("2001:db8::1"), srv)).toBe("2001:db8::1");
    });

    test("a mapped IPv4 matches IPv4 rules", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "net",
          name: "net",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [{ field: "ip", op: "in", value: ["203.0.113.0/24"] }],
        },
      ]);
      const res = await call(`${SITE_KEY}/challenge`, {
        ip: "::ffff:203.0.113.9",
      });
      expect(res.status).toBe(403);
      await saveRules(SITE_KEY, []);
    });

    test("truncated IPs drop host bits", async () => {
      const { maskIp } = await context();
      expect(maskIp("2001:db8::dead:beef", "truncate")).toBe("2001:db8:0::");
      expect(maskIp("2001:db8:1:2:3:4:5:6", "truncate")).toBe("2001:db8:1::");
      expect(maskIp("::ffff:203.0.113.9", "truncate")).toBe("203.0.113.0");
      expect(maskIp("::ffff:cb00:7109", "truncate")).toBe("203.0.113.0");
      expect(maskIp("203.0.113.9", "truncate")).toBe("203.0.113.0");
      expect(maskIp("garbage", "truncate")).toBe("");
    });

    test("ASN headers outside the 32 bit range become 0", async () => {
      const { requestContext } = await context();
      setHeaders({
        ipHeader: "X-Forwarded-For",
        countryHeader: "",
        asnHeader: "x-asn",
      });
      const asn = async (value) =>
        (
          await requestContext(
            new Request("http://localhost/", {
              headers: { "x-forwarded-for": "10.0.0.1", "x-asn": value },
            }),
          )
        ).asn;
      try {
        expect(await asn("AS13335")).toBe(13335);
        expect(await asn("4294967295")).toBe(4294967295);
        expect(await asn("1e20")).toBe(0);
        expect(await asn("4294967296")).toBe(0);
        expect(await asn("-5")).toBe(0);
        expect(await asn("Infinity")).toBe(0);
      } finally {
        setHeaders({
          ipHeader: "X-Forwarded-For",
          countryHeader: "",
          asnHeader: "",
        });
      }
    });

    test("velocity reaches rules that also check redeem results", async () => {
      await saveRules(SITE_KEY, [
        {
          id: "burst-redeem",
          name: "burst redeem",
          enabled: true,
          match: "all",
          action: "block",
          conditions: [
            { field: "ip_velocity", op: "gt", value: 2 },
            { field: "flag", op: "not_has", value: "never-set" },
          ],
        },
      ]);
      const ip = `198.18.1.${Math.floor(Math.random() * 200) + 1}`;
      const results = [];
      for (let i = 0; i < 3; i++) results.push(await fullSolve({ ip }));
      expect(results.slice(0, 2).map((r) => r.status)).toEqual([200, 200]);
      expect(results[2].stage).toBe("redeem");
      expect(results[2].status).toBe(403);
      await saveRules(SITE_KEY, []);
    });

    test("a row the store keeps rejecting is dropped, not retried forever", async () => {
      await events.flush();
      const store = events.getStore();
      const insert = store.insert;
      store.insert = async (rows) => {
        if (rows.some((r) => r.reason === "poison")) throw new Error("bad row");
        return insert.call(store, rows);
      };
      const before = (await events.storageStatus()).dropped;
      const warn = console.warn;
      const warnings = [];
      console.warn = (...args) => warnings.push(args.join(" "));
      try {
        const good = [1, 2, 3].map(() =>
          events.recordEvent({
            site_key: SITE_KEY,
            type: "siteverify",
            outcome: "pass",
            reason: "ok",
          }),
        );
        events.recordEvent({
          site_key: SITE_KEY,
          type: "siteverify",
          outcome: "fail",
          reason: "poison",
        });
        for (let i = 0; i < 6 && (await events.storageStatus()).buffered; i++)
          await events.flush();
        const status = await events.storageStatus();
        expect(status.buffered).toBe(0);
        expect(status.dropped).toBe(before + 1);
        expect(
          warnings.filter((w) => w.includes("Dropped event")),
        ).toHaveLength(1);
        for (const e of good)
          expect(await events.getQueries().get(SITE_KEY, e.id)).not.toBe(null);
      } finally {
        store.insert = insert;
        console.warn = warn;
      }
    });

    test("a store that answers but refuses writes isn't hammered", async () => {
      await events.flush();
      const store = events.getStore();
      const insert = store.insert;
      let calls = 0;
      store.insert = async () => {
        calls++;
        throw new Error("throttled");
      };
      const before = (await events.storageStatus()).dropped;
      const warn = console.warn;
      console.warn = () => {};
      try {
        for (let i = 0; i < 400; i++)
          events.recordEvent({
            site_key: SITE_KEY,
            type: "siteverify",
            outcome: "pass",
            reason: "ok",
          });
        for (let i = 0; i < 10; i++) await events.flush();
        const status = await events.storageStatus();
        expect(calls).toBe(6);
        expect(status.buffered).toBe(400);
        expect(status.dropped).toBe(before);
      } finally {
        store.insert = insert;
        console.warn = warn;
      }
      await Bun.sleep(1_100);
      await events.flush();
      expect((await events.storageStatus()).buffered).toBe(0);
    });

    test("salvage stops after a bounded number of writes", async () => {
      await events.flush();
      const store = events.getStore();
      const insert = store.insert;
      let calls = 0;
      store.insert = async (rows) => {
        calls++;
        if (rows.some((r) => r.reason === "poison")) throw new Error("bad row");
        return insert.call(store, rows);
      };
      const before = (await events.storageStatus()).dropped;
      const warn = console.warn;
      console.warn = () => {};
      try {
        events.recordEvent({
          site_key: SITE_KEY,
          type: "siteverify",
          outcome: "pass",
          reason: "ok",
        });
        for (let i = 0; i < 300; i++)
          events.recordEvent({
            site_key: SITE_KEY,
            type: "siteverify",
            outcome: "fail",
            reason: "poison",
          });
        for (let i = 0; i < 3; i++) await events.flush();
        expect(calls).toBeLessThan(60);
        const status = await events.storageStatus();
        expect(status.buffered).toBeGreaterThan(200);
        expect(status.dropped).toBeGreaterThan(before);
      } finally {
        store.insert = insert;
        console.warn = warn;
      }
      await events.flush();
      expect((await events.storageStatus()).buffered).toBe(0);
    });

    test("erasing an account or a key also drops buffered events", async () => {
      const key = "erasebuffered";
      const account = "a1b2c3d4e5f60718";
      const record = () =>
        events.recordEvent({
          site_key: key,
          type: "account",
          outcome: "pass",
          account,
        });
      const store = events.getStore();
      const { insert, ping } = store;
      const down = async () => {
        throw new Error("down");
      };
      const left = async () => {
        store.insert = insert;
        store.ping = ping;
        await events.flush();
        const [{ n }] = await store.query(
          `SELECT count(*) AS n FROM events WHERE site_key = '${key}'`,
        );
        return n;
      };
      for (const erase of [
        () => store.deleteAccount(key, account),
        () => store.deleteAccounts(key),
        () => store.deleteSite(key),
      ]) {
        record();
        store.insert = down;
        store.ping = down;
        const flushing = events.flush();
        record();
        await erase();
        await flushing;
        expect(await left()).toBe(0);
      }
    });

    test("old full IPs are still shortened when new ones aren't kept", async () => {
      const { ipMode } = events.getPublicSettings();
      const event = events.recordEvent({
        site_key: SITE_KEY,
        type: "redeem",
        outcome: "pass",
        ip: "198.51.100.77",
        ts: Date.now() - 90 * 86_400_000,
      });
      await events.flush();
      await db.del("analytics:anonymized");
      try {
        await events.updateSettings({ ipMode: "none" });
        await events.pruneEvents();
        const { ip } = await events.getQueries().get(SITE_KEY, event.id);
        expect(ip).toBe("198.51.100.0");
      } finally {
        await events.updateSettings({ ipMode });
      }
    });

    test("an unreachable store keeps the buffer", async () => {
      await events.flush();
      const store = events.getStore();
      const { insert, ping } = store;
      store.insert = async () => {
        throw new Error("down");
      };
      store.ping = async () => {
        throw new Error("down");
      };
      const before = (await events.storageStatus()).dropped;
      try {
        events.recordEvent({
          site_key: SITE_KEY,
          type: "siteverify",
          outcome: "pass",
          reason: "ok",
        });
        for (let i = 0; i < 5; i++) await events.flush();
        const status = await events.storageStatus();
        expect(status.buffered).toBe(1);
        expect(status.dropped).toBe(before);
      } finally {
        store.insert = insert;
        store.ping = ping;
      }
      await events.flush();
      expect((await events.storageStatus()).buffered).toBe(0);
    });

    test("legacy counters import in batches, skip bad rows and resume", async () => {
      const a = `l${Math.random().toString(16).slice(2, 11)}`;
      const b = `l${Math.random().toString(16).slice(2, 11)}`;
      const start = 400_000;
      const hours = Array.from({ length: 5000 }, (_, i) => String(start + i));
      await db.send("HSET", [
        `metrics:verified:${a}`,
        ...hours.flatMap((h) => [h, "2"]),
        "nope",
        "1",
      ]);
      await db.send("HSET", [
        `metrics:failed:${a}`,
        String(start),
        "1",
        String(start + 1),
        "x",
      ]);
      await db.send("HSET", [`metrics:verified:${b}`, String(start), "7"]);
      await db.sadd("keys", a);
      await db.sadd("keys", b);
      const kind = `fake${Math.random().toString(16).slice(2, 8)}`;
      const inserted = [];
      const seen = [];
      let crashes = 1;
      const target = {
        kind,
        async insertRollups(rows) {
          const mine = rows.filter((r) => [a, b].includes(r.site_key));
          if (!mine.length) return;
          if (!seen.includes(mine[0].site_key)) seen.push(mine[0].site_key);
          if (seen.length === 2 && crashes) {
            crashes--;
            throw new Error("crash");
          }
          inserted.push(...mine);
        },
      };
      try {
        await expect(events.importLegacyCounters(target)).rejects.toThrow(
          "crash",
        );
        expect(await db.get(`analytics:legacy:${kind}`)).toBe(null);
        const [first, second] = seen;
        expect(new Set(inserted.map((r) => r.site_key))).toEqual(
          new Set([first]),
        );
        inserted.length = 0;
        await events.importLegacyCounters(target);
        expect(new Set(inserted.map((r) => r.site_key))).toEqual(
          new Set([second]),
        );
        expect(await db.get(`analytics:legacy:${kind}`)).not.toBe(null);
        expect(await db.exists(`analytics:legacy:${kind}:done`)).toBe(false);
        inserted.length = 0;
        await events.importLegacyCounters(target);
        expect(inserted).toEqual([]);

        const fromA = [];
        await events.importLegacyCounters({
          kind: `${kind}a`,
          async insertRollups(rows) {
            fromA.push(...rows.filter((r) => r.site_key === a));
          },
        });
        await db.del(`analytics:legacy:${kind}a`);
        expect(fromA).toHaveLength(4999);
        expect(fromA.every((r) => Number.isFinite(r.hour))).toBe(true);
        expect(fromA.some((r) => r.hour === (start + 1) * 1000)).toBe(false);

        const store = events.getStore();
        const t0 = performance.now();
        await store.insertRollups(
          hours.map((h) => ({
            site_key: a,
            hour: Number(h) * 1000,
            verified: 2,
            failed: 0,
            ratelimited: 0,
          })),
        );
        expect(performance.now() - t0).toBeLessThan(2000);
        const rolled = await events
          .getQueries()
          .rollups(a, 0, Number.MAX_SAFE_INTEGER);
        expect(rolled).toHaveLength(5000);
      } finally {
        await db.send("DEL", [
          `metrics:verified:${a}`,
          `metrics:failed:${a}`,
          `metrics:verified:${b}`,
          `analytics:legacy:${kind}`,
          `analytics:legacy:${kind}:done`,
        ]);
        await db.srem("keys", a);
        await db.srem("keys", b);
        await events.getStore().deleteSite(a);
      }
    });

    test("ipinfo failures are cached and eviction drops the oldest entry", async () => {
      const ipdb = await import("../src/ipdb.js");
      const saved = await db.get("settings:ipdb");
      const realFetch = globalThis.fetch;
      const calls = [];
      globalThis.fetch = async (url) => {
        calls.push(String(url));
        return new Response("nope", { status: 503 });
      };
      try {
        await db.set(
          "settings:ipdb",
          JSON.stringify({ mode: "ipinfo", ipinfoToken: "test" }),
        );
        await ipdb.loadIPDB();
        const ip = "198.51.100.200";
        await ipdb.lookup(ip);
        await ipdb.lookup(ip);
        expect(calls.filter((u) => u.includes(ip))).toHaveLength(1);
        for (let i = 0; i < 10_000; i++)
          await ipdb.lookup(`2001:db8:ffff:${i.toString(16)}::1`);
        calls.length = 0;
        await ipdb.lookup(ip);
        await ipdb.lookup("2001:db8:ffff:270f::1");
        await ipdb.lookup("2001:db8:ffff:270f::2");
        await ipdb.lookup("2001:db8:ffff:270f:1:2:3:4");
        expect(calls.filter((u) => u.includes(ip))).toHaveLength(1);
        expect(calls.filter((u) => u.includes("270f"))).toHaveLength(0);
      } finally {
        globalThis.fetch = realFetch;
        if (saved) await db.set("settings:ipdb", saved);
        else await db.del("settings:ipdb");
        await ipdb.loadIPDB();
      }
    });
  });
}
