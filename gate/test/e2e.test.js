import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { startServer } from "../src/server.js";
import { startUpstream } from "./fixtures/upstream.js";
import { UA } from "./helpers.js";

const shots = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(shots, { recursive: true });

let browser;
let upstream;
const servers = [];

const gateServer = async (gate) => {
  const s = await startServer({
    bind: "127.0.0.1:0",
    target: upstream.url,
    gate: { secret: "e2e-secret-0123456789abcdef-01234", ...gate },
  });
  servers.push(s);
  return `http://127.0.0.1:${s.server.address().port}`;
};

beforeAll(async () => {
  upstream = await startUpstream();
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  upstream.server.close();
});

const context = (opts = {}) => browser.newContext({ userAgent: UA, ...opts });

describe("in a real browser", () => {
  test("a visitor lands on the page, solves and reaches the app", async () => {
    const base = await gateServer({});
    const ctx = await context();
    const page = await ctx.newPage();
    const posts = [];
    page.on(
      "request",
      (r) => r.method() === "POST" && posts.push(new URL(r.url()).pathname),
    );
    const started = Date.now();
    await page.goto(`${base}/articles/42?ref=x`);
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.waitForSelector("#ok", { timeout: 20_000 });
    const elapsed = Date.now() - started;
    console.log(`solve and redirect took ${elapsed}ms`);
    expect(page.url()).toBe(`${base}/articles/42?ref=x`);
    expect(posts).toEqual(["/.cap/api/redeem"]);
    expect(errors.filter((e) => e.includes("invalid_expires"))).toEqual([]);
    expect(await page.textContent("#ok")).toContain("/articles/42?ref=x");
    const cookies = await ctx.cookies();
    expect(cookies.find((c) => c.name === "cap-gate")?.httpOnly).toBe(true);
    await page.goto(`${base}/second`);
    expect(await page.textContent("#ok")).toContain("/second");
    await ctx.close();
  }, 30_000);

  test("the preview reaches the solved state without errors", async () => {
    const base = await gateServer({});
    const ctx = await context();
    const page = await ctx.newPage();
    await page.goto(`${base}/.cap/preview`);
    await page.waitForFunction(
      () =>
        document
          .querySelector("cap-widget")
          .shadowRoot.querySelector(".captcha")?.dataset.state === "done",
      null,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(300);
    expect(
      await page.evaluate(
        () =>
          document
            .querySelector("cap-widget")
            .shadowRoot.querySelector(".captcha").dataset.state,
      ),
    ).toBe("done");
    await ctx.close();
  }, 20_000);

  test("the page loads nothing from third parties", async () => {
    const base = await gateServer({
      difficulty: 50_000_000,
    });
    const ctx = await context();
    const page = await ctx.newPage();
    const hosts = new Set();
    page.on("request", (r) => hosts.add(new URL(r.url()).host));
    await page.goto(`${base}/`);
    await page.waitForTimeout(1500);
    expect([...hosts].filter((h) => h && !h.startsWith("127.0.0.1"))).toEqual(
      [],
    );
    await ctx.close();
  }, 20_000);

  test("blocking automated browsers shows the error state", async () => {
    const base = await gateServer({ blockAutomatedBrowsers: true });
    const ctx = await context();
    const page = await ctx.newPage();
    const redeems = [];
    page.on(
      "response",
      (r) => r.url().endsWith("/.cap/api/redeem") && redeems.push(r.status()),
    );
    await page.goto(`${base}/`);
    await page.waitForSelector(".card.failed .again", {
      state: "visible",
      timeout: 15_000,
    });
    expect(page.url()).toBe(`${base}/`);
    expect(redeems.every((s) => s === 403)).toBe(true);
    expect(
      (await ctx.cookies()).find((c) => c.name === "cap-gate"),
    ).toBeUndefined();
    expect(await page.textContent(".notice b")).toBe(
      "We couldn’t check your browser",
    );
    expect(await page.textContent(".why")).toContain("extension");
    expect(await page.textContent(".more span")).toMatch(/^[0-9a-f]{16}$/);
    const before = redeems.length;
    await page.click(".again");
    expect(await page.getAttribute(".card", "class")).not.toContain("failed");
    await page.waitForSelector(".card.failed", { timeout: 15_000 });
    expect(redeems.length).toBeGreaterThan(before);
    await ctx.close();
  }, 40_000);

  test("the SHA-256 fallback solves when WebAssembly is missing", async () => {
    const base = await gateServer({ sha256Fallback: true });
    const ctx = await context();
    await ctx.addInitScript(() => {
      delete globalThis.WebAssembly;
    });
    const page = await ctx.newPage();
    const challenges = [];
    page.on(
      "request",
      (r) => r.url().includes("/api/challenge") && challenges.push(r.url()),
    );
    await page.goto(`${base}/fallback`);
    await page.waitForSelector("#ok", { timeout: 30_000 });
    expect(
      challenges.every((u) => /[?&](fallback=sha256|wasm=0)/.test(u)),
    ).toBe(true);
    expect(challenges.length).toBe(1);
    await ctx.close();
  }, 40_000);

  test("blocking agents still lets a plain visitor through", async () => {
    const base = await gateServer({ blockAgents: "identified" });
    const ctx = await context();
    const page = await ctx.newPage();
    await page.goto(`${base}/agents`);
    await page.waitForSelector("#ok", { timeout: 20_000 });
    await ctx.close();
  }, 30_000);

  test("a denied browser gets the deny card", async () => {
    const base = await gateServer({
      policy: {
        bots: [{ name: "no", path_regex: "^/secret", action: "DENY" }],
      },
    });
    const ctx = await context();
    const page = await ctx.newPage();
    const res = await page.goto(`${base}/secret`);
    expect(res.status()).toBe(403);
    expect(await page.textContent(".notice b")).toBe("Access denied");
    expect(await page.isVisible(".notice .why")).toBe(true);
    expect(await page.textContent(".more span")).toMatch(/^[0-9a-f]{16}$/);
    await ctx.close();
  });

  test("fits a 320px phone without scrolling sideways", async () => {
    const base = await gateServer({ difficulty: 50_000_000 });
    const ctx = await context({ viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/`);
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await ctx.close();
  });

  test("without JavaScript the page says to turn it on", async () => {
    const base = await gateServer({});
    const ctx = await context({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(`${base}/`);
    expect(await page.textContent("body")).toContain(
      "Turn on JavaScript to continue",
    );
    await ctx.close();
  });

  test("the byline follows the browser language", async () => {
    const base = await gateServer({ difficulty: 50_000_000 });
    const ctx = await context({ locale: "de-DE" });
    const page = await ctx.newPage();
    await page.goto(`${base}/`);
    expect(await page.textContent(".byline")).toContain(
      "Wir überprüfen kurz Ihren Browser.",
    );
    await ctx.close();
  });

  test("a broken favicon falls back to the letter tile", async () => {
    const base = await gateServer({
      difficulty: 50_000_000,
      site: { icon: "/missing.png" },
    });
    const ctx = await context();
    const page = await ctx.newPage();
    await page.goto(`${base}/`);
    await page.waitForTimeout(500);
    expect(await page.locator(".logo img").count()).toBe(0);
    expect((await page.textContent(".logo")).trim()).toBe("1");
    await ctx.close();
  });

  test("screenshots of every theme and size", async () => {
    const plain = await gateServer({ difficulty: 50_000_000 });
    const branded = await gateServer({
      difficulty: 50_000_000,
      site: {
        name: "Northwind",
        domain: "northwind.example",
        accent: "#0f766e",
        background: "#f6f3ee",
        icon: "/favicon.ico",
      },
    });
    const cases = [
      [
        "light-desktop",
        plain,
        { viewport: { width: 1280, height: 800 }, colorScheme: "light" },
      ],
      [
        "dark-desktop",
        plain,
        { viewport: { width: 1280, height: 800 }, colorScheme: "dark" },
      ],
      [
        "light-mobile",
        plain,
        {
          viewport: { width: 390, height: 844 },
          colorScheme: "light",
          isMobile: true,
          deviceScaleFactor: 2,
        },
      ],
      [
        "dark-mobile",
        plain,
        {
          viewport: { width: 390, height: 844 },
          colorScheme: "dark",
          isMobile: true,
          deviceScaleFactor: 2,
        },
      ],
      [
        "site-mode",
        branded,
        { viewport: { width: 1280, height: 800 }, colorScheme: "dark" },
      ],
    ];
    for (const [name, base, opts] of cases) {
      const ctx = await context(opts);
      const page = await ctx.newPage();
      await page.goto(`${base}/`);
      await page.waitForTimeout(1200);
      const box = await page.locator(".card").boundingBox();
      expect(box.width).toBeGreaterThan(250);
      const state = await page.evaluate(
        () =>
          document
            .querySelector("cap-widget")
            .shadowRoot.querySelector(".captcha")?.dataset.state,
      );
      expect(state).toBe("verifying");
      await page.screenshot({ path: `${shots}${name}.png` });
      await ctx.close();
    }
  }, 60_000);
});
