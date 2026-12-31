import { describe, expect, test } from "bun:test";
import { loadPolicy } from "../src/load-policy.js";
import {
  BROWSERS_ONLY,
  passCookieFor,
  req,
  solve,
  testGate,
  UA,
} from "./helpers.js";

describe("browsers without a pass", () => {
  test("get the verification page for a navigation", async () => {
    const gate = await testGate();
    const res = await gate.handle(req("/docs?page=2"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("<cap-widget");
    expect(html).toContain('"redir":"/docs?page=2"');
    expect(html).toContain("We’re quickly verifying your browser.");
  });

  test("get a 401 for fetch and XHR requests", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      req("/api/items", {
        headers: { "sec-fetch-dest": "empty", accept: "application/json" },
      }),
    );
    expect(res.status).toBe(401);
  });

  test("get a 401 for POST requests", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      req("/form", { method: "POST", body: "a=1" }),
    );
    expect(res.status).toBe(401);
  });

  test("HEAD returns the page status without a body", async () => {
    const gate = await testGate();
    const res = await gate.handle(req("/", { method: "HEAD" }));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });

  test("the page uses a fresh CSP nonce on each render", async () => {
    const gate = await testGate();
    const a = (await gate.handle(req("/"))).headers.get(
      "content-security-policy",
    );
    const b = (await gate.handle(req("/"))).headers.get(
      "content-security-policy",
    );
    expect(a).toContain("'nonce-");
    expect(a).not.toBe(b);
  });
});

describe("policy outcomes", () => {
  test("non-browser clients are challenged too", async () => {
    const gate = await testGate();
    const res = await gate.handle(req("/", { ua: "curl/8.7.1" }));
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("known AI training crawlers are challenged", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      req("/", {
        ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      }),
    );
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("favicon, robots.txt and well-known paths stay open to browsers", async () => {
    const gate = await testGate();
    for (const path of [
      "/favicon.ico",
      "/robots.txt",
      "/.well-known/security.txt",
      "/sitemap.xml",
    ])
      expect(await gate.handle(req(path))).toBeNull();
  });

  test("a Googlebot user agent from a random address is challenged", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      req("/", {
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        headers: { "x-real-ip": "203.0.113.5" },
      }),
      { ip: "127.0.0.1" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("Googlebot from a published Google range is allowed", async () => {
    const policy = await loadPolicy(undefined, {
      fetch: async () =>
        Response.json({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }] }),
    });
    const gate = await testGate({ policy });
    const res = await gate.handle(
      req("/", {
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        headers: { "x-real-ip": "66.249.66.1" },
      }),
      { ip: "10.0.0.2" },
    );
    expect(res).toBeNull();
  });

  test("X-Real-IP from a public peer is ignored", async () => {
    const policy = await loadPolicy(undefined, {
      fetch: async () =>
        Response.json({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }] }),
    });
    const gate = await testGate({ policy });
    const res = await gate.handle(
      req("/", {
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        headers: { "x-real-ip": "66.249.66.1" },
      }),
      { ip: "198.51.100.7" },
    );
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("X-Real-IP without a socket address is ignored", async () => {
    const policy = await loadPolicy(undefined, {
      fetch: async () =>
        Response.json({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }] }),
    });
    const gate = await testGate({ policy });
    const res = await gate.handle(
      req("/", {
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        headers: {
          "x-real-ip": "66.249.66.1",
          "x-forwarded-for": "66.249.66.1",
        },
      }),
    );
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("a configured real IP header is used without a socket address", async () => {
    const policy = await loadPolicy(undefined, {
      fetch: async () =>
        Response.json({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }] }),
    });
    const gate = await testGate({ policy, realIpHeader: "cf-connecting-ip" });
    const ua =
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    expect(
      await gate.handle(
        req("/", { ua, headers: { "cf-connecting-ip": "66.249.66.1" } }),
      ),
    ).toBeNull();
    const spoofed = await gate.handle(
      req("/", { ua, headers: { "x-real-ip": "66.249.66.1" } }),
    );
    expect(spoofed.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("an inline policy object works", async () => {
    const gate = await testGate({
      policy: {
        bots: [{ name: "all", path_regex: ".*", action: "CHALLENGE" }],
      },
    });
    expect(
      (await gate.handle(req("/", { ua: "curl/8" }))).headers.get(
        "x-cap-gate-action",
      ),
    ).toBe("CHALLENGE");
  });

  test("robots.txt is served when asked", async () => {
    const gate = await testGate({ serveRobotsTxt: true });
    const res = await gate.handle(req("/robots.txt", { ua: "curl/8" }));
    expect(await res.text()).toContain("User-agent: GPTBot");
  });
});

describe("solving", () => {
  test("a solve sets a pass cookie that lets the browser through", async () => {
    const gate = await testGate();
    const { res, cookie } = await passCookieFor(gate);
    expect(res.status).toBe(200);
    const set = res.headers.get("set-cookie");
    expect(set).toContain("HttpOnly");
    expect(set).toContain("Secure");
    expect(set).toContain("SameSite=Lax");
    expect(set).toContain("Path=/");
    expect(
      await gate.handle(req("/private", { headers: { cookie } })),
    ).toBeNull();
  });

  test("http requests get a cookie without Secure", async () => {
    const gate = await testGate();
    const { res } = await passCookieFor(gate, { host: "site.test" });
    expect(res.headers.get("set-cookie")).toContain("Secure");
    const pub = await (
      await gate.handle(
        req("http://plain.test/.cap/api/challenge", { method: "POST" }),
      )
    ).json();
    const r = await gate.handle(
      req("http://plain.test/.cap/api/redeem", {
        method: "POST",
        body: JSON.stringify(await solve(pub)),
      }),
    );
    expect(r.headers.get("set-cookie")).not.toContain("Secure");
  });

  test("the pass is bound to the user agent", async () => {
    const gate = await testGate();
    const { cookie } = await passCookieFor(gate);
    const res = await gate.handle(
      req("/", { ua: `${UA} Other`, headers: { cookie } }),
    );
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("a tampered pass is rejected", async () => {
    const gate = await testGate();
    const { cookie } = await passCookieFor(gate);
    const [name, value] = cookie.split("=");
    const [body, sig] = value.split(".");
    const forged = `${name}=${btoa(JSON.stringify({ e: 9999999999, u: "x" })).replace(/=+$/, "")}.${sig}`;
    expect(
      (
        await gate.handle(req("/", { headers: { cookie: forged } }))
      ).headers.get("x-cap-gate-action"),
    ).toBe("CHALLENGE");
    expect(
      (
        await gate.handle(
          req("/", { headers: { cookie: `${name}=${body}.AAAA` } }),
        )
      ).headers.get("x-cap-gate-action"),
    ).toBe("CHALLENGE");
  });

  test("a pass from another secret is rejected", async () => {
    const a = await testGate();
    const b = await testGate({ secret: "another-secret-0123456789abcdef-01" });
    const { cookie } = await passCookieFor(a);
    expect(
      (await b.handle(req("/", { headers: { cookie } }))).headers.get(
        "x-cap-gate-action",
      ),
    ).toBe("CHALLENGE");
  });

  test("an expired pass is rejected", async () => {
    const gate = await testGate({ cookie: { ttl: 1000 } });
    const { cookie } = await passCookieFor(gate);
    expect(await gate.handle(req("/", { headers: { cookie } }))).toBeNull();
    await Bun.sleep(1100);
    expect(
      (await gate.handle(req("/", { headers: { cookie } }))).headers.get(
        "x-cap-gate-action",
      ),
    ).toBe("CHALLENGE");
  });

  test("a solution can't be redeemed twice", async () => {
    const gate = await testGate();
    const { body } = await passCookieFor(gate);
    const again = await gate.handle(
      req("/.cap/api/redeem", { method: "POST", body: JSON.stringify(body) }),
    );
    expect(again.status).toBe(403);
    expect(again.headers.get("set-cookie")).toBeNull();
  });

  test("a wrong solution gets no cookie", async () => {
    const gate = await testGate();
    const pub = await (
      await gate.handle(req("/.cap/api/challenge", { method: "POST" }))
    ).json();
    const res = await gate.handle(
      req("/.cap/api/redeem", {
        method: "POST",
        body: JSON.stringify({
          token: pub.token,
          solutions: pub.challenges.map(() => ({
            nonce: "18446744073709551615",
          })),
        }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  test("garbage redeem bodies get a 400", async () => {
    const gate = await testGate();
    expect(
      (
        await gate.handle(
          req("/.cap/api/redeem", { method: "POST", body: "{" }),
        )
      ).status,
    ).toBe(400);
  });

  test("denied clients can't fetch a challenge", async () => {
    const gate = await testGate({ policy: BROWSERS_ONLY });
    const res = await gate.handle(
      req("/.cap/api/challenge", {
        method: "POST",
        ua: "Mozilla/5.0 HeadlessChrome/131.0",
      }),
    );
    expect(res.status).toBe(403);
  });

  test("API routes only take POST", async () => {
    const gate = await testGate();
    expect((await gate.handle(req("/.cap/api/challenge"))).status).toBe(405);
  });

  test("challenges include instrumentation by default", async () => {
    const gate = await testGate({ instrumentation: undefined });
    const pub = await (
      await gate.handle(req("/.cap/api/challenge", { method: "POST" }))
    ).json();
    expect(pub.challenges.map((c) => c.protocol)).toContain("instrumentation");
  });

  test("policy difficulty scales the proof of work", async () => {
    const gate = await testGate({
      difficulty: 1000,
      policy: {
        bots: [
          {
            name: "b",
            user_agent_regex: "Mozilla",
            action: "CHALLENGE",
            challenge: { difficulty: 5 },
          },
        ],
      },
    });
    const pub = await (
      await gate.handle(req("/.cap/api/challenge", { method: "POST" }))
    ).json();
    const total = pub.challenges
      .filter((c) => c.protocol === "hashwx")
      .reduce((a, c) => a + c.payload.d, 0);
    expect(total).toBeGreaterThanOrEqual(7000);
  });

  test("the page after a redirect uses the difficulty of the page asked for", async () => {
    const gate = await testGate({
      difficulty: 1000,
      policy: {
        bots: [
          {
            name: "checkout",
            path_regex: "^/checkout",
            action: "CHALLENGE",
            challenge: { difficulty: 5 },
          },
          { name: "rest", path_regex: ".*", action: "CHALLENGE" },
        ],
      },
    });
    const work = async (path) => {
      const html = await (
        await gate.handle(
          req(`/.cap/?redir=${encodeURIComponent(`https://site.test${path}`)}`),
        )
      ).text();
      return [...html.matchAll(/"d":(\d+)/g)].reduce((a, m) => a + +m[1], 0);
    };
    const easy = await work("/");
    expect(easy).toBeGreaterThan(0);
    expect(await work("/checkout")).toBeGreaterThan(easy * 6);
  });

  test("opening the verification page doesn't use up a rate limit", async () => {
    const gate = await testGate({
      policy: {
        bots: [
          {
            name: "calm",
            path_regex: ".*",
            action: "ALLOW",
            rate_limit: { requests: 2, per: "1m" },
          },
          { name: "rest", path_regex: ".*", action: "CHALLENGE" },
        ],
      },
    });
    for (let i = 0; i < 5; i++) await gate.handle(req("/.cap/?redir=%2F"));
    expect(await gate.handle(req("/"))).toBeNull();
    expect(await gate.handle(req("/"))).toBeNull();
    expect((await gate.handle(req("/"))).status).toBe(200);
  });
});

describe("cookie options", () => {
  test("custom name, domain and partitioned", async () => {
    const gate = await testGate({
      cookie: {
        name: "my-pass",
        domain: "example.com",
        partitioned: true,
        sameSite: "None",
      },
    });
    const { res } = await passCookieFor(gate);
    const set = res.headers.get("set-cookie");
    expect(set.startsWith("my-pass=")).toBe(true);
    expect(set).toContain("Domain=example.com");
    expect(set).toContain("Partitioned");
    expect(set).toContain("SameSite=None");
  });

  test("dynamic domain picks the registrable domain", async () => {
    const gate = await testGate({ cookie: { domain: "auto" } });
    expect(
      (await passCookieFor(gate, { host: "a.b.example.com" })).res.headers.get(
        "set-cookie",
      ),
    ).toContain("Domain=example.com");
    expect(
      (
        await passCookieFor(gate, { host: "shop.example.co.uk" })
      ).res.headers.get("set-cookie"),
    ).toContain("Domain=example.co.uk");
  });
});

describe("landing page and redirects", () => {
  test("a passed browser is redirected straight back", async () => {
    const gate = await testGate();
    const { cookie } = await passCookieFor(gate);
    const res = await gate.handle(
      req("/.cap/?redir=%2Fwiki", { headers: { cookie } }),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://site.test/wiki");
  });

  test("keeps the whole query when a proxy sends the address unencoded", async () => {
    const gate = await testGate();
    for (const redir of [
      "/search?a=1&b=2",
      encodeURIComponent("/search?a=1&b=2"),
    ]) {
      const html = await (
        await gate.handle(req(`/.cap/?redir=${redir}`))
      ).text();
      expect(html).toMatch(/"redir":"[^"]*\/search\?a=1(&|\\u0026)b=2"/);
    }
    const html = await (
      await gate.handle(req("/.cap/?redir=https://evil.example/x?a=1&b=2"))
    ).text();
    expect(html).toContain('"redir":"/"');
  });

  test("redirects to other hosts are refused", async () => {
    const gate = await testGate();
    for (const bad of [
      "https://evil.test/",
      "//evil.test/x",
      "javascript:alert(1)",
      "https://site.test.evil.test/",
    ]) {
      const html = await (
        await gate.handle(req(`/.cap/?redir=${encodeURIComponent(bad)}`))
      ).text();
      expect(html).toContain('"redir":"/"');
    }
  });

  test("REDIRECT_DOMAINS allows listed hosts", async () => {
    const gate = await testGate({ redirectDomains: ["*.example.com"] });
    const html = await (
      await gate.handle(
        req(`/.cap/?redir=${encodeURIComponent("https://app.example.com/x")}`),
      )
    ).text();
    expect(html).toContain('"redir":"https://app.example.com/x"');
  });

  test("site info comes from the redirect target", async () => {
    const gate = await testGate({
      publicUrl: "https://auth.example.com",
      redirectDomains: ["*.shop.test"],
    });
    const html = await (
      await gate.handle(
        req(
          `https://auth.example.com/.cap/?redir=${encodeURIComponent("https://www.shop.test/cart")}`,
        ),
      )
    ).text();
    expect(html).toContain("<b>shop.test</b><span>www.shop.test</span>");
    expect(html).toContain('src="https://www.shop.test/favicon.ico"');
  });
});

describe("redirects", () => {
  test("never leave for a host that isn't listed", async () => {
    const gate = await testGate({ publicUrl: "https://auth.example.com" });
    const { cookie } = await passCookieFor(gate, { host: "auth.example.com" });
    const res = await gate.handle(
      req(
        `https://auth.example.com/.cap/?redir=${encodeURIComponent("https://evil.test/x")}`,
        { headers: { cookie } },
      ),
    );
    expect(res.headers.get("location") ?? "").not.toContain("evil.test");
  });
});

describe("forward auth", () => {
  const fa = (gate, headers, socket = "127.0.0.1") =>
    gate.handle(
      req("http://gate:8923/.cap/check", {
        headers: {
          "x-forwarded-proto": "https",
          "x-forwarded-host": "app.test",
          "x-forwarded-uri": "/page?a=1",
          ...headers,
        },
      }),
      { ip: socket },
    );

  test("forward auth applies policy to encoded paths without rewriting redirects", async () => {
    const gate = await testGate({
      publicUrl: "https://auth.app.test",
      policy: {
        bots: [
          { name: "protected", path_regex: "^/private/", action: "DENY" },
          { name: "public", path_regex: "^/enctest", action: "ALLOW" },
          { name: "original", path_regex: "^/other%2F", action: "ALLOW" },
          { name: "default", path_regex: ".*", action: "CHALLENGE" },
        ],
      },
    });
    for (const uri of [
      "/enctest%2F",
      "/enctest%2f",
      "/enctest%2Ejson?q=%2F",
      "/enctest%20file",
    ]) {
      const res = await fa(gate, { "x-forwarded-uri": uri });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-cap-gate-action")).toBe("ALLOW");
    }
    const denied = await fa(gate, { "x-forwarded-uri": "/private%2Fitem" });
    expect(denied.headers.get("x-cap-gate-action")).toBe("DENY");
    const uri = "/other%2Fitem?next=%2Fhome";
    const challenge = await fa(gate, { "x-forwarded-uri": uri });
    expect(challenge.status).toBe(307);
    expect(
      new URL(challenge.headers.get("location")).searchParams.get("redir"),
    ).toBe(`https://app.test${uri}`);
    for (const path of [
      "/enctest%2f../x",
      "/enctest/%2E%2e/x",
      "/enctest%2F..;x/y",
      "/enctest%5Cx",
    ])
      expect((await fa(gate, { "x-forwarded-uri": path })).status).toBe(400);
  });

  test("401 without PUBLIC_URL", async () => {
    const gate = await testGate();
    expect((await fa(gate)).status).toBe(401);
  });

  test("307 to the landing page with PUBLIC_URL", async () => {
    const gate = await testGate({ publicUrl: "https://auth.app.test" });
    const res = await fa(gate);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      `https://auth.app.test/.cap/?redir=${encodeURIComponent("https://app.test/page?a=1")}`,
    );
  });

  test("REDIRECT_DOMAINS blocks unknown hosts", async () => {
    const gate = await testGate({
      publicUrl: "https://auth.app.test",
      redirectDomains: ["other.test"],
    });
    expect((await fa(gate)).status).toBe(400);
  });

  test("200 with a valid pass", async () => {
    const gate = await testGate();
    const { cookie } = await passCookieFor(gate);
    expect((await fa(gate, { cookie })).status).toBe(200);
  });

  test("403 for denied clients and 200 for allowed ones", async () => {
    const gate = await testGate({ policy: BROWSERS_ONLY });
    expect(
      (await fa(gate, { "user-agent": "Mozilla/5.0 HeadlessChrome/131.0" }))
        .status,
    ).toBe(403);
    expect(
      (
        await fa(gate, {
          "user-agent": "curl/8",
          "x-forwarded-uri": "/robots.txt",
        })
      ).status,
    ).toBe(200);
  });

  test("policy uses the forwarded path", async () => {
    const gate = await testGate();
    expect((await fa(gate, { "x-forwarded-uri": "/favicon.ico" })).status).toBe(
      200,
    );
  });
});

describe("allowed bots", () => {
  const ask = (gate, ua, ip = "203.0.113.9") =>
    gate.handle(
      new Request("http://site.test/", {
        headers: { "user-agent": ua, accept: "text/html" },
      }),
      { ip },
    );

  test("pass when their address proves who they are", async () => {
    const gate = await testGate();
    expect(await ask(gate, "Twitterbot/1.0", "199.16.156.10")).toBeNull();
  });

  test("are challenged when only the user agent names them", async () => {
    const gate = await testGate();
    for (const ua of [
      "Mozilla/5.0 (compatible; FooBot/1.0; +https://foo.dev/bot)",
      "Mozilla/5.0 (compatible; MojeekBot/0.11; +mojeek.com/bot.html)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "Mozilla/5.0 (compatible; LinkedInBot/1.0; +http://www.linkedin.com)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    ])
      expect((await ask(gate, ua)).headers.get("x-cap-gate-action")).toBe(
        "CHALLENGE",
      );
  });
});

describe("pass budget", () => {
  const page = (cookie) =>
    req("/", { headers: { cookie, "sec-fetch-dest": "document" } });

  test("challenges page loads and fetches past the rate", async () => {
    const gate = await testGate({ pass: { rate: 3 } });
    const { cookie } = await passCookieFor(gate);
    for (let i = 0; i < 3; i++)
      expect(await gate.handle(page(cookie), { ip: "203.0.113.1" })).toBeNull();
    const res = await gate.handle(page(cookie), { ip: "203.0.113.1" });
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
    const xhr = req("/api", {
      headers: {
        cookie,
        "sec-fetch-dest": "empty",
        accept: "application/json",
      },
    });
    expect(
      (await gate.handle(xhr, { ip: "203.0.113.1" })).headers.get(
        "x-cap-gate-action",
      ),
    ).toBe("CHALLENGE");
  });

  test("challenges a pass shared by too many addresses", async () => {
    const gate = await testGate({ pass: { ips: 2 } });
    const { cookie } = await passCookieFor(gate);
    expect(await gate.handle(page(cookie), { ip: "203.0.113.1" })).toBeNull();
    expect(await gate.handle(page(cookie), { ip: "203.0.113.2" })).toBeNull();
    const res = await gate.handle(page(cookie), { ip: "203.0.113.3" });
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });
});

describe("site icons", () => {
  test("come from the real domain only", async () => {
    const asked = [];
    const gate = await testGate({
      redirectDomains: ["real.test"],
      homepage: async (host) => {
        asked.push(host);
        await new Promise((r) => setTimeout(r, 20));
        return '<link rel="apple-touch-icon" href="/touch.png">';
      },
    });
    const pages = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        gate.handle(req(`https://h${i}.test/`)).then((r) => r.text()),
      ),
    );
    expect(asked).toEqual(["real.test"]);
    expect(pages[7]).toContain("https://h7.test/touch.png");
  });

  test("skip the fetch without a configured domain", async () => {
    let fetches = 0;
    const gate = await testGate({
      homepage: async () => {
        fetches++;
        return "";
      },
    });
    const html = await (await gate.handle(req("https://a.test/"))).text();
    expect(fetches).toBe(0);
    expect(html).toContain("https://a.test/favicon.ico");
  });
});

describe("custom look", () => {
  test("adds a background image and custom CSS", async () => {
    const gate = await testGate({
      site: {
        backgroundImage: "/bg.jpg",
        css: ".card{border-radius:4px}</style><script>",
      },
    });
    const html = await (await gate.handle(req("/"))).text();
    expect(html).toContain('url("/bg.jpg")');
    expect(html).toContain(".card{border-radius:4px}");
    expect(html).not.toContain("</style><script>");
  });
});

describe("inline check", () => {
  test("rules see the visitor's own method", async () => {
    const gate = await testGate({
      policy: {
        bots: [
          {
            name: "preflight",
            expression: 'method == "OPTIONS"',
            action: "ALLOW",
          },
          { name: "rest", path_regex: ".*", action: "CHALLENGE" },
        ],
      },
    });
    const check = (method) =>
      gate.handle(
        req("/.cap/check", {
          headers: {
            "x-cap-inline": "1",
            "x-forwarded-method": method,
            "x-forwarded-uri": "/api",
          },
        }),
        { ip: "127.0.0.1" },
      );
    const preflight = await check("OPTIONS");
    expect(preflight.status).toBe(200);
    expect(preflight.headers.get("x-cap-gate-action")).toBe("ALLOW");
    const post = await check("POST");
    expect(post.status).toBe(401);
    expect(post.headers.get("x-cap-gate-status")).toBe(null);
    expect((await check("TRACE")).status).toBe(401);
  });

  test("works without a forwarded URI", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      req("/.cap/check", { headers: { "x-cap-inline": "1" } }),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("x-cap-gate-status")).toBe("200");
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });
});

describe("prefixes", () => {
  test("BASE_PREFIX moves every route", async () => {
    const gate = await testGate({ basePrefix: "/myapp/" });
    expect(gate.prefix).toBe("/myapp/.cap/");
    expect((await gate.handle(req("/myapp/.cap/healthz"))).status).toBe(200);
    expect((await gate.handle(req("/myapp/.cap/check"))).status).toBe(401);
    expect(await (await gate.handle(req("/myapp/x"))).text()).toContain(
      'data-cap-api-endpoint="/myapp/.cap/api/"',
    );
  });

  test("assets are served with caching", async () => {
    const gate = await testGate();
    const js = await gate.handle(req("/.cap/cap.min.js"));
    expect(js.headers.get("content-type")).toContain("javascript");
    const tag = js.headers.get("etag");
    expect(
      (
        await gate.handle(
          req("/.cap/cap.min.js", { headers: { "if-none-match": tag } }),
        )
      ).status,
    ).toBe(304);
    const wasm = await gate.handle(req("/.cap/hashwx.wasm"));
    expect(wasm.headers.get("content-type")).toBe("application/wasm");
    expect((await gate.handle(req("/.cap/nope.js"))).status).toBe(404);
  });
});

describe("path spellings", () => {
  const rules = (first, action) => ({
    bots: [
      { name: "first", action: first, path_regex: "^/login$" },
      { name: "css", action: "ALLOW", expression: 'path.endsWith(".css")' },
      { name: "rest", action, path_regex: ".*" },
    ],
  });
  const answer = async (gate, path) =>
    (await gate.handle(req(path)))?.headers.get("x-cap-gate-action") ?? "PASS";

  test("a restricting rule catches every spelling of its path", async () => {
    const gate = await testGate({ policy: rules("CHALLENGE", "ALLOW") });
    for (const path of [
      "/login",
      "//login",
      "/%6Cogin",
      "/login;x",
      "/a/../login",
    ])
      expect([path, await answer(gate, path)]).toEqual([path, "CHALLENGE"]);
    expect(await answer(gate, "/logins")).toBe("PASS");
  });

  test("an allow rule needs both spellings to match", async () => {
    const gate = await testGate({ policy: rules("ALLOW", "CHALLENGE") });
    expect(await answer(gate, "/login")).toBe("PASS");
    expect(await answer(gate, "/site.css")).toBe("PASS");
    for (const path of ["//login", "/admin;.css", "/other"])
      expect([path, await answer(gate, path)]).toEqual([path, "CHALLENGE"]);
  });

  test("a double slash before .. is ambiguous", async () => {
    const gate = await testGate();
    expect(gate.ambiguous("/api//../login")).toBe(true);
    expect(gate.ambiguous("/api//login")).toBe(false);
    expect(gate.ambiguous("/api/../login")).toBe(false);
  });
});

describe("capd mode", () => {
  test("the page points at capd and passes go through siteverify", async () => {
    let seen;
    const capd = Bun.serve({
      port: 0,
      fetch: async (r) => {
        if (!r.url.endsWith("/siteverify")) return new Response();
        seen = await r.json();
        return Response.json({ success: seen.response === "good-token" });
      },
    });
    const endpoint = `http://localhost:${capd.port}/abc123/`;
    const gate = await testGate({ capd: { endpoint, secret: "s3cret" } });
    const html = await (await gate.handle(req("/"))).text();
    expect(html).toContain(`data-cap-api-endpoint="${endpoint}"`);
    expect(html).toContain('"redeem":"/.cap/pass"');
    const bad = await gate.handle(
      req("/.cap/pass", {
        method: "POST",
        body: JSON.stringify({ token: "bad" }),
      }),
    );
    expect(bad.status).toBe(403);
    const good = await gate.handle(
      req("/.cap/pass", {
        method: "POST",
        body: JSON.stringify({ token: "good-token" }),
      }),
    );
    expect(good.status).toBe(200);
    expect(seen).toEqual({ secret: "s3cret", response: "good-token" });
    const cookie = good.headers.get("set-cookie").split(";")[0];
    expect(await gate.handle(req("/", { headers: { cookie } }))).toBeNull();
    capd.stop(true);
  });

  test("a capd that is slow or broken gives a clear answer and one warning", async () => {
    let mode = "hang";
    const capd = Bun.serve({
      port: 0,
      fetch: async () => {
        if (mode === "hang") await Bun.sleep(1000);
        return new Response("<h1>oops</h1>", { status: 502 });
      },
    });
    const logs = [];
    const gate = await testGate({
      capd: {
        endpoint: `http://localhost:${capd.port}/abc123/`,
        secret: "s3cret",
        timeoutMs: 50,
      },
      log: (level, message) => logs.push(`${level} ${message}`),
    });
    const redeem = () =>
      gate.handle(
        req("/.cap/pass", {
          method: "POST",
          body: JSON.stringify({ token: "any" }),
        }),
      );
    const started = performance.now();
    expect((await redeem()).status).toBe(503);
    expect(performance.now() - started).toBeLessThan(700);
    mode = "error";
    expect((await redeem()).status).toBe(503);
    expect(
      logs.filter((l) =>
        l.startsWith(
          `warn capd at http://localhost:${capd.port}/abc123/ didn't check`,
        ),
      ),
    ).toHaveLength(1);
    capd.stop(true);
  });
});

describe("capd events", () => {
  const capdGate = async (
    status = 200,
    { endpoint = "https://capd.test/key1", error } = {},
  ) => {
    const sent = [];
    const logs = [];
    const gate = await testGate({
      log: (level, message) => logs.push(`${level} ${message}`),
      capd: {
        endpoint,
        secret: "s3cret",
        fetch: async (url, init) => {
          if (error) throw new Error(error(url));
          if (url.endsWith("/siteverify"))
            return Response.json({ success: true });
          sent.push({ url, body: JSON.parse(init.body) });
          return new Response("{}", { status });
        },
      },
    });
    await new Promise((r) => setTimeout(r, 5));
    return { gate, sent, logs };
  };

  test("says hello to capd at startup", async () => {
    const { sent, logs } = await capdGate();
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ secret: "s3cret", events: [], counts: {} });
    expect(logs).toContain("info connected to capd at https://capd.test/key1/");
  });

  test("warns when capd rejects the key", async () => {
    const { logs } = await capdGate(403);
    expect(logs.some((l) => l.includes("didn't accept the site key"))).toBe(
      true,
    );
  });

  test("errors name the configured address", async () => {
    for (const [status, error, reason] of [
      [200, () => "getaddrinfo EAI_AGAIN cap", "getaddrinfo EAI_AGAIN cap"],
      [502, undefined, "capd answered 502"],
      [403, undefined, "capd didn't accept the site key and secret"],
    ]) {
      const { logs } = await capdGate(status, { error });
      expect(logs.filter((l) => l.startsWith("warn"))).toEqual([
        expect.stringContaining(
          `couldn't send gate events to capd at https://capd.test/key1/: ${reason}`,
        ),
      ]);
    }
  });

  test("logs never show credentials from the address", async () => {
    for (const [endpoint, shown] of [
      ["https://user:hunter2@capd.test/key1", "https://capd.test/key1/"],
      ["https://user:hunter2/#?@capd.test/key1", "https://capd.test/key1/"],
      ["user:hunter2@capd.test/key1", "capd.test/key1/"],
      ["https://capd.test/key1?token=hunter2", "https://capd.test/key1"],
    ]) {
      const ok = await capdGate(200, { endpoint });
      expect(ok.logs).toContain(`info connected to capd at ${shown}`);
      const failed = await capdGate(200, {
        endpoint,
        error: (url) => `Failed to parse URL from ${url}`,
      });
      expect(failed.logs).toContain(
        `warn couldn't send gate events to capd at ${shown}: Failed to parse URL from ${shown}gate/events`,
      );
      for (const line of [...ok.logs, ...failed.logs]) {
        expect(line).not.toContain("hunter2");
        expect(line).not.toContain("s3cret");
      }
    }
  });

  test("sends challenges as events and counts passes", async () => {
    const { gate, sent } = await capdGate();
    await gate.handle(
      req("/docs?page=2", { headers: { "accept-language": "pt-BR,pt;q=0.9" } }),
    );
    const pass = await gate.handle(
      req("/.cap/pass", {
        method: "POST",
        body: JSON.stringify({ token: "valid" }),
      }),
    );
    const cookie = pass.headers.get("set-cookie").split(";")[0];
    await gate.handle(req("/docs", { headers: { cookie } }));
    await gate.report.flush();
    expect(sent).toHaveLength(2);
    expect(sent[1].url).toBe("https://capd.test/key1/gate/events");
    const { secret, events, counts } = sent[1].body;
    expect(secret).toBe("s3cret");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "challenge",
      path: "/docs",
      lang: "pt-BR",
      method: "GET",
    });
    expect(counts).toEqual({ allow: 1 });
  });

  test("stays quiet when CAP_GATE_EVENTS is off", async () => {
    const sent = [];
    const gate = await testGate({
      capd: {
        endpoint: "https://capd.test/key1/",
        secret: "s",
        events: false,
        fetch: async (url) => sent.push(url),
      },
    });
    await gate.handle(req("/"));
    expect(gate.report).toBeNull();
    expect(sent).toHaveLength(0);
  });
});

describe("request hardening", () => {
  const page = (path, headers = {}) =>
    new Request(`https://site.test${path}`, {
      headers: { "user-agent": UA, accept: "text/html", ...headers },
    });

  test("proxied requests ignore a forwarded path", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      page("/admin", { "x-forwarded-uri": "/favicon.ico" }),
      { ip: "10.0.0.1" },
    );
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });

  test("the path check replaces a forwarded path", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      page(`${gate.prefix}check/admin`, { "x-forwarded-uri": "/favicon.ico" }),
      { ip: "10.0.0.1" },
    );
    expect(res.status).not.toBe(200);
  });

  test("ambiguous path segments are refused", async () => {
    const gate = await testGate();
    for (const path of [
      "/.well-known/..%2fadmin",
      "/a%2F..%2fb",
      "/a%5cb",
      "/%2Fother.test",
      "/a%2f.%2E/b",
    ])
      expect((await gate.handle(page(path))).status).toBe(400);
  });

  test("the page never sends visitors to another site", async () => {
    const gate = await testGate();
    const html = await (await gate.handle(page("//evil.test/x"))).text();
    expect(html).toContain('"redir":"/evil.test/x"');
  });

  test("a bad host header falls back to the request host", async () => {
    const gate = await testGate();
    const fwd = gate.forwarded(
      page("/", { host: "evil.test/admin?" }),
      "10.0.0.1",
    );
    expect(fwd.host).toBe("site.test");
  });

  test("client addresses come from the right of X-Forwarded-For", async () => {
    const gate = await testGate();
    const ip = gate.clientIp(
      page("/", { "x-forwarded-for": "1.1.1.1, 203.0.113.7, 10.0.0.2" }),
      "10.0.0.1",
    );
    expect(ip).toBe("203.0.113.7");
  });

  test("path parameters on dot segments are refused", async () => {
    const gate = await testGate();
    for (const path of ["/.well-known/..;/admin", "/a/.;/b", "/x%3b"])
      expect((await gate.handle(page(path))).status).toBe(400);
  });

  test("large bodies on the api are refused", async () => {
    const gate = await testGate();
    const res = await gate.handle(
      new Request(`https://site.test${gate.prefix}api/redeem`, {
        method: "POST",
        body: "x".repeat(70_000),
      }),
    );
    expect(res.status).toBe(400);
  });

  test("short secrets are refused", async () => {
    await expect(testGate({ secret: "short" })).rejects.toThrow("32");
  });

  test("a pass with a re-encoded signature is refused", async () => {
    const gate = await testGate();
    const { cookie } = await passCookieFor(gate);
    const bent = cookie.replace(/([\w-])(;|$)/, (_, c, end) => `${c}=${end}`);
    const res = await gate.handle(page("/", { cookie: bent }));
    expect(res.headers.get("x-cap-gate-action")).toBe("CHALLENGE");
  });
});

test("a proxy check with an invalid method is refused", async () => {
  const gate = await testGate({ trustProxy: true });
  const ask = async (method) =>
    (
      await gate.handle(
        req("/.cap/check", {
          headers: {
            "x-cap-inline": "1",
            "x-forwarded-method": method,
            "x-forwarded-uri": "/",
          },
        }),
        { ip: "127.0.0.1" },
      )
    ).status;
  expect(await ask("BAD METHOD")).toBe(400);
  expect(await ask("PROPFIND")).not.toBe(400);
});
