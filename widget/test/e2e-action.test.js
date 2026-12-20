import { afterAll, beforeAll, expect, test } from "bun:test";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {}

if (process.env.SKIP_E2E || !chromium) {
  test.skip("action e2e skipped", () => {});
} else {
  const { makeBaseHandler, setLocalWasmHtml } = await import(
    "./test-server.js"
  );
  const { generateChallenge, validateChallenge } = await import(
    "../../core/src/index.js"
  );

  const SECRET = "action-e2e-secret-32-bytes-padding!!!!";
  const actions = [];
  let server;
  let browser;
  let baseUrl;

  const base = makeBaseHandler({
    html: setLocalWasmHtml(`<!doctype html><html><head></head><body>
<script src="/widget.js"></script></body></html>`),
    onChallenge: () =>
      generateChallenge(SECRET, {
        challengeCount: 2,
        challengeSize: 16,
        challengeDifficulty: 1,
      }),
    onRedeem: async (body) =>
      Response.json(await validateChallenge(SECRET, body)),
  });

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (req) => {
        const url = new URL(req.url);
        if (url.pathname === "/cap/challenge")
          actions.push(url.searchParams.get("action"));
        return base(req);
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}/`;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser?.close();
    server?.stop(true);
  });

  test("an action passed to solve applies to that call only", async () => {
    const page = await browser.newPage();
    await page.goto(baseUrl);
    const r = await page.evaluate(async () => {
      const cap = new Cap({ apiEndpoint: "/cap/", action: "login" });
      const a = (await cap.solve()).token;
      const b = (await cap.solve({ action: "login" })).token;
      const c = (await cap.solve({ action: "signup" })).token;
      const d = (await cap.solve()).token;
      const e = (await cap.solve()).token;
      const f = (await cap.solve({ action: "" })).token;
      const attr = cap.widget.getAttribute("data-cap-action");
      const bare = new Cap({ apiEndpoint: "/cap/" });
      await bare.solve({ action: "login" });
      await bare.solve();
      return {
        a,
        b,
        c,
        d,
        e,
        f,
        attr,
        bareAttr: bare.widget.getAttribute("data-cap-action"),
      };
    });
    expect(r.a).toBeTruthy();
    expect(r.b).toBe(r.a);
    expect(r.c).not.toBe(r.a);
    expect(r.d).not.toBe(r.c);
    expect(r.e).toBe(r.d);
    expect(r.f).not.toBe(r.d);
    expect(r.attr).toBe("login");
    expect(r.bareAttr).toBeNull();
    expect(actions).toEqual(["login", "signup", "login", null, "login", null]);
    await page.close();
  }, 30_000);

  test("prefetches after a solve call use the default action", async () => {
    actions.length = 0;
    const page = await browser.newPage();
    await page.goto(baseUrl);
    await page.evaluate(async () => {
      const el = document.createElement("cap-widget");
      el.setAttribute("data-cap-api-endpoint", "/cap/");
      el.setAttribute("data-cap-action", "login");
      document.body.append(el);
      await new Promise((r) => setTimeout(r, 300));
      await el.solve({ action: "signup" });
      el.reset();
    });
    const before = actions.length;
    await page.mouse.move(40, 40);
    await page.mouse.move(80, 90);
    await new Promise((r) => setTimeout(r, 500));
    expect(actions.slice(0, before)).toContain("signup");
    expect(actions.length).toBeGreaterThan(before);
    expect(actions.slice(before).every((a) => a === "login")).toBe(true);
    await page.close();
  }, 30_000);

  test("a prefetch on returning to the tab ignores the last solve call's action", async () => {
    actions.length = 0;
    const page = await browser.newPage();
    try {
      await page.clock.install();
      await page.goto(baseUrl);
      await page.evaluate(() => {
        const el = document.createElement("cap-widget");
        el.id = "cap";
        el.setAttribute("data-cap-api-endpoint", "/cap/");
        el.setAttribute("data-cap-action", "login");
        document.body.append(el);
      });
      const until = Date.now() + 5_000;
      while (!actions.length && Date.now() < until) await Bun.sleep(50);
      expect(actions).toEqual(["login"]);
      await page.evaluate(() =>
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => true,
        }),
      );
      await page.clock.fastForward(520_000);
      await Bun.sleep(200);
      expect(actions).toEqual(["login"]);
      const token = await page.evaluate(
        async () =>
          (await document.getElementById("cap").solve({ action: "signup" }))
            .token,
      );
      expect(token).toBeTruthy();
      expect(actions).toEqual(["login", "signup"]);
      await page.evaluate(() => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => false,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const later = Date.now() + 2_000;
      while (actions.length < 3 && Date.now() < later) await Bun.sleep(50);
      expect(actions).toEqual(["login", "signup", "login"]);
    } finally {
      await page.close();
    }
  }, 30_000);
}
