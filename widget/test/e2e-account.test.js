import { afterAll, beforeAll, expect, test } from "bun:test";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {}

if (process.env.SKIP_E2E || !chromium) {
  test.skip("account e2e skipped", () => {});
} else {
  const { makeBaseHandler, setLocalWasmHtml } = await import(
    "./test-server.js"
  );
  const { generateChallenge, validateChallenge } = await import(
    "../../core/src/index.js"
  );

  const SECRET = "account-e2e-secret-32-bytes-padding!!!";
  const used = new Set();
  const consumeNonce = (sig) => {
    if (used.has(sig)) return false;
    used.add(sig);
    return true;
  };
  let redeems = [];
  let binds = 0;
  let acctFlag = false;
  let expireNext = 0;
  let server;
  let browser;
  let baseUrl;

  const base = makeBaseHandler({
    html: setLocalWasmHtml(`<!doctype html><html><head></head><body>
<form id="login"><input name="email" type="email" autocomplete="username"><cap-widget id="cap" data-cap-api-endpoint="/cap/"></cap-widget></form>
<div id="ok"></div><div id="err"></div>
<script src="/widget.js"></script>
<script>
const w = document.getElementById("cap");
w.addEventListener("solve", (e) => { document.getElementById("ok").textContent = e.detail.token; });
w.addEventListener("error", (e) => { document.getElementById("err").textContent = e.detail.message || "error"; });
</script></body></html>`),
    onChallenge: async () => ({
      ...(await generateChallenge(SECRET, {
        challengeCount: 2,
        challengeSize: 16,
        challengeDifficulty: 1,
      })),
      ...(acctFlag && { acct: true }),
    }),
    onRedeem: async (body) => {
      redeems.push(body);
      if (expireNext > 0) {
        expireNext--;
        return Response.json(
          { success: false, error: "Challenge expired", reason: "expired" },
          { status: 403 },
        );
      }
      const result = await validateChallenge(SECRET, body, { consumeNonce });
      if (!result.success)
        return Response.json({ success: false }, { status: 403 });
      return Response.json({
        success: true,
        token: `site:${crypto.randomUUID().slice(0, 8)}:secret`,
        expires: Date.now() + 600_000,
      });
    },
  });

  const handler = (req) => {
    if (new URL(req.url).pathname === "/cap/bind") binds++;
    return base(req);
  };

  beforeAll(async () => {
    server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler });
    baseUrl = `http://127.0.0.1:${server.port}`;
    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    server?.stop(true);
  });

  const solved = (page) =>
    page.waitForFunction(
      () => document.getElementById("ok").textContent,
      null,
      { timeout: 15_000 },
    );

  const solveTwice = (page) =>
    page.evaluate(async () => {
      const w = document.getElementById("cap");
      const first = (await w.solve()).token;
      w.reset();
      const second = (await w.solve()).token;
      return [first, second];
    });

  test("stores nothing in the browser and sends no browser ID", async () => {
    redeems = [];
    binds = 0;
    acctFlag = true;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await solveTwice(page);
      expect(redeems.length).toBeGreaterThan(1);
      expect(redeems.every((r) => r.device === undefined)).toBe(true);
      expect(await page.evaluate(() => localStorage.length)).toBe(0);
      expect(binds).toBe(0);
    } finally {
      await page.close();
      acctFlag = false;
    }
  }, 30_000);

  test("two solve() calls at once get the same token", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      const [a, b, c] = await page.evaluate(async () => {
        const w = document.getElementById("cap");
        const [first, second] = await Promise.all([w.solve(), w.solve()]);
        const third = await w.solve();
        return [first.token, second.token, third.token];
      });
      expect(a).toMatch(/^site:/);
      expect(b).toBe(a);
      expect(c).toBe(a);
    } finally {
      await page.close();
    }
  }, 30_000);

  test("solves a fresh challenge once when redeem says it expired", async () => {
    redeems = [];
    expireNext = 1;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      const token = await page.evaluate(
        async () => (await document.getElementById("cap").solve()).token,
      );
      expect(token).toMatch(/^site:/);
      expect(redeems.length).toBeGreaterThan(1);
      expect(new Set(redeems.map((r) => r.token)).size).toBe(redeems.length);
      expect(await page.textContent("#err")).toBe("");
    } finally {
      await page.close();
      expireNext = 0;
    }
  }, 30_000);

  test("surfaces the error when the retry expires too", async () => {
    redeems = [];
    expireNext = 99;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      const error = await page.evaluate(() =>
        document
          .getElementById("cap")
          .solve()
          .then(
            () => null,
            (e) => e.code,
          ),
      );
      expect(error).toBe("invalid_solution");
      expect(redeems).toHaveLength(2);
      expect(await page.textContent("#err")).not.toBe("");
    } finally {
      await page.close();
      expireNext = 0;
    }
  }, 30_000);

  test("the JavaScript API has no bind and solve() returns the token", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      const result = await page.evaluate(async () => {
        const cap = new window.Cap({ apiEndpoint: "/cap/" });
        const { token } = await cap.solve();
        return {
          token,
          same: token === cap.token,
          capBind: typeof cap.bind,
          widgetBind: typeof document.getElementById("cap").bind,
        };
      });
      expect(result.token).toMatch(/^site:/);
      expect(result.same).toBe(true);
      expect(result.capBind).toBe("undefined");
      expect(result.widgetBind).toBe("undefined");
    } finally {
      await page.close();
    }
  }, 30_000);
}
