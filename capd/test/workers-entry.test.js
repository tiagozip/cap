import { beforeEach, expect, mock, test } from "bun:test";

if (!process.env.CAP_WORKERD_CHILD) {
  test("Workers entry under the workerd condition", async () => {
    const child = Bun.spawn(
      [process.execPath, "test", "--conditions=workerd", import.meta.path],
      {
        cwd: `${import.meta.dir}/..`,
        env: { ...process.env, CAP_WORKERD_CHILD: "1" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [code, out, err] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    if (code !== 0) console.error(out, err);
    expect(code).toBe(0);
  });
} else {
  const calls = { startup: 0, reload: 0, handled: 0 };
  let startupGate = Promise.resolve();
  let startupFails = false;
  const limited = [];
  const src = (path) => `${import.meta.dir}/../src/${path}`;

  mock.module("cloudflare:workers", () => ({ env: {}, waitUntil: () => {} }));
  mock.module("capjs-core", () => ({ setHashwxModule: () => {} }));
  mock.module("capjs-core/hashwx.wasm", () => ({ default: {} }));
  mock.module("elysia/adapter/cloudflare-worker", () => ({
    CloudflareAdapter: {},
  }));
  mock.module(src("app.js"), () => ({
    createApp: () => ({
      compile: () => ({
        fetch: async (req) => {
          calls.handled++;
          calls.contentType = req.headers.get("content-type");
          return new Response("ok");
        },
      }),
    }),
    startup: async () => {
      calls.startup++;
      await startupGate;
      if (startupFails) throw new Error("startup failed");
    },
    loadSettingsCaches: async () => {
      calls.reload++;
    },
  }));
  mock.module(src("assets.js"), () => ({ refreshAssets: async () => {} }));
  mock.module(src("events/index.js"), () => ({ pruneEvents: async () => {} }));
  mock.module(src("policy/feeds.js"), () => ({ runDueFeeds: async () => {} }));
  mock.module(src("account/clusters.js"), () => ({
    sweepClusters: async () => {},
  }));
  mock.module(src("update-check.js"), () => ({
    sendUpdateCheck: async () => {},
    sendPendingErrors: async () => {},
  }));

  const { setHeaders } = await import("../src/settings-cache.js");
  const { getClientIp, requestContext } = await import(
    "../src/events/context.js"
  );
  const load = async () =>
    (await import(`../src/workers/index.js?${Math.random()}`)).default;

  const env = {
    EDGE_LIMIT: {
      limit: async ({ key }) => {
        limited.push(["edge", key]);
        return { success: true };
      },
    },
  };
  const ctx = () => {
    const pending = [];
    return { pending, waitUntil: (p) => pending.push(p) };
  };
  const request = (path, headers = {}) =>
    new Request(`https://cap.example${path}`, {
      headers: { "cf-connecting-ip": "203.0.113.7", ...headers },
    });

  const realNow = Date.now;
  beforeEach(() => {
    calls.startup = 0;
    calls.reload = 0;
    calls.handled = 0;
    limited.length = 0;
    startupGate = Promise.resolve();
    startupFails = false;
    Date.now = realNow;
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
  });

  test("concurrent cold requests share one startup", async () => {
    const worker = await load();
    let open;
    startupGate = new Promise((resolve) => {
      open = resolve;
    });
    const responses = Array.from({ length: 5 }, () =>
      worker.fetch(request("/health"), env, ctx()),
    );
    await Bun.sleep(5);
    expect(calls.handled).toBe(0);
    open();
    expect((await Promise.all(responses)).map((r) => r.status)).toEqual([
      200, 200, 200, 200, 200,
    ]);
    expect(calls.startup).toBe(1);
    await worker.fetch(request("/health"), env, ctx());
    expect(calls.startup).toBe(1);
  });

  test("a DELETE without a body isn't parsed as JSON", async () => {
    const worker = await load();
    const send = (method, body) =>
      worker.fetch(
        new Request("https://cap.example/server/keys/a/strict", {
          method,
          body,
          headers: { "content-type": "application/json" },
        }),
        env,
        ctx(),
      );
    await send("DELETE");
    expect(calls.contentType).toBe(null);
    await send("DELETE", "{}");
    expect(calls.contentType).toBe("application/json");
    await send("PUT", "{}");
    expect(calls.contentType).toBe("application/json");
  });

  test("a failed startup is retried by the next request", async () => {
    const worker = await load();
    startupFails = true;
    await expect(
      worker.fetch(request("/health"), env, ctx()),
    ).rejects.toThrow();
    expect(calls.handled).toBe(0);
    startupFails = false;
    expect((await worker.fetch(request("/health"), env, ctx())).status).toBe(
      200,
    );
    expect(calls.startup).toBe(2);
  });

  test("the cron run and a request share one startup", async () => {
    const worker = await load();
    const cron = ctx();
    await worker.scheduled({}, env, cron);
    await worker.fetch(request("/health"), env, ctx());
    await Promise.all(cron.pending);
    expect(calls.startup).toBe(1);
  });

  test("settings reload in the background until they are 60 s old", async () => {
    const worker = await load();
    await worker.fetch(request("/health"), env, ctx());
    const start = realNow();

    Date.now = () => start + 5_000;
    const fresh = ctx();
    await worker.fetch(request("/health"), env, fresh);
    expect(calls.reload).toBe(0);
    expect(fresh.pending.length).toBe(0);

    Date.now = () => start + 20_000;
    const background = ctx();
    await worker.fetch(request("/health"), env, background);
    expect(calls.reload).toBe(1);
    expect(background.pending.length).toBe(1);

    Date.now = () => start + 120_000;
    const stale = ctx();
    await worker.fetch(request("/health"), env, stale);
    expect(calls.reload).toBe(2);
    expect(stale.pending.length).toBe(0);

    const after = ctx();
    await worker.fetch(request("/health"), env, after);
    expect(calls.reload).toBe(2);
  });

  test("cross-zone Worker subrequests get a bucket per calling zone", async () => {
    const worker = await load();
    const shared = { "cf-connecting-ip": "2a06:98c0:3600::103" };
    await worker.fetch(
      request("/key/challenge", { ...shared, "cf-worker": "a.example" }),
      env,
      ctx(),
    );
    await worker.fetch(
      request("/key/challenge", { ...shared, "cf-worker": "b.example" }),
      env,
      ctx(),
    );
    await worker.fetch(request("/key/challenge", shared), env, ctx());
    await worker.fetch(
      request("/key/challenge", { "cf-worker": "spoofed.example" }),
      env,
      ctx(),
    );
    await worker.fetch(request("/key/siteverify", shared), env, ctx());
    expect(limited).toEqual([
      ["edge", "2a06:98c0:3600:0::/64|a.example"],
      ["edge", "2a06:98c0:3600:0::/64|b.example"],
      ["edge", "2a06:98c0:3600:0::/64"],
      ["edge", "203.0.113.7"],
    ]);
  });

  test("saved proxy headers are ignored on Workers", async () => {
    setHeaders({
      ipHeader: "x-forwarded-for",
      countryHeader: "x-country",
      asnHeader: "x-asn",
    });
    const spoofed = request("/key/challenge", {
      "x-forwarded-for": "198.51.100.9",
      "x-country": "ZZ",
      "x-asn": "AS64500",
    });
    Object.defineProperty(spoofed, "cf", {
      value: { country: "PT", asn: 13335, asOrganization: "Cloudflare" },
    });
    expect(getClientIp(spoofed)).toBe("203.0.113.7");
    const context = await requestContext(spoofed);
    expect(context.ip).toBe("203.0.113.7");
    expect(context.country).toBe("PT");
    expect(context.asn).toBe(13335);
  });
}
