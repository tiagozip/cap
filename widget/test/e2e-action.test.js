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

  test("solve takes an action and only reuses a token solved for the same one", async () => {
    const page = await browser.newPage();
    await page.goto(baseUrl);
    const tokens = await page.evaluate(async () => {
      const cap = new Cap({ apiEndpoint: "/cap/", action: "login" });
      const a = (await cap.solve()).token;
      const b = (await cap.solve({ action: "login" })).token;
      const c = (await cap.solve({ action: "signup" })).token;
      const d = (await cap.solve()).token;
      const e = (await cap.solve({ action: "" })).token;
      return { a, b, c, d, e };
    });
    expect(tokens.a).toBeTruthy();
    expect(tokens.b).toBe(tokens.a);
    expect(tokens.c).not.toBe(tokens.a);
    expect(tokens.d).toBe(tokens.c);
    expect(tokens.e).not.toBe(tokens.c);
    expect(actions).toEqual([
      "login",
      "signup",
      null,
    ]);
    await page.close();
  }, 30_000);
}
