import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import http from "node:http";
import { connect, createServer } from "node:net";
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

  test("keeps encoded slashes and dots intact upstream", async () => {
    const path = "/echo/group%2Ffile%2Etxt?q=x%2Fy";
    const res = await raw(`${base}${path}`, {
      headers: { "user-agent": "curl/8" },
    });
    expect(res.status).toBe(201);
    expect(JSON.parse(res.body).url).toBe(path);
  });

  test("refuses a raw path that servers read differently", async () => {
    const { port } = gate.server.address();
    const status = (path) =>
      new Promise((resolve, reject) => {
        const r = http.request(
          { host: "127.0.0.1", port, path, headers: { "user-agent": UA } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        r.on("error", reject);
        r.end();
      });
    for (const path of ["/plain//../login", "/a%2F..%2Fb", "/%2e%2e/login"])
      expect([path, await status(path)]).toEqual([path, 400]);
    for (const path of ["/plain", "/a//b", "/a/../plain"])
      expect(await status(path)).not.toBe(400);
  });

  test("a request with an impossible host doesn't take the server down", async () => {
    const own = await startServer({
      bind: "127.0.0.1:0",
      target: `http://127.0.0.1:${wsUpstream.port}`,
      gate: gateOptions,
    });
    const { port } = own.server.address();
    const send = (lines) =>
      new Promise((resolve) => {
        let reply = "";
        const socket = connect(port, "127.0.0.1", () =>
          socket.write(`${lines.join("\r\n")}\r\n\r\n`),
        );
        socket.on("data", (d) => {
          reply += d;
        });
        socket.on("close", () => resolve(reply));
        socket.on("error", () => resolve(reply));
      });
    const upgrade = [
      `User-Agent: ${UA}`,
      "Connection: Upgrade",
      "Upgrade: websocket",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version: 13",
    ];
    for (const host of ["a:99999", "[::zz]", "a b", "%"]) {
      expect(
        await send(["GET /ws HTTP/1.1", `Host: ${host}`, ...upgrade]),
      ).not.toContain(" 101 ");
      expect(
        await send(["GET / HTTP/1.1", `Host: ${host}`, "Connection: close"]),
      ).not.toContain(" 500 ");
    }
    const alive = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { "user-agent": UA, accept: "text/html" },
    });
    expect(alive.status).toBeLessThan(500);
    own.server.close();
  });

  test("a dropped connection on either side closes the other one", async () => {
    let streaming = 0;
    const flaky = createServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", (d) => {
        const path = `${d}`.split(" ")[1];
        if (path === "/cut") {
          socket.write(
            "HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npartial",
          );
          setTimeout(() => socket.destroy(), 30);
          return;
        }
        streaming++;
        socket.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n");
        const timer = setInterval(() => socket.write("2\r\nhi\r\n"), 10);
        socket.on("close", () => {
          streaming--;
          clearInterval(timer);
        });
      });
    });
    await new Promise((resolve) => flaky.listen(0, "127.0.0.1", resolve));
    const own = await startServer({
      bind: "127.0.0.1:0",
      target: `http://127.0.0.1:${flaky.address().port}`,
      gate: gateOptions,
    });
    const visit = (path, leaveAfter) =>
      new Promise((resolve) => {
        const socket = connect(own.server.address().port, "127.0.0.1", () =>
          socket.write(`GET ${path} HTTP/1.1\r\nHost: a\r\n\r\n`),
        );
        socket.on("data", () => {
          if (leaveAfter) setTimeout(() => socket.destroy(), leaveAfter);
        });
        socket.on("error", () => {});
        socket.on("close", resolve);
      });
    await visit("/cut");
    await visit("/stream", 50);
    for (let i = 0; i < 40 && streaming; i++) await Bun.sleep(25);
    expect(streaming).toBe(0);
    own.server.close();
    flaky.close();
  });

  test("large bodies arrive whole in both directions", async () => {
    const big = crypto.getRandomValues(new Uint8Array(65536));
    const body = Buffer.concat(Array.from({ length: 200 }, () => big));
    const echo = Bun.serve({
      port: 0,
      fetch: async (r) => new Response(await r.arrayBuffer()),
    });
    const own = await startServer({
      bind: "127.0.0.1:0",
      target: `http://127.0.0.1:${echo.port}`,
      gate: {
        ...gateOptions,
        policy: "bots:\n  - name: all\n    path_regex: .*\n    action: ALLOW\n",
      },
    });
    const res = await fetch(
      `http://127.0.0.1:${own.server.address().port}/up`,
      { method: "POST", body },
    );
    expect(Bun.hash(await res.arrayBuffer())).toBe(Bun.hash(body));
    own.server.close();
    echo.stop(true);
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

  test("--healthcheck reaches a Unix socket", async () => {
    const bind = join(tmpdir(), `cap-gate-health-${process.pid}.sock`);
    const s = await startServer({
      bind,
      bindNetwork: "unix",
      socketMode: "0700",
      target: "",
      gate: gateOptions,
    });
    const run = () =>
      Bun.spawn(["bun", "src/cli.js", "--healthcheck"], {
        env: { ...process.env, BIND: `unix:${bind}` },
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

test("one reverse proxy verifies each hostname against its configured capd key", async () => {
  const keys = {
    "shop.test": { siteKey: "store", secret: "store-secret" },
    "forum.test": { siteKey: "forum", secret: "forum-secret" },
  };
  const capd = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { secret, response } = await request.json();
      const site = keys[response];
      return Response.json({
        success:
          site?.secret === secret &&
          new URL(request.url).pathname === `/cap/${site.siteKey}/siteverify`,
      });
    },
  });
  const file = join(tmpdir(), `cap-gate-sites-${crypto.randomUUID()}.json`);
  await Bun.write(file, JSON.stringify(keys));
  try {
    const proxy = await startServer(
      configFromEnv({
        BIND: "127.0.0.1:0",
        TARGET: upstream.url,
        CAP_ENDPOINT: `http://127.0.0.1:${capd.port}/cap/`,
        CAP_SITES_FILE: file,
        CAP_GATE_SECRET: gateOptions.secret,
        CAP_GATE_EVENTS: "false",
        CAP_FEED_URL: "off",
        CAP_TRUSTED_PROXIES: "none",
      }),
    );
    try {
      const url = `http://127.0.0.1:${proxy.server.address().port}`;
      const redeem = (host, token) =>
        raw(`${url}/.cap/pass`, {
          method: "POST",
          headers: { host },
          body: JSON.stringify({ token }),
        });
      const [shop, forum] = await Promise.all(
        Object.keys(keys).map((host) => redeem(host, host)),
      );
      expect(shop.status).toBe(200);
      expect(forum.status).toBe(200);
      expect((await redeem("shop.test", "forum.test")).status).toBe(403);
      const cookie = shop.headers["set-cookie"][0].split(";")[0];
      const before = upstream.seen.length;
      const other = await raw(url, {
        headers: {
          host: "forum.test",
          cookie,
          "x-forwarded-host": "shop.test",
        },
      });
      expect(other.body).toContain(`/cap/forum/`);
      expect(upstream.seen.length).toBe(before);
      await raw(url, { headers: { host: "shop.test", cookie } });
      expect(upstream.seen.length).toBe(before + 1);
    } finally {
      await proxy.close();
    }
  } finally {
    capd.stop(true);
    await Bun.file(file).delete();
  }
});
