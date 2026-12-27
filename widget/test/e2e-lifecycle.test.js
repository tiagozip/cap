import { afterAll, beforeAll, expect, test } from "bun:test";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {}

if (process.env.SKIP_E2E || !chromium) {
  test.skip("lifecycle e2e skipped", () => {});
} else {
  const { makeBaseHandler, setLocalWasmHtml } = await import(
    "./test-server.js"
  );
  const { generateChallenge, validateChallenge } = await import(
    "../../core/src/index.js"
  );

  const SECRET = "lifecycle-e2e-secret-32-bytes-padding!!!!";
  let server;
  let browser;
  let baseUrl;
  let challenges = [];
  let redeemDelay = 0;

  const base = makeBaseHandler({
    html: setLocalWasmHtml(`<!doctype html><html><head></head><body>
<script src="/widget.js"></script></body></html>`),
    onChallenge: () =>
      generateChallenge(SECRET, {
        challengeCount: 2,
        challengeSize: 16,
        challengeDifficulty: 1,
      }),
    onRedeem: async (body) => {
      await Bun.sleep(redeemDelay);
      return Response.json(await validateChallenge(SECRET, body));
    },
  });

  const open = async (setup) => {
    const page = await browser.newPage();
    if (setup) await setup(page);
    await page.goto(baseUrl);
    challenges = [];
    return page;
  };

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (req) => {
        const url = new URL(req.url);
        if (url.pathname === "/cap/challenge")
          challenges.push(url.searchParams.get("action"));
        if (url.pathname === "/floating.js")
          return new Response(
            Bun.file(
              new URL("../src/cap-floating.min.js", import.meta.url).pathname,
            ),
          );
        const res = await base(req);
        if (url.pathname === "/" && url.searchParams.has("csp"))
          res.headers.set(
            "content-security-policy",
            "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:",
          );
        return res;
      },
    });
    baseUrl = `http://127.0.0.1:${server.port}/`;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser?.close();
    server?.stop(true);
  });

  test("reset() in a solve listener leaves no token behind", async () => {
    const page = await open();
    const r = await page.evaluate(async () => {
      const cap = new Cap({ apiEndpoint: "/cap/" });
      let inside;
      cap.addEventListener("solve", () => {
        inside ??= cap.token;
        cap.reset();
      });
      const first = (await cap.solve()).token;
      const after = cap.token;
      const second = (await cap.solve()).token;
      return {
        first,
        inside,
        after,
        second,
        label: cap.widget.shadowRoot
          .querySelector(".label.active").textContent,
      };
    });
    expect(r.first).toBeTruthy();
    expect(r.inside).toBe(r.first);
    expect(r.after).toBeNull();
    expect(r.second).toBeTruthy();
    expect(r.second).not.toBe(r.first);
    expect(r.label).toBe("Verify you're human");
    await page.close();
  }, 20_000);

  test("reset() cancels a solve that is still running", async () => {
    redeemDelay = 600;
    const page = await open();
    const r = await page.evaluate(async () => {
      const cap = new Cap({ apiEndpoint: "/cap/" });
      const solved = [];
      cap.addEventListener("solve", (e) => solved.push(e.detail.token));
      const errors = [];
      cap.addEventListener("error", (e) => errors.push(e.detail.code));
      const pending = cap.solve({ action: "signup" }).then(
        () => "resolved",
        () => "rejected",
      );
      await new Promise((done) => setTimeout(done, 300));
      cap.reset();
      const next = (await cap.solve()).token;
      const outcome = await pending;
      await new Promise((done) => setTimeout(done, 800));
      return { solved, errors, next, outcome, token: cap.token };
    });
    redeemDelay = 0;
    expect(r.outcome).toBe("rejected");
    expect(r.errors).toEqual([]);
    expect(r.solved).toEqual([r.next]);
    expect(r.token).toBe(r.next);
    expect(challenges).toEqual(["signup", null]);
    await page.close();
  }, 20_000);

  for (const hours of [-30, 3, 30])
    test(`a clock that is ${hours} hours off still verifies`, async () => {
      const page = await open((p) =>
        p.addInitScript((offset) => {
          const real = Date.now.bind(Date);
          Date.now = () => real() + offset;
        }, hours * 3_600_000),
      );
      const r = await page.evaluate(async () => {
        const cap = new Cap({ apiEndpoint: "/cap/" });
        const errors = [];
        cap.addEventListener("error", (e) => errors.push(e.detail.code));
        const first = (await cap.solve()).token;
        const second = (await cap.solve()).token;
        return { first, second, errors };
      });
      expect(r.errors).toEqual([]);
      expect(r.first).toBeTruthy();
      expect(r.second).toBe(r.first);
      await page.close();
    }, 20_000);

  test("moving the element keeps named callbacks and clears the old state", async () => {
    const page = await open();
    const r = await page.evaluate(async () => {
      window.calls = 0;
      window.solved = () => window.calls++;
      const widget = document.createElement("cap-widget");
      widget.setAttribute("data-cap-api-endpoint", "/cap/");
      widget.setAttribute("onsolve", "solved");
      document.body.append(widget);
      await widget.solve();
      const box = document.createElement("div");
      document.body.append(box);
      box.append(widget);
      const state = widget.shadowRoot
        .querySelector(".captcha")
        .getAttribute("data-state");
      await widget.solve();
      return { state, calls: window.calls };
    });
    expect(r.state || "").toBe("");
    expect(r.calls).toBe(2);
    await page.close();
  }, 20_000);

  test("a new data-cap-action gets its own token", async () => {
    const page = await open();
    const r = await page.evaluate(async () => {
      const cap = new Cap({ apiEndpoint: "/cap/", action: "login" });
      const a = (await cap.solve()).token;
      cap.widget.setAttribute("data-cap-action", "signup");
      const b = (await cap.solve()).token;
      const c = (await cap.solve({ action: "signup" })).token;
      return { a, b, c };
    });
    expect(r.b).not.toBe(r.a);
    expect(r.c).toBe(r.b);
    expect(challenges).toEqual(["login", "signup"]);
    await page.close();
  }, 20_000);

  test("a required widget becomes valid when a CSP blocks inline handlers", async () => {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}?csp`);
    const r = await page.evaluate(async () => {
      window.solved = () => {
        window.called = true;
      };
      const form = document.createElement("form");
      const widget = document.createElement("cap-widget");
      widget.setAttribute("data-cap-api-endpoint", "/cap/");
      widget.setAttribute("required", "");
      widget.setAttribute("onsolve", "solved");
      form.append(widget);
      document.body.append(form);
      const before = form.checkValidity();
      await widget.solve();
      return { before, after: form.checkValidity(), called: window.called };
    });
    expect(r).toEqual({ before: false, after: true, called: true });
    await page.close();
  }, 20_000);

  test("a floating button works again on the second click", async () => {
    const page = await open();
    const r = await page.evaluate(async () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<cap-widget id="w" data-cap-api-endpoint="/cap/"></cap-widget>
         <button data-cap-floating="#w">send</button>
         <button data-cap-floating="#w">save</button>`,
      );
      const tokens = [];
      const [send, save] = document.querySelectorAll("button");
      for (const b of [send, save])
        b.addEventListener("click", () =>
          tokens.push(b.getAttribute("data-cap-token")),
        );
      const script = document.createElement("script");
      script.src = "/floating.js";
      await new Promise((done) => {
        script.onload = done;
        document.head.append(script);
      });
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      for (const b of [send, send, save]) {
        const before = tokens.length;
        b.click();
        for (let i = 0; i < 30 && tokens.length === before; i++)
          await wait(100);
        await wait(400);
      }
      return { tokens };
    });
    expect(r.tokens.length).toBe(3);
    expect(new Set(r.tokens).size).toBe(3);
    await page.close();
  }, 20_000);

  test("clicking a floating button again before it goes through sends one token", async () => {
    const page = await open();
    const r = await page.evaluate(async () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<cap-widget id="w" data-cap-api-endpoint="/cap/"></cap-widget>
         <button data-cap-floating="#w">send</button>`,
      );
      const widget = document.querySelector("#w");
      const button = document.querySelector("button");
      const fields = [];
      button.addEventListener("click", () =>
        fields.push(widget.querySelector("input").value),
      );
      const script = document.createElement("script");
      script.src = "/floating.js";
      await new Promise((done) => {
        script.onload = done;
        document.head.append(script);
      });
      const solved = new Promise((done) =>
        widget.addEventListener("solve", (e) => done(e.detail.token)),
      );
      button.click();
      const token = await solved;
      await new Promise((done) => setTimeout(done, 200));
      button.click();
      await new Promise((done) => setTimeout(done, 1200));
      return { token, fields };
    });
    expect(r.fields).toEqual([r.token]);
    await page.close();
  }, 20_000);

  test("a token that ran out while the computer slept is cleared", async () => {
    const page = await open((p) => p.clock.install());
    await page.evaluate(async () => {
      window.cap = new Cap({ apiEndpoint: "/cap/" });
      await window.cap.solve();
    });
    expect(await page.evaluate(() => window.cap.token)).toBeTruthy();
    await page.clock.setSystemTime(Date.now() + 25 * 3_600_000);
    await page.clock.fastForward(31_000);
    expect(await page.evaluate(() => window.cap.token)).toBeNull();
    await page.close();
  }, 20_000);

  for (const [name, answer, code, message] of [
    [
      "a rate limit",
      { status: 429, json: { error: "Slow down" } },
      "network_error",
      "Slow down",
    ],
    [
      "a page instead of JSON",
      { status: 200, body: "<h1>hi</h1>" },
      "challenge_parse_error",
      "Failed to parse challenge response from server",
    ],
  ])
    test(`a click right after the first input reports ${name}`, async () => {
      const page = await open();
      let calls = 0;
      await page.route("**/cap/challenge", (route) => {
        calls++;
        return route.fulfill(answer);
      });
      await page.evaluate(() => {
        document.body.insertAdjacentHTML(
          "beforeend",
          '<cap-widget id="w" data-cap-api-endpoint="/cap/"></cap-widget>',
        );
        window.seen = [];
        document
          .querySelector("#w")
          .addEventListener("error", (e) =>
            window.seen.push([e.detail.code, e.detail.message]),
          );
      });
      await page.mouse.move(200, 200);
      await page.mouse.move(220, 220);
      const rejected = await page.evaluate(() =>
        document
          .querySelector("#w")
          .solve()
          .then(
            () => null,
            (e) => [e.code, e.message],
          ),
      );
      expect(calls).toBeGreaterThan(1);
      expect(rejected).toEqual([code, message]);
      expect(await page.evaluate(() => window.seen)).toEqual([[code, message]]);
      await page.close();
    }, 20_000);

  for (const [name, css] of [
    ["a body margin", "body{margin:40px}"],
    [
      "a positioned body with a border",
      "body{margin:40px;position:relative;border:10px solid}",
    ],
    [
      "a scrolled page",
      "body{margin:40px;height:3000px}button{margin-top:900px}",
    ],
  ])
    test(`the floating widget sits next to its button with ${name}`, async () => {
      const page = await open();
      const r = await page.evaluate(async (style) => {
        document.head.insertAdjacentHTML(
          "beforeend",
          `<style>${style}</style>`,
        );
        document.body.insertAdjacentHTML(
          "beforeend",
          `<cap-widget id="w" data-cap-api-endpoint="/cap/"></cap-widget>
         <button data-cap-floating="#w" data-cap-floating-position="bottom" style="margin-left:300px">send</button>`,
        );
        const script = document.createElement("script");
        script.src = "/floating.js";
        await new Promise((done) => {
          script.onload = done;
          document.head.append(script);
        });
        const widget = document.querySelector("#w");
        const button = document.querySelector("button");
        button.scrollIntoView({ block: "center" });
        button.click();
        await new Promise((done) => setTimeout(done, 350));
        const b = button.getBoundingClientRect();
        const w = widget.getBoundingClientRect();
        return {
          gap: w.top - b.bottom,
          off: w.left + w.width / 2 - (b.left + b.width / 2),
        };
      }, css);
      expect(Math.abs(r.gap - 8)).toBeLessThan(1);
      expect(Math.abs(r.off)).toBeLessThan(1);
      await page.close();
    }, 20_000);

  test("CAP_DONT_SKIP_REDEFINE defines the element, and again if asked", async () => {
    const page = await open((p) =>
      p.addInitScript(() => {
        window.CAP_DONT_SKIP_REDEFINE = true;
        window.defined = 0;
        const define = customElements.define.bind(customElements);
        customElements.define = (...args) => {
          window.defined++;
          define(...args);
        };
      }),
    );
    const r = await page.evaluate(async () => {
      const load = () =>
        new Promise((done) => {
          const script = document.createElement("script");
          script.src = "/widget.js";
          script.onload = done;
          document.head.append(script);
        });
      const first = window.defined;
      await load();
      const forced = window.defined;
      window.CAP_DONT_SKIP_REDEFINE = false;
      await load();
      const token = (await new Cap({ apiEndpoint: "/cap/" }).solve()).token;
      return { first, forced, skipped: window.defined, token: !!token };
    });
    expect(r).toEqual({ first: 1, forced: 2, skipped: 2, token: true });
    await page.close();
  }, 20_000);
}
