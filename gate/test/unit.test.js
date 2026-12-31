import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileCel, goRegex } from "../src/cel.js";
import { parseDuration } from "../src/duration.js";
import { defaultPolicy, expandPolicy } from "../src/expand.js";
import { createFeed } from "../src/feed.js";
import { loadPolicy } from "../src/load-policy.js";
import { pickLang, renderPage } from "../src/page.js";
import {
  buildPolicy,
  describeRequest,
  ipInRanges,
  ipKey,
  parseCidr,
  remember,
} from "../src/policy.js";
import { createSigner } from "../src/token.js";

const r = (ua, path = "/", ip = "203.0.113.9", headers = {}) =>
  describeRequest({
    url: `https://example.com${path}`,
    method: "GET",
    headers: new Headers({ "user-agent": ua, ...headers }),
    ip,
  });

describe("durations", () => {
  test("parses Go durations", () => {
    expect(parseDuration("168h")).toBe(168 * 36e5);
    expect(parseDuration("1h30m")).toBe(90 * 6e4);
    expect(parseDuration("500ms")).toBe(500);
    expect(parseDuration("60")).toBe(60_000);
    expect(parseDuration("", 5)).toBe(5);
    expect(() => parseDuration("soon")).toThrow();
  });
});

describe("pass tokens", () => {
  test("round trip, user agent binding and expiry", async () => {
    const s = await createSigner("k");
    const t = await s.issue({ ttlMs: 1000, userAgent: "ua", now: 0 });
    expect(await s.check(t, { userAgent: "ua", now: 500 })).toBe(true);
    expect(await s.check(t, { userAgent: "other", now: 500 })).toBe(false);
    expect(await s.check(t, { userAgent: "ua", now: 2000 })).toBe(false);
    expect(await s.check("x.y", { userAgent: "ua" })).toBe(false);
    expect(await s.check(null, { userAgent: "ua" })).toBe(false);
    expect(await s.check("a".repeat(600), { userAgent: "ua" })).toBe(false);
  });
});

describe("CIDR", () => {
  test("v4, v6 and mapped addresses", () => {
    const ranges = ["10.0.0.0/8", "2001:4860:4801:10::/64", "192.0.2.1"].map(
      parseCidr,
    );
    expect(ipInRanges("10.20.30.40", ranges)).toBe(true);
    expect(ipInRanges("11.0.0.1", ranges)).toBe(false);
    expect(ipInRanges("2001:4860:4801:10::1", ranges)).toBe(true);
    expect(ipInRanges("2001:4860:4801:11::1", ranges)).toBe(false);
    expect(ipInRanges("::ffff:10.1.1.1", ranges)).toBe(true);
    expect(ipInRanges("192.0.2.1", ranges)).toBe(true);
    expect(ipInRanges("garbage", ranges)).toBe(false);
    expect(() => parseCidr("10.0.0.0/33")).toThrow();
  });
});

test("decoded path expressions use the configured functions and count the request once", async () => {
  const policy = buildPolicy(
    {
      bots: [
        {
          name: "protected",
          action: "DENY",
          expression: 'path == "/group/item" && verifyFCrDNS(remoteAddress)',
        },
        {
          name: "public",
          action: "ALLOW",
          path_regex: "^/public",
          rate_limit: { requests: 2, per: "1m" },
        },
        { name: "rest", action: "CHALLENGE", path_regex: ".*" },
      ],
    },
    { functions: { verifyFCrDNS: async () => true } },
  );
  expect((await policy.evaluate(r("browser", "/group%2F%69tem"))).action).toBe(
    "DENY",
  );
  for (const action of ["ALLOW", "ALLOW", "CHALLENGE"])
    expect(
      (await policy.evaluate(r("browser", "/public%2F%69tem"))).action,
    ).toBe(action);
});

describe("CEL subset", () => {
  const headers = {
    has: (k) => k.toLowerCase() === "x-a",
    get: (k) => (k.toLowerCase() === "x-a" ? "Value" : ""),
  };
  const env = {
    userAgent: "",
    path: "/v2/x",
    headers,
    weight: 15,
    remoteAddress: "1.2.3.4",
    functions: { verifyFCrDNS: async (ip) => ip === "1.2.3.4" },
  };
  for (const [expr, want] of [
    ['userAgent == ""', true],
    ['"X-A" in headers', true],
    ['!("Accept" in headers)', true],
    ["weight >= 10 && weight < 20", true],
    ["weight > 20 || weight == 15", true],
    ['path.startsWith("/v2/") && path.endsWith("x")', true],
    ['headers["X-A"].matches("(?i:value)")', true],
    ['headers["X-A"].contains("nope")', false],
    ["verifyFCrDNS(remoteAddress)", true],
  ])
    test(expr, async () => expect(await compileCel(expr)(env)).toBe(want));

  test("rejects unknown syntax", () => {
    expect(() => compileCel("weight >")).toThrow();
    expect(() => compileCel("a ? b : c")).toThrow();
  });

  test("Go inline flags", () => {
    expect(goRegex("(?i)bot").test("BOT")).toBe(true);
    expect(goRegex("(?i:lightpanda)").test("LightPanda")).toBe(true);
  });
});

describe("default policy", async () => {
  const policy = await loadPolicy();
  const cases = [
    [
      "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36",
      "/",
      "CHALLENGE",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
      "/",
      "CHALLENGE",
    ],
    ["curl/8.7.1", "/", "CHALLENGE"],
    [
      "Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "/",
      "CHALLENGE",
    ],
    ["Mozilla/5.0 (compatible; ClaudeBot/1.0)", "/", "CHALLENGE"],
    ["Mozilla/5.0 HeadlessChrome/131.0", "/", "CHALLENGE"],
    ["Mozilla/5.0 Chrome/131", "/favicon.ico", "ALLOW"],
    ["Mozilla/5.0 Chrome/131", "/.well-known/acme-challenge/x", "ALLOW"],
  ];
  for (const [ua, path, want] of cases)
    test(`${ua.slice(0, 50)} ${path} is ${want}`, async () =>
      expect((await policy.evaluate(r(ua, path))).action).toBe(want));

  test("Googlebot needs an address from Google's published ranges", async () => {
    const verified = await loadPolicy(undefined, {
      fetch: async () =>
        Response.json({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }] }),
    });
    const ua =
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    expect((await verified.evaluate(r(ua, "/", "66.249.66.1"))).action).toBe(
      "ALLOW",
    );
    expect((await verified.evaluate(r(ua, "/", "203.0.113.1"))).action).toBe(
      "CHALLENGE",
    );
  });
});

describe("weights and thresholds", async () => {
  const policy = buildPolicy({
    bots: [
      {
        name: "browser",
        user_agent_regex: "Mozilla",
        action: "WEIGH",
        weight: { adjust: 10 },
      },
      {
        name: "no-lang",
        expression: '!("Accept-Language" in headers)',
        action: "WEIGH",
        weight: { adjust: 20 },
      },
    ],
    thresholds: [
      { name: "low", expression: "weight <= 0", action: "ALLOW" },
      {
        name: "mid",
        expression: { all: ["weight > 0", "weight < 20"] },
        action: "CHALLENGE",
        challenge: { difficulty: 2 },
      },
      {
        name: "high",
        expression: "weight >= 20",
        action: "CHALLENGE",
        challenge: { difficulty: 5 },
      },
    ],
  });

  test("weights add up and pick a threshold", async () => {
    expect(
      await policy.evaluate(
        r("Mozilla/5.0", "/", "1.2.3.4", { "accept-language": "en" }),
      ),
    ).toMatchObject({
      action: "CHALLENGE",
      rule: "mid",
      weight: 10,
      difficulty: 2,
    });
    expect(await policy.evaluate(r("Mozilla/5.0"))).toMatchObject({
      rule: "high",
      weight: 30,
      difficulty: 5,
    });
    expect(
      (
        await policy.evaluate(
          r("curl/8", "/", "1.2.3.4", { "accept-language": "en" }),
        )
      ).action,
    ).toBe("ALLOW");
  });
});

describe("remote address lists", () => {
  test("plain text lists work and a failed download matches nothing", async () => {
    const warnings = [];
    const policy = buildPolicy(
      {
        bots: [
          {
            name: "text",
            user_agent_regex: "a",
            remote_addresses_url: "https://list.test/a.txt",
            action: "ALLOW",
          },
          {
            name: "broken",
            user_agent_regex: "b",
            remote_addresses_url: "https://list.test/missing",
            action: "ALLOW",
          },
          { name: "rest", path_regex: ".*", action: "DENY" },
        ],
      },
      {
        warn: (m) => warnings.push(m),
        fetch: async (url) =>
          url.endsWith("a.txt")
            ? new Response("# list\n192.0.2.0/24\n2001:db8::/32\n")
            : new Response("", { status: 404 }),
      },
    );
    expect((await policy.evaluate(r("a", "/", "192.0.2.7"))).action).toBe(
      "ALLOW",
    );
    expect((await policy.evaluate(r("a", "/", "2001:db8::1"))).action).toBe(
      "ALLOW",
    );
    expect((await policy.evaluate(r("a", "/", "198.51.100.1"))).action).toBe(
      "DENY",
    );
    expect((await policy.evaluate(r("b", "/", "192.0.2.7"))).action).toBe(
      "DENY",
    );
    expect(warnings.some((w) => w.includes("missing"))).toBe(true);
  });
});

describe("geofeed lists", () => {
  test("take the first column of each CSV row", async () => {
    const policy = buildPolicy(
      {
        bots: [
          {
            name: "feed",
            user_agent_regex: "a",
            remote_addresses_url: "https://list.test/geofeed",
            action: "ALLOW",
          },
        ],
      },
      {
        fetch: async () =>
          new Response("# feed\n192.0.2.0/24,US,US-CA,Menlo Park,\n"),
      },
    );
    expect((await policy.evaluate(r("a", "/", "192.0.2.7"))).action).toBe(
      "ALLOW",
    );
  });
});

describe("web bot auth rules", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  const signed = (agent, host = "site.test", key = privateKey) => {
    const now = Math.floor(Date.now() / 1000);
    const params = `("@authority" "signature-agent");created=${now};expires=${now + 60};keyid="k1";alg="ed25519";tag="web-bot-auth"`;
    const base = `"@authority": ${host}\n"signature-agent": "${agent}"\n"@signature-params": ${params}`;
    const sig = sign(null, Buffer.from(base), key).toString("base64");
    return describeRequest({
      url: `https://${host}/page`,
      method: "GET",
      headers: new Headers({
        "user-agent": "SomeBot/1.0",
        "signature-agent": `"${agent}"`,
        "signature-input": `sig1=${params}`,
        signature: `sig1=:${sig}:`,
      }),
      ip: "203.0.113.9",
      host,
    });
  };
  const policy = buildPolicy(
    {
      bots: [
        {
          name: "signed",
          web_bot_auth: ["https://bot.test"],
          action: "ALLOW",
        },
        { name: "rest", path_regex: ".*", action: "CHALLENGE" },
      ],
    },
    {
      fetch: async () => Response.json({ keys: [{ ...jwk, kid: "k1" }] }),
    },
  );

  test("allow a valid signature from a listed origin", async () => {
    expect((await policy.evaluate(signed("https://bot.test"))).rule).toBe(
      "signed",
    );
  });

  test("challenge unlisted origins, forged signatures and unsigned requests", async () => {
    const other = generateKeyPairSync("ed25519").privateKey;
    expect((await policy.evaluate(signed("https://evil.test"))).rule).toBe(
      "rest",
    );
    expect(
      (await policy.evaluate(signed("https://bot.test", "site.test", other)))
        .rule,
    ).toBe("rest");
    expect((await policy.evaluate(r("SomeBot/1.0"))).rule).toBe("rest");
  });
});

describe("bot feed", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  const signedBy = (agent) => {
    const now = Math.floor(Date.now() / 1000);
    const params = `("@authority" "signature-agent");created=${now};expires=${now + 60};keyid="k1";alg="ed25519";tag="web-bot-auth"`;
    const base = `"@authority": site.test\n"signature-agent": "${agent}"\n"@signature-params": ${params}`;
    const sig = sign(null, Buffer.from(base), privateKey).toString("base64");
    return describeRequest({
      url: "https://site.test/page",
      method: "GET",
      headers: new Headers({
        "user-agent": "SomeBot/1.0",
        "signature-agent": `"${agent}"`,
        "signature-input": `sig1=${params}`,
        signature: `sig1=:${sig}:`,
      }),
      ip: "203.0.113.9",
      host: "site.test",
    });
  };
  const calls = [];
  const feed = createFeed({
    url: null,
    fetch: async (u) => {
      calls.push(String(u));
      return Response.json({ keys: [{ ...jwk, kid: "k1" }] });
    },
    initial: {
      version: 1,
      updated: "2026-12-10T00:00:00Z",
      bots: [
        {
          name: "Seeker",
          origin: "https://seek.test",
          category: "search",
          keys: [{ ...jwk, kid: "k1" }],
        },
        {
          name: "Trainer",
          origin: "https://train.test",
          category: "ai-crawlers",
          keys: [{ ...jwk, kid: "k1" }],
        },
      ],
      ranges: { mybot: ["192.0.2.0/24"] },
    },
  });
  const policy = buildPolicy(
    {
      bots: [
        { name: "signed", signed_agents: ["search"], action: "ALLOW" },
        { name: "ranged", remote_addresses_feed: "mybot", action: "ALLOW" },
        { name: "rest", path_regex: ".*", action: "CHALLENGE" },
      ],
    },
    { feed },
  );

  test("signed agents in an allowed category pass with keys from the feed", async () => {
    expect((await policy.evaluate(signedBy("https://seek.test"))).rule).toBe(
      "signed",
    );
  });

  test("other categories and unknown origins are challenged without fetching anything", async () => {
    expect((await policy.evaluate(signedBy("https://train.test"))).rule).toBe(
      "rest",
    );
    expect((await policy.evaluate(signedBy("https://unknown.test"))).rule).toBe(
      "rest",
    );
    expect(calls).toEqual([]);
  });

  test("feed ranges match addresses", async () => {
    expect((await policy.evaluate(r("Bot", "/", "192.0.2.4"))).rule).toBe(
      "ranged",
    );
  });

  test("refreshes without the redirect mode Workers refuse", async () => {
    const seen = [];
    const doc = { version: 1, updated: "2099-01-01", bots: [], ranges: {} };
    const make = (answer) =>
      createFeed({
        url: "https://feed.test/gate.json",
        initial: { version: 1, updated: "2026-01-01", bots: [], ranges: {} },
        fetch: async (_, init) => {
          seen.push(init.redirect);
          return answer();
        },
      });
    const fresh = make(() => Response.json(doc));
    await fresh.refresh();
    expect(fresh.updated).toBe("2099-01-01");
    expect(fresh.refresh()).toBeUndefined();
    const moved = make(() =>
      Response.json(doc, { status: 302, headers: { location: "/x" } }),
    );
    await moved.refresh();
    expect(moved.updated).toBe("2026-01-01");
    const keys = fresh.directoryFetch(new Set(["https://own.test"]));
    await keys("https://own.test/keys");
    expect(seen).toEqual(["manual", "manual", "manual"]);
  });

  test("a refresh the runtime dropped is tried again", () => {
    let calls = 0;
    const stuck = createFeed({
      url: "https://feed.test/gate.json",
      fetch: () => {
        calls++;
        return new Promise(() => {});
      },
    });
    const real = Date.now;
    try {
      stuck.refresh();
      stuck.refresh();
      expect(calls).toBe(1);
      Date.now = () => real() + 301_000;
      stuck.refresh();
      expect(calls).toBe(2);
    } finally {
      Date.now = real;
    }
  });

  test("the default policy leaves out signed AI training crawlers", async () => {
    const doc = await expandPolicy(defaultPolicy);
    const names = doc.bots.map((b) => b.name);
    expect(names).toContain("signed-search");
    for (const left of [
      "signed-ai-crawlers",
      "signed-security",
      "signed-other",
    ])
      expect(names).not.toContain(left);
  });

  test("the bundled snapshot has signed bots and every range list", () => {
    const snap = createFeed({ url: null });
    expect(snap.origins("search").length).toBeGreaterThan(50);
    for (const name of [
      "google",
      "bing",
      "apple",
      "duckduckgo",
      "discord",
      "meta",
      "telegram",
      "iframely",
    ])
      expect(snap.ranges(name, (l) => l).length).toBeGreaterThan(0);
  });
});

describe("imports", () => {
  test("an import's action replaces the action of every rule in it", async () => {
    const policy = buildPolicy(
      await expandPolicy({
        bots: [{ import: "(cap)/ai-crawlers.yaml", action: "DENY" }],
      }),
    );
    expect(
      (await policy.evaluate(r("Mozilla/5.0 (compatible; GPTBot/1.2)"))).action,
    ).toBe("DENY");
  });
});

describe("import rate limits", () => {
  test("an import's rate_limit applies to every rule in it", async () => {
    const policy = buildPolicy(
      await expandPolicy({
        bots: [
          {
            import: "(cap)/well-known.yaml",
            rate_limit: { requests: 2, per: "1m" },
          },
          { name: "rest", path_regex: ".*", action: "CHALLENGE" },
        ],
      }),
    );
    const robots = () => policy.evaluate(r("curl/8", "/robots.txt"));
    expect((await robots()).action).toBe("ALLOW");
    expect((await robots()).action).toBe("ALLOW");
    expect((await robots()).action).toBe("CHALLENGE");
  });
});

describe("custom policy files", () => {
  test("relative imports, JSON and YAML", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-policy-"));
    writeFileSync(
      join(dir, "extra.json"),
      JSON.stringify([{ name: "api", path_regex: "^/api/", action: "ALLOW" }]),
    );
    writeFileSync(
      join(dir, "policy.yaml"),
      "bots:\n  - import: ./extra.json\n  - import: (cap)/well-known.yaml\n  - name: everyone\n    path_regex: .*\n    action: CHALLENGE\n",
    );
    const policy = await loadPolicy(join(dir, "policy.yaml"));
    expect((await policy.evaluate(r("curl/8", "/api/x"))).action).toBe("ALLOW");
    expect((await policy.evaluate(r("curl/8", "/home"))).action).toBe(
      "CHALLENGE",
    );
    expect((await policy.evaluate(r("curl/8", "/robots.txt"))).action).toBe(
      "ALLOW",
    );
  });

  test("headers_regex and remote_addresses", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-policy-"));
    writeFileSync(
      join(dir, "p.yaml"),
      "bots:\n  - name: office\n    remote_addresses: [192.0.2.0/24]\n    action: ALLOW\n  - name: no-lang\n    headers_regex:\n      Accept-Language: ^$\n    action: DENY\n",
    );
    const policy = await loadPolicy(join(dir, "p.yaml"));
    expect((await policy.evaluate(r("x", "/", "192.0.2.4"))).action).toBe(
      "ALLOW",
    );
    expect(
      (
        await policy.evaluate(
          r("x", "/", "198.51.100.1", { "accept-language": "" }),
        )
      ).action,
    ).toBe("DENY");
  });

  test("bad rules are skipped with a warning, not fatal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cap-policy-"));
    writeFileSync(
      join(dir, "p.yaml"),
      "bots:\n  - name: bad\n    action: EXPLODE\n    path_regex: x\n  - name: load\n    expression: load_1m >= 10.0\n    action: DENY\n  - name: ok\n    path_regex: ^/x$\n    action: DENY\n",
    );
    const warnings = [];
    const policy = await loadPolicy(join(dir, "p.yaml"), {
      warn: (m) => warnings.push(m),
    });
    expect((await policy.evaluate(r("x", "/x"))).action).toBe("DENY");
    expect((await policy.evaluate(r("x", "/y"))).action).toBe("ALLOW");
    expect(warnings.some((w) => w.includes("EXPLODE"))).toBe(true);
    expect(warnings.some((w) => w.includes("load_1m"))).toBe(true);
  });
});

describe("page", () => {
  const site = {
    name: "Acme <Corp>",
    domain: "acme.test",
    icon: "https://acme.test/favicon.ico",
  };
  const page = (extra = {}) =>
    renderPage({
      site,
      prefix: "/.cap/",
      api: "/.cap/api/",
      redir: "/x",
      nonce: "n",
      ...extra,
    });

  test("escapes site values", () => {
    const html = page();
    expect(html).toContain("Acme &lt;Corp&gt;");
    expect(html).not.toContain("<Corp>");
  });

  test("escapes the redirect inside the script", () => {
    expect(
      page({ redir: "/</script><script>alert(1)</script>" }),
    ).not.toContain("</script><script>alert(1)");
  });

  test("follows the visitor's theme unless the site asks", () => {
    expect(page()).toContain('"follow":true');
    const html = page({
      site: { ...site, background: "#0b0b0c" },
    });
    expect(html).toContain('"follow":false');
    expect(html).toContain('class="site dark"');
  });

  test("byline can be replaced or removed", () => {
    expect(page({ byline: "Hold on" })).toContain(
      '<p class="byline">Hold on</p>',
    );
    expect(page({ byline: false })).not.toContain("quickly verifying");
  });

  test("shows a deny card with the ray ID", () => {
    const html = page({ denied: true, ray: "0123456789abcdef" });
    expect(html).toContain("Access denied");
    expect(html).toContain("Reference ID <span>0123456789abcdef</span>");
    expect(html).not.toContain("<cap-widget");
    expect(html).not.toContain("cap.min.js");
  });

  test("hides the byline when JavaScript is off, after the main styles", () => {
    const html = page({});
    expect(html.indexOf("<noscript><style")).toBeGreaterThan(
      html.indexOf(".foot{display:grid"),
    );
    expect(page({})).toContain(
      '<noscript><style nonce="n">cap-widget,.notice:not(.nojs),.foot{display:none}</style></noscript>',
    );
  });

  test("links to Cap without robots restrictions", () => {
    const html = page({});
    expect(html).toContain('<a class="credit" href="https://trycap.dev"');
    expect(html).not.toContain("noindex");
  });

  test("minifies the markup", () => {
    expect(page({})).not.toMatch(/>\s+</);
  });

  test("picks a language from Accept-Language", () => {
    expect(pickLang("de-DE,de;q=0.9,en;q=0.8")).toBe("de");
    expect(pickLang("xx,fr;q=0.5")).toBe("fr");
    expect(pickLang("")).toBe("en");
    expect(page({ lang: "ar" })).toContain('dir="rtl"');
  });

  test("letter tile uses the first letter of the name", () => {
    expect(page({ site: { name: "zeta.dev", domain: "zeta.dev" } })).toContain(
      'aria-hidden="true">Z</div>',
    );
  });
});

describe("memory limits", () => {
  test("IPv6 addresses count per /64", () => {
    expect(ipKey("2001:db8:1:2::1")).toBe(ipKey("2001:db8:1:2:ffff::9"));
    expect(ipKey("2001:db8:1:2::1")).not.toBe(ipKey("2001:db8:1:3::1"));
    expect(ipKey("203.0.113.1")).not.toBe(ipKey("203.0.113.2"));
  });

  test("a full map drops its oldest entries instead of everything", () => {
    const map = new Map();
    for (let i = 0; i < 100; i++) remember(map, i, i, 100);
    remember(map, "new", 1, 100);
    expect(map.size).toBe(91);
    expect(map.has(0)).toBe(false);
    expect(map.has(99)).toBe(true);
  });
});
