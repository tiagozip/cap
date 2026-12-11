import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configFromEnv } from "../src/config.js";
import { startServer } from "../src/server.js";
import { startUpstream } from "./fixtures/upstream.js";
import { BROWSERS_ONLY, passCookieFor, UA } from "./helpers.js";

const gateOptions = {
  secret: "test-secret-0123456789abcdef-0123",
  instrumentation: false,
  difficulty: 32,
  policy: BROWSERS_ONLY,
};

let upstream;
let wsUpstream;
let gate;
let base;

beforeAll(async () => {
  upstream = await startUpstream();
  wsUpstream = Bun.serve({
    port: 0,
    fetch: (r, s) => (s.upgrade(r) ? undefined : new Response("no")),
    websocket: { message: (ws, m) => ws.send(`echo:${m}`) },
  });
  gate = await startServer({
    bind: "127.0.0.1:0",
    target: upstream.url,
    gate: gateOptions,
  });
  base = `http://127.0.0.1:${gate.server.address().port}`;
});

afterAll(async () => {
  await gate.close();
  upstream.server.close();
  wsUpstream.stop(true);
});

const raw = (url, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const r = http.request(
      url,
      { method, headers: { "user-agent": UA, ...headers } },
      (res) => {
        let data = "";
        res.on("data", (c) => {
          data += c;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: data }),
        );
      },
    );
    r.on("error", reject);
    r.end(body);
  });

const cookieFor = async () => {
  const { cookie } = await passCookieFor(gate.gate, { host: "127.0.0.1" });
  return cookie;
};

describe("reverse proxy", () => {
  test("browsers without a pass see the page and nothing reaches the app", async () => {
    const before = upstream.seen.length;
    const res = await raw(`${base}/secret`, {
      headers: { accept: "text/html" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain("<cap-widget");
    expect(
      upstream.seen
        .slice(before)
        .filter((r) => r.headers["user-agent"] !== "cap-gate"),
    ).toEqual([]);
  });

  test("forwarding headers from an untrusted client don't reach the app", async () => {
    const strict = await startServer({
      bind: "127.0.0.1:0",
      target: upstream.url,
      gate: { ...gateOptions, trustedProxies: [] },
    });
    const at = `http://127.0.0.1:${strict.server.address().port}`;
    const res = await raw(`${at}/echo`, {
      headers: {
        "user-agent": "curl/8",
        "x-forwarded-host": "evil.test",
        "x-forwarded-proto": "https",
        "x-real-ip": "1.2.3.4",
      },
    });
    const seen = upstream.seen.at(-1)?.headers ?? {};
    await strict.close();
    expect(res.status).toBe(201);
    expect(seen["x-forwarded-host"]).not.toBe("evil.test");
    expect(seen["x-forwarded-proto"]).toBe("http");
    expect(seen["x-real-ip"]).toBe("127.0.0.1");
  });

  test("the page uses the largest icon the app declares", async () => {
    const named = await startServer({
      bind: "127.0.0.1:0",
      target: upstream.url,
      gate: { ...gateOptions, redirectDomains: ["site.test"] },
    });
    const at = `http://127.0.0.1:${named.server.address().port}`;
    const res = await raw(`${at}/icons`, {
      headers: { accept: "text/html" },
    });
    const icon = await raw(`${at}/apple-touch-icon.png`);
    await named.close();
    expect(res.body).toContain("/apple-touch-icon.png");
    expect(icon.status).not.toBe(401);
  });

  test("a full browser-less round trip through the real server", async () => {
    const challenge = await raw(`${base}/.cap/api/challenge`, {
      method: "POST",
    });
    const { solve } = await import("./helpers.js");
    const body = JSON.stringify(await solve(JSON.parse(challenge.body)));
    const redeem = await raw(`${base}/.cap/api/redeem`, {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
    });
    expect(redeem.status).toBe(200);
    const cookie = redeem.headers["set-cookie"][0].split(";")[0];
    const page = await raw(`${base}/after`, { headers: { cookie } });
    expect(page.body).toContain("Upstream page /after");
  });

  test("method, body, status and every Set-Cookie pass through", async () => {
    const cookie = await cookieFor();
    const res = await raw(`${base}/echo?q=1`, {
      method: "PUT",
      body: "hello",
      headers: { cookie, "content-type": "text/plain" },
    });
    expect(res.status).toBe(201);
    expect(res.headers["set-cookie"]).toEqual(["a=1", "b=2"]);
    const json = JSON.parse(res.body);
    expect(json).toMatchObject({
      method: "PUT",
      url: "/echo?q=1",
      body: "hello",
    });
  });

  test("the app gets X-Real-IP and the original Host", async () => {
    const res = await raw(`${base}/echo`, {
      headers: { "user-agent": "curl/8", host: "public.example" },
    });
    const json = JSON.parse(res.body);
    expect(json.realIp).toBe("127.0.0.1");
    expect(json.host).toBe("public.example");
  });

  test("non-browser clients reach the app without a pass", async () => {
    const res = await raw(`${base}/plain`, {
      headers: { "user-agent": "curl/8" },
    });
    expect(res.body).toContain("Upstream page /plain");
  });

  test("websockets are proxied after a pass", async () => {
    const ws = await startServer({
      bind: "127.0.0.1:0",
      target: `http://127.0.0.1:${wsUpstream.port}`,
      gate: gateOptions,
    });
    const url = `ws://127.0.0.1:${ws.server.address().port}/socket`;
    const cookie = (await passCookieFor(ws.gate, { host: "127.0.0.1" })).cookie;
    const reply = await new Promise((resolve, reject) => {
      const sock = new WebSocket(url, {
        headers: { cookie, "user-agent": UA },
      });
      sock.onopen = () => sock.send("hi");
      sock.onmessage = (e) => {
        resolve(e.data);
        sock.close();
      };
      sock.onerror = reject;
    });
    expect(reply).toBe("echo:hi");
    const refused = await new Promise((resolve) => {
      const sock = new WebSocket(url, { headers: { "user-agent": UA } });
      sock.onopen = () => resolve("open");
      sock.onerror = () => resolve("refused");
    });
    expect(refused).toBe("refused");
    await ws.close();
  });

  test("an unreachable app gives a 502", async () => {
    const dead = await startServer({
      bind: "127.0.0.1:0",
      target: "http://127.0.0.1:1",
      gate: gateOptions,
    });
    const res = await raw(`http://127.0.0.1:${dead.server.address().port}/`, {
      headers: { "user-agent": "curl/8" },
    });
    expect(res.status).toBe(502);
    await dead.close();
  });
});

describe("other bind and target modes", () => {
  test("check-only mode answers 200 after the policy allows", async () => {
    const only = await startServer({
      bind: "127.0.0.1:0",
      target: "",
      gate: gateOptions,
    });
    const res = await raw(
      `http://127.0.0.1:${only.server.address().port}/anything`,
      { headers: { "user-agent": "curl/8" } },
    );
    expect(res.status).toBe(200);
    expect(res.body).toBe("OK");
    await only.close();
  });

  test("binds to a unix socket and proxies to a unix socket", async () => {
    const appSock = join(tmpdir(), `cap-gate-app-${process.pid}.sock`);
    const gateSock = join(tmpdir(), `cap-gate-${process.pid}.sock`);
    const app = http.createServer((_, res) => res.end("from unix app"));
    await new Promise((r) => app.listen(appSock, r));
    const s = await startServer({
      bind: gateSock,
      bindNetwork: "unix",
      socketMode: "0770",
      target: `unix://${appSock}`,
      gate: gateOptions,
    });
    const body = await new Promise((resolve) => {
      http.get(
        {
          socketPath: gateSock,
          path: "/",
          headers: { "user-agent": "curl/8" },
        },
        (res) => {
          let d = "";
          res.on("data", (c) => {
            d += c;
          });
          res.on("end", () => resolve(d));
        },
      );
    });
    expect(body).toBe("from unix app");
    await s.close();
    app.close();
  });
});

describe("cli", () => {
  test("--healthcheck succeeds against a running server", async () => {
    const s = await startServer({
      bind: "127.0.0.1:0",
      target: "",
      gate: gateOptions,
    });
    const port = s.server.address().port;
    const run = () =>
      Bun.spawn(["bun", "src/cli.js", "--healthcheck"], {
        env: { ...process.env, BIND: `:${port}` },
      }).exited;
    expect(await run()).toBe(0);
    await s.close();
    expect(await run()).toBe(1);
  });

  test("the CLI starts from environment variables", async () => {
    const proc = Bun.spawn(["bun", "src/cli.js"], {
      env: {
        ...process.env,
        BIND: "127.0.0.1:18924",
        TARGET: upstream.url,
        CAP_GATE_SECRET: "aa".repeat(32),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    let ok = false;
    for (let i = 0; i < 50 && !ok; i++) {
      await Bun.sleep(100);
      ok = await fetch("http://127.0.0.1:18924/.cap/healthz")
        .then((r) => r.ok)
        .catch(() => false);
    }
    expect(ok).toBe(true);
    const res = await fetch("http://127.0.0.1:18924/robots.txt", {
      headers: { "user-agent": "curl/8" },
    });
    expect(await res.text()).toContain("Upstream page /robots.txt");
    proc.kill();
  });
});

describe("config from env", () => {
  test("maps proxy and cookie variables", () => {
    const c = configFromEnv({
      BIND: ":8080",
      TARGET: " ",
      CAP_POLICY: "/data/policy.yaml",
      PUBLIC_URL: "https://auth.example.com",
      REDIRECT_DOMAINS: "example.com, *.example.com",
      COOKIE_DOMAIN: "example.com",
      COOKIE_EXPIRATION_TIME: "24h",
      COOKIE_PARTITIONED: "true",
      CAP_COOKIE_NAME: "my-pass",
      SERVE_ROBOTS_TXT: "true",
      CAP_GATE_SECRET: "ab",
      CAP_DIFFICULTY: "800000",
      BASE_PREFIX: "/app",
      CAP_TRUSTED_PROXIES: "none",
    });
    expect(c.bind).toBe(":8080");
    expect(c.target).toBe("");
    expect(c.gate).toMatchObject({
      policy: "/data/policy.yaml",
      publicUrl: "https://auth.example.com",
      redirectDomains: ["example.com", "*.example.com"],
      serveRobotsTxt: true,
      secret: "ab",
      difficulty: 800_000,
      basePrefix: "/app",
      trustedProxies: [],
      cookie: {
        domain: "example.com",
        ttl: 864e5,
        partitioned: true,
        name: "my-pass",
      },
    });
  });

  test("reads folded settings", () => {
    const sock = configFromEnv({ BIND: "unix:/run/gate.sock" });
    expect(sock.bind).toBe("/run/gate.sock");
    expect(sock.bindNetwork).toBe("unix");
    expect(configFromEnv({ BIND: ":80" }).bindNetwork).toBe("tcp");
    expect(
      configFromEnv({ CAP_TRUSTED_PROXIES: "none" }).gate.trustedProxies,
    ).toEqual([]);
    expect(configFromEnv({ COOKIE_DOMAIN: "auto" }).gate.cookie.domain).toBe(
      "auto",
    );
    expect(
      configFromEnv({ CAP_SITE_CSS: ".card{color:red}" }).gate.site.css,
    ).toBe(".card{color:red}");
  });

  test("maps Cap branding variables", () => {
    const c = configFromEnv({
      CAP_SITE_NAME: "Acme",
      CAP_SITE_ICON: "/logo.svg",
      CAP_SITE_BACKGROUND: "#101010",
      CAP_BYLINE: "none",
      CAP_ENDPOINT: "https://cap.example.com/key/",
      CAP_SECRET: "x",
    });
    expect(c.target).toBe("http://localhost:3923");
    expect(c.gate.site).toMatchObject({
      name: "Acme",
      icon: "/logo.svg",
      background: "#101010",
    });
    expect(c.gate.byline).toBe(false);
    expect(c.gate.capd).toEqual({
      endpoint: "https://cap.example.com/key/",
      secret: "x",
      events: true,
    });
  });
});
