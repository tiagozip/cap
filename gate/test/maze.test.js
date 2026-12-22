import { describe, expect, test } from "bun:test";
import { startServer } from "../src/server.js";
import { startUpstream } from "./fixtures/upstream.js";
import { BROWSERS_ONLY, passCookieFor, req, testGate } from "./helpers.js";

const BOT = "Mozilla/5.0 HeadlessChrome/131.0";

describe("maze", () => {
  test("is off unless turned on", async () => {
    const gate = await testGate();
    expect(gate.maze).toBeFalsy();
    const res = await gate.handle(req("/robots.txt"));
    expect(res).toBeNull();
  });

  test("serves generated pages that link deeper", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const res = await gate.handle(req("/lore/index", { ua: "curl/8" }), {
      ip: "203.0.113.5",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<h1>");
    expect(html).toContain('<a href="https://trycap.dev">');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(html.match(/href="\/lore\//g).length).toBeGreaterThan(5);
    const again = await (
      await gate.handle(req("/lore/index", { ua: "curl/8" }), {
        ip: "203.0.113.6",
      })
    ).text();
    expect(again).toBe(html);
  });

  test("the default path comes from the secret", async () => {
    const a = await testGate({ maze: { enabled: true } });
    const b = await testGate({
      maze: { enabled: true },
      secret: "another-secret-0123456789abcdef-0123",
    });
    expect(a.maze.base).toMatch(/^\/[a-z]{7}\/$/);
    expect(a.maze.base).not.toBe(b.maze.base);
    expect(a.maze.link).toContain('rel="nofollow"');
  });

  test("traps an address that walks in", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const ip = "203.0.113.7";
    expect(await gate.handle(req("/", { ua: "curl/8" }), { ip })).toBeNull();
    await gate.handle(req("/lore/x", { ua: "curl/8" }), { ip });
    const after = await gate.handle(req("/pricing", { ua: "curl/8" }), { ip });
    expect(await after.text()).toContain('href="/lore/');
    const post = await gate.handle(
      req("/form", { ua: "curl/8", method: "POST", body: "a" }),
      { ip },
    );
    expect(post.status).toBe(403);
    expect(
      await gate.handle(req("/", { ua: "curl/8" }), { ip: "203.0.113.8" }),
    ).toBeNull();
  });

  test("handles visitors that send no user agent", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const ip = "203.0.113.23";
    const bare = (path) => new Request(`http://localhost${path}`);
    expect(await gate.handle(bare("/"), { ip })).toBeNull();
    await gate.handle(bare("/lore/x"), { ip });
    const after = await gate.handle(bare("/pricing"), { ip });
    expect(await after.text()).toContain('href="/lore/');
  });

  test("leaves other user agents on a shared address alone", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const ip = "203.0.113.20";
    await gate.handle(req("/lore/x", { ua: "curl/8" }), { ip });
    expect(await gate.handle(req("/", { ua: "wget/1" }), { ip })).toBeNull();
  });

  test("never traps a browser that loads a maze link", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const ip = "203.0.113.22";
    const headers = { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" };
    await gate.handle(req("/lore/x", { ua: "curl/8", headers }), { ip });
    expect(await gate.handle(req("/", { ua: "curl/8" }), { ip })).toBeNull();
  });

  test("lets a visitor with a pass out", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    const { cookie } = await passCookieFor(gate);
    const ip = "203.0.113.21";
    await gate.handle(req("/lore/x", { headers: { cookie } }), { ip });
    expect(
      await gate.handle(req("/pricing", { headers: { cookie } }), { ip }),
    ).toBeNull();
  });

  test("trapping can be turned off", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore", trapFor: 0 },
      policy: BROWSERS_ONLY,
    });
    const ip = "203.0.113.9";
    await gate.handle(req("/lore/x", { ua: "curl/8" }), { ip });
    expect(await gate.handle(req("/", { ua: "curl/8" }), { ip })).toBeNull();
  });

  test("sends denied crawlers in only when asked", async () => {
    const plain = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: BROWSERS_ONLY,
    });
    expect(
      (await plain.handle(req("/", { ua: BOT }), { ip: "203.0.113.10" }))
        .status,
    ).toBe(403);
    const deep = await testGate({
      maze: { enabled: true, path: "lore", denied: true },
      policy: BROWSERS_ONLY,
    });
    const res = await deep.handle(req("/", { ua: BOT }), {
      ip: "203.0.113.11",
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('href="/lore/');
  });

  test("never serves explicitly allowed clients", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      policy: {
        bots: [
          {
            name: "friendly",
            user_agent_regex: "FriendlyBot",
            action: "ALLOW",
          },
        ],
      },
    });
    const res = await gate.handle(req("/lore/x", { ua: "FriendlyBot/1" }), {
      ip: "203.0.113.12",
    });
    expect(res.status).toBe(404);
  });

  test("robots.txt disallows the maze", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore" },
      serveRobotsTxt: true,
    });
    const body = await (await gate.handle(req("/robots.txt"))).text();
    expect(body).toContain("Disallow: /lore/");
  });

  test("drips pages slowly when a delay is set", async () => {
    const gate = await testGate({
      maze: { enabled: true, path: "lore", delay: 40 },
    });
    const started = Date.now();
    await (
      await gate.handle(req("/lore/x", { ua: "curl/8" }), {
        ip: "203.0.113.13",
      })
    ).text();
    expect(Date.now() - started).toBeGreaterThan(250);
  });

  test("the proxy adds a hidden link to HTML pages", async () => {
    const upstream = await startUpstream();
    const s = await startServer({
      bind: "127.0.0.1:0",
      target: upstream.url,
      gate: {
        secret: "test-secret-0123456789abcdef-0123",
        maze: { enabled: true, path: "lore", inject: true },
        policy: BROWSERS_ONLY,
      },
    });
    const res = await fetch(
      `http://127.0.0.1:${s.server.address().port}/page`,
      {
        headers: { "user-agent": "curl/8", "accept-encoding": "gzip" },
      },
    );
    const html = await res.text();
    expect(html).toContain('<a href="/lore/index" rel="nofollow" hidden>');
    expect(html).toContain("Upstream page /page");
    await s.close();
    upstream.server.close();
  });
});
