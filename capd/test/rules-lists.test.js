import { afterAll, describe, expect, test } from "bun:test";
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
  test.skip(`rules and lists skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.REDIS_PREFIX = `rules-lists-test-${process.pid}:`;

  const { db } = await import("../src/db.js");
  const ip = await import("../src/policy/ip.js");
  const lists = await import("../src/policy/lists.js");
  const rules = await import("../src/policy/rules.js");

  afterAll(async () => {
    const keys = await db.send("KEYS", ["*"]);
    if (keys?.length) await db.send("DEL", keys);
  });

  const rule = (conditions, extra = {}) => ({
    id: "r",
    name: "r",
    enabled: true,
    match: "all",
    action: "block",
    conditions,
    ...extra,
  });

  describe("rule order", () => {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const some = (n, make) =>
      Array.from({ length: 1 + Math.floor(Math.random() * n) }, make);
    const requestCondition = () =>
      pick([
        { field: "country", op: "eq", value: pick(["US", "DE"]) },
        { field: "country", op: "neq", value: "US" },
        { field: "ua", op: "contains", value: pick(["curl", "bot"]) },
        { field: "ua", op: "not_contains", value: "bot" },
        { field: "browser", op: "in", value: ["10.0.0.0/8"] },
      ]);
    const resultCondition = () =>
      pick([
        { field: "score", op: "gte", value: 0.5 },
        { field: "flag", op: "has", value: "bh_linear_path" },
        { field: "flag", op: "not_has", value: "bh_linear_path" },
      ]);
    const accountCondition = () =>
      pick([
        { field: "account_new_device", op: "is_true" },
        { field: "account_new_device", op: "is_false" },
        { field: "country", op: "neq", value: "US" },
      ]);
    const draftOf = (kind) =>
      Array.from({ length: 6 }, (_, i) => {
        const account = kind === "account";
        const action = pick(
          account
            ? ["allow", "block", "flag", "challenge"]
            : ["allow", "block", "flag", "harder"],
        );
        const conditions = account
          ? [
              { field: "account_event", op: "eq", value: "login" },
              ...some(2, accountCondition),
            ]
          : some(2, () =>
              action === "harder" || Math.random() < 0.5
                ? requestCondition()
                : resultCondition(),
            );
        return {
          id: `r${i}`,
          name: `r${i}`,
          enabled: Math.random() < 0.85,
          match: account ? "all" : pick(["all", "any"]),
          action,
          conditions,
        };
      });
    const request = () => ({
      country: pick(["US", "DE", null]),
      ua: pick(["curl/8", "goodbot", "Mozilla", null]),
      ip: pick(["10.1.2.3", "9.9.9.9"]),
      score: pick([0.1, 0.9, null]),
      flags: pick([[], ["bh_linear_path"]]),
      account_event: "login",
      account_new_device: pick([true, false, null]),
    });
    const firstMatch = async (draft, ctx, stage) => {
      for (const r of draft) {
        if (!r.enabled || !["allow", "block"].includes(r.action)) continue;
        const [alone] = rules.compileRules([r]);
        if (stage === "challenge" && !alone.requestOnly) continue;
        if (await rules.ruleHits(alone, ctx, stage)) return r.action;
      }
      return null;
    };

    test("lanes let through and block what the old order did", async () => {
      let decided = 0;
      for (const kind of ["request", "account"])
        for (let n = 0; n < 400; n++) {
          const draft = draftOf(kind);
          const { rules: saved, error } = rules.validateRules(draft);
          expect(error).toBeUndefined();
          const again = rules.validateRules(saved).rules;
          expect(again).toEqual(saved);
          const compiled = rules.compileRules(saved);
          for (const stage of kind === "account"
            ? ["account"]
            : ["challenge", "redeem"])
            for (let i = 0; i < 6; i++) {
              const ctx = request();
              const { action } = await rules.evaluateRules(
                compiled,
                ctx,
                stage,
              );
              const before = await firstMatch(draft, ctx, stage);
              if (before) decided++;
              expect({ draft, ctx, stage, action }).toEqual({
                draft,
                ctx,
                stage,
                action: before,
              });
            }
        }
      expect(decided).toBeGreaterThan(1000);
    });

    test("an allow under a block keeps the block as an exception", () => {
      const headless = [{ field: "browser", op: "eq", value: "Headless" }];
      const office = [{ field: "ip", op: "in", value: ["10.0.0.0/8"] }];
      const { rules: saved } = rules.validateRules([
        rule(headless, { id: "headless" }),
        rule(office, { id: "office", action: "allow" }),
      ]);
      expect(saved.map((r) => r.id)).toEqual(["office", "headless"]);
      expect(saved[0].unless).toEqual([{ match: "all", conditions: headless }]);
      expect(saved[1].unless).toBeUndefined();
    });

    test("the block list stays first and learns the allows above it", () => {
      const listed = [{ field: "list", op: "in_list", value: "blk_key" }];
      const office = [{ field: "ip", op: "in", value: ["10.0.0.0/8"] }];
      const { rules: saved } = rules.validateRules([
        rule(office, { id: "office", action: "allow" }),
        rule(listed, { id: "blocklist" }),
      ]);
      expect(saved.map((r) => r.id)).toEqual(["blocklist", "office"]);
      expect(saved[0].unless).toEqual([{ match: "all", conditions: office }]);
    });

    test("exceptions are checked like conditions", () => {
      const country = [{ field: "country", op: "eq", value: "US" }];
      const bad = (unless, extra) =>
        rules.validateRules([rule(country, { unless, ...extra })]).error;
      expect(bad("US")).toContain("must be a list");
      expect(bad([{ conditions: [] }])).toContain("at least one condition");
      expect(
        bad([
          {
            conditions: [{ field: "account_event", op: "eq", value: "login" }],
          },
        ]),
      ).toContain("exceptions can't either");
      expect(
        bad([{ conditions: [{ field: "score", op: "gt", value: 1 }] }], {
          action: "harder",
        }),
      ).toBeUndefined();
      expect(
        rules.validateRules([
          rule([{ field: "account_event", op: "eq", value: "login" }], {
            action: "harder",
          }),
        ]).error,
      ).toContain("can't make the puzzle harder");
    });
  });

  describe("addresses", () => {
    test("malformed IPv6 is refused and never throws", () => {
      for (const bad of [
        "1:2:3:4:5:6:7:8::9/64",
        "1:2:3:4:5:6:7:8:9/64",
        "1::2::3/64",
        ":::/64",
        "12345::/32",
        "g::/16",
        "::/129",
      ])
        expect(ip.parseCidr(bad)).toBeNull();
      expect(ip.ipv6ToBytes("1:2:3:4:5:6:7:8::9")).toBeNull();
      expect(ip.parseCidr("::/0")).toBeTruthy();
      expect(ip.parseCidr("2001:db8::/32")).toBeTruthy();
      expect(ip.ipInCidr("1:2:3:4:5:6:7:8::9", ip.parseCidr("::/0"))).toBe(
        false,
      );
    });

    test("isIp takes real addresses only", () => {
      for (const good of ["1.2.3.4", "::1", "2001:DB8::1", "::ffff:1.2.3.4"])
        expect(ip.isIp(good)).toBe(true);
      for (const bad of ["999.1.1.1", ":::", "1.2.3", "::1%eth0", "", "abc:"])
        expect(ip.isIp(bad)).toBe(false);
    });

    test("every spelling of an IPv6 address has one canonical form", () => {
      for (const spelled of [
        "2001:0db8::0001",
        "2001:DB8:0:0:0:0:0:1",
        "2001:db8::1",
      ])
        expect(ip.canonicalIp(spelled)).toBe("2001:db8::1");
      expect(ip.canonicalIp("0:0:0:0:0:0:0:0")).toBe("::");
      expect(ip.canonicalIp("2001:db8:0:1:0:0:0:1")).toBe("2001:db8:0:1::1");
      expect(ip.canonicalIp("1:0:0:2:0:0:0:3")).toBe("1:0:0:2::3");
      expect(ip.canonicalCidr("2001:0DB8:0000::/032")).toBe("2001:db8::/32");
      expect(ip.canonicalCidr("10.0.0.0/8")).toBe("10.0.0.0/8");
    });

    test("a parsed address matches ranges", () => {
      const ranges = Array.from({ length: 50_000 }, (_, i) =>
        ip.parseCidr(`2001:db8:${(i % 65_535).toString(16)}::/48`),
      );
      const addr = ip.parseIp("2001:db8:ffff::1");
      expect(ranges.some((r) => ip.ipInCidr(addr, r))).toBe(false);
      expect(ip.ipInCidr("10.1.2.3", ip.parseCidr("10.0.0.0/8"))).toBe(true);
      expect(ip.ipInCidr("11.1.2.3", ip.parseCidr("10.0.0.0/8"))).toBe(false);
    });
  });

  describe("lists", () => {
    test("an IPv6 entry matches the visitor however either is spelled", async () => {
      const id = await lists.createList({ name: "v6" });
      const res = await lists.addItems(id, [
        { kind: "ip", value: "2001:0db8::0001" },
        { kind: "cidr", value: "2001:0DB8:00cc::/48" },
        { kind: "ip", value: "999.1.1.1" },
        { kind: "ip", value: ":::" },
        { kind: "cidr", value: "1:2:3:4:5:6:7:8::9/64" },
      ]);
      expect(res.added).toBe(2);
      expect(res.rejected).toEqual([
        "999.1.1.1",
        ":::",
        "1:2:3:4:5:6:7:8::9/64",
      ]);
      expect(await lists.matchList(id, { ip: "2001:db8::1" })).toBe(
        "ip:2001:db8::1",
      );
      expect(await lists.matchList(id, { ip: "2001:DB8:0:0:0:0:0:1" })).toBe(
        "ip:2001:db8::1",
      );
      expect(await lists.matchList(id, { ip: "2001:db8:cc:0:0:0:0:9" })).toBe(
        "cidr:2001:db8:cc::/48",
      );
      expect(await lists.matchList(id, { ip: "2001:db8::2" })).toBeNull();
      expect(
        await lists.matchList(id, { ip: "1:2:3:4:5:6:7:8::9" }),
      ).toBeNull();
    });

    test("entries stored before canonical forms still match and can be removed", async () => {
      const id = await lists.createList({ name: "old v6" });
      await db.send("HSET", [
        `list:${id}:items`,
        "ip:2001:0db8::0005",
        JSON.stringify({ e: 0, a: 1 }),
      ]);
      expect(await lists.matchList(id, { ip: "2001:db8::5" })).toBe(
        "ip:2001:db8::5",
      );
      await lists.removeItems(id, [{ kind: "ip", value: "2001:0db8::0005" }]);
      expect(await db.send("HLEN", [`list:${id}:items`])).toBe(0);
    });

    test("the disposable list refresh swaps entries without RENAME", async () => {
      const items = `list:${lists.DISPOSABLE_LIST_ID}:items`;
      await lists.createList({ id: lists.DISPOSABLE_LIST_ID, name: "d" });
      await db.send("HSET", [items, "email_domain:stale.example", "0"]);
      const domains = Array.from({ length: 1200 }, (_, i) => `d${i}.example`);
      const realFetch = globalThis.fetch;
      const sent = [];
      const realSend = db.send.bind(db);
      db.send = (cmd, args) => {
        sent.push(String(cmd).toUpperCase());
        return realSend(cmd, args);
      };
      globalThis.fetch = async () =>
        new Response(`# list\n${domains.join("\n")}`);
      try {
        const res = await lists.refreshDisposableList();
        expect(res).toMatchObject({ success: true, count: 1200 });
      } finally {
        globalThis.fetch = realFetch;
        db.send = realSend;
      }
      expect(sent).not.toContain("RENAME");
      expect(await db.send("HLEN", [items])).toBe(1200);
      expect(await db.hget(items, "email_domain:stale.example")).toBeNull();
      expect(
        await lists.matchList(lists.DISPOSABLE_LIST_ID, {
          email_domain: "d7.example",
        }),
      ).toBe("email_domain:d7.example");
    });

    test("the disposable list follows the address and switch in settings", async () => {
      const { getServerSettings, saveServerSettings } = await import(
        "../src/server-settings.js"
      );
      const { webhookAllowPrivate, disposableUpdates, disposableUrl } =
        getServerSettings();
      const realFetch = globalThis.fetch;
      const asked = [];
      let answer = () => new Response("own.example\n# note\nsecond.example");
      globalThis.fetch = async (url, init) => {
        asked.push([String(url), init?.headers?.host]);
        return answer();
      };
      const has = (domain) =>
        lists.matchList(lists.DISPOSABLE_LIST_ID, { email_domain: domain });
      try {
        await db.del("lock:disposable_refresh");
        await saveServerSettings({
          webhookAllowPrivate: false,
          disposableUpdates: false,
          disposableUrl: "https://203.0.114.7/list.txt",
        });
        expect(await lists.freshenDisposableList()).toBeNull();
        expect(asked).toEqual([]);

        await saveServerSettings({ disposableUpdates: true });
        expect(await lists.freshenDisposableList()).toMatchObject({
          success: true,
          count: 2,
        });
        expect(asked).toEqual([
          ["https://203.0.114.7/list.txt", "203.0.114.7"],
        ]);
        expect(await has("own.example")).toBe("email_domain:own.example");
        expect(await has("d7.example")).toBeNull();
        await db.del("lock:disposable_refresh");
        expect(await lists.freshenDisposableList()).toBeNull();

        answer = () => new Response("<html>Sign in</html>");
        expect((await lists.refreshDisposableList()).success).toBe(false);
        answer = () =>
          new Response(null, {
            status: 302,
            headers: { location: "http://127.0.0.1/" },
          });
        expect((await lists.refreshDisposableList()).error).toContain(
          "redirected",
        );
        expect(await has("own.example")).toBe("email_domain:own.example");

        const before = asked.length;
        for (const disposableUrl of [
          "https://127.0.0.1/list.txt",
          "http://203.0.114.7/list.txt",
        ]) {
          await saveServerSettings({ disposableUrl });
          await expect(lists.refreshDisposableList()).rejects.toThrow(
            "the address",
          );
        }
        expect(asked.length).toBe(before);
      } finally {
        globalThis.fetch = realFetch;
        await saveServerSettings({
          webhookAllowPrivate,
          disposableUpdates,
          disposableUrl,
        });
      }
    });
  });

  describe("rules", () => {
    test("a stored rule with a bad range compiles and matches the good ones", async () => {
      const compiled = rules.compileRules([
        rule([
          {
            field: "ip",
            op: "in",
            value: ["1:2:3:4:5:6:7:8::9/64", "2001:0db8::0001", "10.0.0.0/8"],
          },
        ]),
        { id: "broken", name: "broken", enabled: true },
        null,
      ]);
      expect(compiled).toHaveLength(1);
      const hit = (addr) => rules.ruleHits(compiled[0], { ip: addr });
      expect(await hit("2001:db8::1")).toBe(true);
      expect(await hit("2001:DB8:0:0:0:0:0:1")).toBe(true);
      expect(await hit("10.9.9.9")).toBe(true);
      expect(await hit("::ffff:10.9.9.9")).toBe(true);
      expect(await hit("11.9.9.9")).toBe(false);
    });

    test("ip eq compares canonical addresses", async () => {
      const [compiled] = rules.compileRules([
        rule([{ field: "ip", op: "eq", value: "2001:0db8::0001" }]),
      ]);
      expect(await rules.ruleHits(compiled, { ip: "2001:db8::1" })).toBe(true);
      expect(await rules.ruleHits(compiled, { ip: "2001:db8::2" })).toBe(false);
    });

    test("saving refuses ip values that aren't addresses or ranges", () => {
      const save = (op, value) =>
        rules.validateRules([rule([{ field: "ip", op, value }])]);
      expect(save("in", ["1:2:3:4:5:6:7:8::9/64"]).error).toContain(
        "isn't an IP address or a range",
      );
      expect(save("in", "1.2.3.4, nope").error).toContain("nope");
      expect(save("eq", "999.1.1.1").error).toContain("isn't an IP address");
      expect(
        save("in", ["2001:0DB8::0001", "10.0.0.0/8"]).rules[0].conditions[0]
          .value,
      ).toEqual(["2001:db8::1", "10.0.0.0/8"]);
      expect(save("eq", "2001:0DB8::0001").rules[0].conditions[0].value).toBe(
        "2001:db8::1",
      );
      expect(save("starts_with", "10.").error).toBeUndefined();
    });

    test("an account rule can't check a field the account stage doesn't have", () => {
      const account = { field: "account_event", op: "eq", value: "login" };
      for (const blind of [
        { field: "origin", op: "neq", value: "example.com" },
        { field: "header", op: "not_exists", header: "x-app" },
        { field: "ip_velocity", op: "gt", value: 5 },
        { field: "agent_verified", op: "is_false" },
        { field: "solve_ms", op: "lt", value: 100 },
      ]) {
        const res = rules.validateRules([rule([account, blind])]);
        expect(res.error).toContain("Move that condition to its own rule");
      }
      expect(
        rules.validateRules([
          rule([account, { field: "country", op: "neq", value: "PT" }]),
        ]).error,
      ).toBeUndefined();
      expect(
        rules.validateRules([
          rule([{ field: "origin", op: "neq", value: "example.com" }]),
        ]).error,
      ).toBeUndefined();
    });

    test("a stored account rule with such a field never matches on it", async () => {
      const compiled = rules.compileRules([
        rule([
          { field: "account_event", op: "eq", value: "login" },
          { field: "origin", op: "neq", value: "example.com" },
        ]),
      ]);
      const out = await rules.evaluateRules(
        compiled,
        { account_event: "login", ip: "192.0.2.1" },
        "account",
      );
      expect(out.action).toBeNull();
    });

    test("an allow rule doesn't pass on a value that is missing", async () => {
      const conditions = [
        { field: "country", op: "neq", value: "RU" },
        { field: "asn_org", op: "not_contains", value: "hosting" },
        { field: "browser", op: "not_in", value: ["curl"] },
        { field: "agent_verified", op: "is_false" },
      ];
      for (const c of conditions) {
        const [allow, block] = rules.compileRules([
          rule([c], { action: "allow" }),
          rule([c]),
        ]);
        expect(await rules.ruleHits(allow, {})).toBe(false);
        expect(await rules.ruleHits(block, {})).toBe(true);
      }
      const [allow] = rules.compileRules([
        rule([conditions[0]], { action: "allow" }),
      ]);
      expect(await rules.ruleHits(allow, { country: "PT" })).toBe(true);
      expect(await rules.ruleHits(allow, { country: "RU" })).toBe(false);
    });

    test("a rule with an expiry stops matching and disappears once it passes", async () => {
      const now = Date.now();
      const country = [{ field: "country", op: "eq", value: "RU" }];
      const kept = rules.validateRules([
        rule(country, { id: "later", expires: now + 60_000 }),
        rule(country, { id: "past", expires: now - 1 }),
        rule(country, { id: "forever" }),
      ]);
      expect(kept.rules.map((r) => [r.id, r.expires])).toEqual([
        ["later", now + 60_000],
        ["forever", undefined],
      ]);
      for (const expires of [-5, "soon", 1.5])
        expect(
          rules.validateRules([rule(country, { expires })]).error,
        ).toContain("expires");

      const hit = async (expires) =>
        (
          await rules.evaluateRules(
            rules.compileRules([rule(country, { expires })]),
            { country: "RU" },
            "redeem",
          )
        ).action;
      expect(await hit(now + 60_000)).toBe("block");
      expect(await hit(now - 1)).toBe(null);

      await db.set(
        "rules:expiring",
        JSON.stringify([
          rule(country, { id: "past", expires: now - 1 }),
          rule(country, { id: "later", expires: now + 60_000 }),
        ]),
      );
      expect((await rules.rawRules("expiring")).map((r) => r.id)).toEqual([
        "later",
      ]);
      await rules.editRules("expiring", (live) => [
        ...live,
        rule(country, { id: "new" }),
      ]);
      expect(
        JSON.parse(await db.get("rules:expiring")).map((r) => r.id),
      ).toEqual(["later", "new"]);
    });

    test("field names from Object.prototype aren't fields", () => {
      for (const name of [
        "constructor",
        "toString",
        "__proto__",
        "hasOwnProperty",
      ])
        expect(rules.fieldSpec(name)).toBeUndefined();
      expect(
        rules.validateRules([
          rule([{ field: "constructor", op: "eq", value: "x" }]),
        ]).error,
      ).toContain("unknown field");
      expect(rules.fieldSpec("ip").label).toBe("IP address");
      expect(rules.fieldSpec("metric:logins").type).toBe("metric");
    });
  });

  describe("website and language entries", () => {
    test("normalizes them", () => {
      const n = lists.normalizeEntry;
      expect(n("origin", "https://Shop.Example.com:8443/login?x=1")).toBe(
        "origin:shop.example.com",
      );
      expect(n("origin", "*.example.com")).toBe("origin:example.com");
      expect(n("origin", "localhost:3000")).toBe("origin:localhost");
      expect(n("origin", "not a host")).toBeNull();
      expect(n("lang", "pt_BR")).toBe("lang:pt-br");
      expect(n("lang", "portuguese!")).toBeNull();
    });

    test("cover subdomains, ports and regions", async () => {
      const id = await lists.createList({ name: "Sites", kind: "origin" });
      await lists.addItems(id, [
        { kind: "origin", value: "example.com" },
        { kind: "lang", value: "pt" },
        { kind: "lang", value: "en-gb" },
      ]);
      const hit = (ctx) => lists.matchList(id, ctx);
      expect(await hit({ origin: "example.com" })).toBe("origin:example.com");
      expect(await hit({ origin: "a.b.example.com:8080" })).toBe(
        "origin:example.com",
      );
      expect(await hit({ origin: "badexample.com" })).toBeNull();
      expect(await hit({ lang: "pt-BR" })).toBe("lang:pt");
      expect(await hit({ lang: "en-GB" })).toBe("lang:en-gb");
      expect(await hit({ lang: "en-US" })).toBeNull();
      expect((await lists.getList(id)).kind).toBe("origin");
    });

    test("stay out of the lists users, devices and IPs are filtered by", async () => {
      const project = "p_kinds";
      const country = await lists.createList({
        name: "Countries",
        kind: "country",
        project,
      });
      const mixed = await lists.createList({
        name: "Mixed",
        kind: "mixed",
        project,
      });
      await lists.addItems(mixed, [{ kind: "ip", value: "203.0.113.7" }]);
      const counted = await lists.entityListCounts(project);
      expect(counted.some((l) => l.id === country)).toBe(false);
      expect(counted.find((l) => l.id === mixed)?.kind).toBe("ip");
    });
  });
}
