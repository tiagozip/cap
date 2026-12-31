import { afterAll, expect, test } from "bun:test";
import { tmpdir } from "node:os";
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
  test.skip(`first data skipped (no redis at ${REDIS_URL})`, () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";
  process.env.DATA_DIR = `${tmpdir()}/cap-first-data-${process.pid}-${Date.now()}`;

  const events = await import("../src/events/index.js");
  await events.initEvents();
  const { createApp } = await import("../src/app.js");
  const { withFirstData } = await import("../src/first-data.js");
  const app = createApp({}, { docs: false });
  const ip = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
  const { setHeaders } = await import("../src/settings-cache.js");
  setHeaders({ ipHeader: "X-Forwarded-For", countryHeader: "", asnHeader: "" });

  const send = (method, path, { headers, body } = {}) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          "x-forwarded-for": ip,
          ...(body && { "content-type": "application/json" }),
          ...headers,
        },
        body: body && JSON.stringify(body),
      }),
    );
  const login = await send("POST", "/auth/login", {
    body: { admin_key: process.env.ADMIN_KEY },
  });
  const { session_token: token, hashed_token: hash } = await login.json();
  const authorization = `Bearer ${btoa(JSON.stringify({ token, hash }))}`;
  const name = `</script><script>alert(1)</script> \u2028`;
  const { siteKey } = await (
    await send("POST", "/server/keys", {
      headers: { authorization },
      body: { level: "balanced", name },
    })
  ).json();
  afterAll(() =>
    send("DELETE", `/server/keys/${siteKey}`, { headers: { authorization } }),
  );

  const shell = `<!doctype html><html><head><script crossorigin type="module" src="./a.js"></script></head><body><div id="app"></div></body></html>`;
  const page = async (
    session,
    path = `/keys/${siteKey}/events`,
    headers = {},
    view = undefined,
  ) => {
    const set = { headers: {} };
    const res = await withFirstData(shell, {
      app,
      request: new Request(`http://localhost${path}`, {
        headers: { "x-forwarded-for": ip, ...headers },
      }),
      server: null,
      cookie: { cap_session: { value: session }, cap_view: { value: view } },
      set,
      nonce: "abc123",
    });
    return typeof res === "string"
      ? { html: res, headers: set.headers }
      : { html: await res.text(), res };
  };
  const given = (html) =>
    new Map(
      Array.from(
        html.matchAll(
          /<script nonce="abc123">CAP_FIRST\.give\((.*?)\)<\/script>/gs,
        ),
        ([, args]) => JSON.parse(`[${args}]`),
      ),
    );

  test("signing in sets a session cookie scripts and other sites can't use", () => {
    const cookie = login.headers
      .getSetCookie()
      .find((c) => c.startsWith("cap_session="));
    expect(cookie).toContain(token);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  test("the page carries the same answers the API gives", async () => {
    const { html, res } = await page(token);
    const answers = given(html);
    const events = await send("GET", `/server/keys/${siteKey}`, {
      headers: { authorization },
    });
    expect(
      JSON.parse(answers.get(`/keys/${siteKey}?stats=false`)).key.name,
    ).toBe((await events.json()).key.name);
    expect(
      JSON.parse(answers.get(`/keys/${siteKey}/events?range=24h&limit=60`)),
    ).toHaveProperty("events");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(html).toContain('<script async crossorigin type="module"');
    expect(html).toEndWith("</body></html>");
  });

  test("text from the database can't end the script", async () => {
    const { html } = await page(token);
    expect(html).not.toContain("alert(1)</script>");
    expect(html.match(/<script/g)).toHaveLength(
      html.match(/<script nonce="abc123">|<script async/g).length,
    );
    expect(
      JSON.parse(given(html).get("/keys")).some((k) =>
        k.name.includes("<script>alert(1)"),
      ),
    ).toBe(true);
  });

  test("a missing, wrong or ended session gets the plain page", async () => {
    for (const bad of [undefined, "", "a".repeat(60), hash])
      expect((await page(bad)).html).toBe(shell);
    const other = await (
      await send("POST", "/auth/login", {
        body: { admin_key: process.env.ADMIN_KEY },
      })
    ).json();
    expect((await page(other.session_token)).html).not.toBe(shell);
    await send("POST", "/server/logout", {
      headers: {
        authorization: `Bearer ${btoa(JSON.stringify({ token: other.session_token, hash: other.hashed_token }))}`,
      },
    });
    expect((await page(other.session_token)).html).toBe(shell);
  });

  test("the cookie alone never opens the API", async () => {
    const res = await send("GET", "/server/keys", {
      headers: { cookie: `cap_authed=yes; cap_session=${token}` },
    });
    expect(res.status).toBe(401);
  });

  test("a packed page unpacks to the whole document", async () => {
    const set = { headers: {} };
    const res = await withFirstData(shell, {
      app,
      request: new Request("http://localhost/", {
        headers: { "x-forwarded-for": ip, "accept-encoding": "gzip" },
      }),
      server: null,
      cookie: { cap_session: { value: token } },
      set,
      nonce: "abc123",
    });
    expect(res.headers.get("content-encoding")).toBe("gzip");
    const html = new TextDecoder().decode(
      Bun.gunzipSync(new Uint8Array(await res.arrayBuffer())),
    );
    expect(html).toEndWith("</body></html>");
    expect(given(html).has("/keys")).toBe(true);
  });

  test("reads for the page count against the caller's own limit", async () => {
    const { db } = await import("../src/db.js");
    const before = await db.send("KEYS", [`rl:*:${ip}:*`]);
    await db.del(...before);
    await page(token);
    expect((await db.send("KEYS", [`rl:*:${ip}:*`])).length).toBeGreaterThan(0);
  });

  const built = await Bun.file("./public/dist/frame/live.mjs").exists();
  test.skipIf(!built)(
    "Overview arrives drawn, with names and values escaped",
    async () => {
      for (let i = 0; i < 40; i++)
        events.recordEvent({
          site_key: siteKey,
          type: i % 2 ? "redeem" : "challenge",
          outcome: "pass",
          ip: `203.0.113.${i}`,
          origin: "https://<img src=x onerror=alert(1)>",
        });
      await events.flush();
      const at = `/keys/${siteKey}/activity`;
      const view = "w=1440&d=2&z=Europe%2FLisbon&l=en-GB";
      const drawn = ({ html }) =>
        html.match(/<template id="cap-live">([\s\S]*?)<\/template>/)?.[1];
      const overview = drawn(await page(token, at, {}, view));
      expect(overview).toContain("Overview");
      expect(overview).toContain('aria-label="Traffic"');
      expect(overview).not.toMatch(/<script|<img src=x/i);
      expect(drawn(await page(token, at))).toBeUndefined();
      expect((await page("0".repeat(60), at, {}, view)).html).toBe(shell);
      await send("PUT", `/server/keys/${siteKey}/config`, {
        headers: { authorization },
        body: { account: { enabled: true } },
      });
      events.recordEvent({
        site_key: siteKey,
        type: "account",
        outcome: "pass",
        action: "login:succeeded",
        account: "0123456789abcdef",
        ip: "203.0.113.9",
      });
      await events.flush();
      const drawnAt = async (tab) =>
        drawn(await page(token, `/keys/${siteKey}/${tab}`, {}, view));
      expect(await drawnAt("events")).toContain('id="evSearch"');
      expect(await drawnAt("users")).toContain('id="evSearch"');
      expect(await drawnAt("lists")).toBeUndefined();
    },
  );
}
