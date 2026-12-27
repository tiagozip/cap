import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { wasmBytes, widgetMin } from "./test-server.js";

const floating = fs.readFileSync(
  path.join(import.meta.dir, "../src/cap-floating.min.js"),
  "utf-8",
);
const script = (body) =>
  new Response(body, { headers: { "Content-Type": "application/javascript" } });
let browser;
let server;
let base;
let html = "";

const widget = (mode, attrs = "") =>
  `<cap-widget id="cap" data-cap-api-endpoint="/${mode}/" ${attrs}></cap-widget>`;

const open = async (body, options = {}) => {
  html = `<!doctype html><html lang="${options.lang ?? "en"}"><head><meta charset="utf-8"><script>window.CAP_CUSTOM_WASM_URL="/cap_wasm_bg.wasm"</script></head><body>${body}<script src="/widget.js"></script><script src="/floating.js"></script></body></html>`;
  const page = await browser.newPage({ locale: "en-US", ...options.context });
  await page.goto(base);
  await page.waitForFunction(() =>
    document.getElementById("cap")?.shadowRoot?.querySelector(".label"),
  );
  return page;
};

const inWidget = (page, selector, read) =>
  page.evaluate(
    ([s, body]) =>
      new Function("el", `return ${body}`)(
        document.getElementById("cap").shadowRoot.querySelector(s),
      ),
    [selector, read],
  );

const solve = async (page) => {
  await page.evaluate(() =>
    document
      .getElementById("cap")
      .solve()
      .catch(() => {}),
  );
  await page.waitForTimeout(700);
};

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/") {
        return new Response(html, { headers: { "Content-Type": "text/html" } });
      }
      if (pathname === "/widget.js") return script(widgetMin);
      if (pathname === "/floating.js") return script(floating);
      if (pathname === "/cap_wasm_bg.wasm") {
        return new Response(wasmBytes, {
          headers: { "Content-Type": "application/wasm" },
        });
      }
      if (pathname.endsWith("/challenge")) {
        return Response.json({
          challenge: { c: 1, s: 8, d: 1 },
          token: "t",
          expires: Date.now() + 600_000,
        });
      }
      if (pathname === "/ok/redeem") {
        return Response.json({
          success: true,
          token: "solved",
          expires: Date.now() + 600_000,
        });
      }
      if (pathname === "/blocked/redeem") {
        return Response.json(
          { success: false, error: "blocked", reason: "automation" },
          { status: 403 },
        );
      }
      return Response.json({ success: false, error: "no" }, { status: 403 });
    },
  });
  base = `http://127.0.0.1:${server.port}/`;
  browser = await chromium.launch({
    executablePath: process.env.CAP_TEST_BROWSER,
  });
});

afterAll(async () => {
  await browser?.close();
  server?.stop(true);
});

describe("widget accessibility", () => {
  test("checkValidity while typing keeps focus in the field", async () => {
    const page = await open(
      `<form id="f"><input id="name" required>${widget("ok", "required")}</form><script>document.getElementById("name").addEventListener("input", () => document.getElementById("f").checkValidity())</script>`,
    );
    await page.focus("#name");
    await page.keyboard.type("hello there", { delay: 10 });
    expect(await page.inputValue("#name")).toBe("hello there");
    expect(await page.evaluate(() => document.activeElement.id)).toBe("name");
    await page.close();
  }, 20_000);

  test("a blocked submit focuses the widget and describes why", async () => {
    const page = await open(
      `<form>${widget("ok", "required")}<button id="b">Send</button></form>`,
    );
    await page.focus("#b");
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => document.activeElement.id)).toBe("cap");
    expect(
      await inWidget(
        page,
        ".captcha-trigger",
        "el.getRootNode().getElementById(el.getAttribute('aria-describedby')).textContent",
      ),
    ).toBe("Please verify you're human");
    await page.close();
  }, 20_000);

  test("reportValidity without a press still reaches the widget", async () => {
    const page = await open(
      `<form id="f"><input id="name">${widget("ok", "required")}</form>`,
    );
    await page.focus("#name");
    await page.evaluate(() => document.getElementById("f").reportValidity());
    expect(await page.evaluate(() => document.activeElement.id)).toBe("cap");
    await page.close();
  }, 20_000);

  test("an earlier invalid field keeps the focus", async () => {
    const page = await open(
      `<form><input id="email" required>${widget("ok", "required")}<button id="b">Send</button></form>`,
    );
    await page.click("#b");
    expect(await page.evaluate(() => document.activeElement.id)).toBe("email");
    expect(await inWidget(page, ".cap-tip", "el.matches('.on')")).toBe(false);
    await page.close();
  }, 20_000);

  test("errors are announced with the visible reason", async () => {
    const page = await open(widget("failed"));
    await solve(page);
    expect(await inWidget(page, "[role=status]", "el.textContent")).toBe(
      "Something went wrong. Retry",
    );
    expect(
      await inWidget(page, ".captcha-trigger", "el.getAttribute('aria-label')"),
    ).toBeNull();
    await page.close();
  }, 20_000);

  test("custom screen reader labels still win", async () => {
    const page = await open(
      widget(
        "failed",
        'data-cap-i18n-verify-aria-label="Start check" data-cap-i18n-error-aria-label="Check failed"',
      ),
    );
    const name = () =>
      inWidget(page, ".captcha-trigger", "el.getAttribute('aria-label')");
    expect(await name()).toBe("Start check");
    await solve(page);
    expect(await name()).toBe("Check failed");
    expect(await inWidget(page, "[role=status]", "el.textContent")).toBe(
      "Check failed",
    );
    await page.close();
  }, 20_000);

  test("text carries the language it is written in", async () => {
    const page = await open(
      widget("blocked", 'data-cap-i18n-blocked-label="Zablokowane"'),
      { lang: "pl", context: { locale: "de" } },
    );
    expect(await inWidget(page, ".label.active", "el.lang")).toBe("de");
    await solve(page);
    expect(await inWidget(page, ".label.active", "el.lang")).toBe("pl");
    expect(await inWidget(page, ".cap-troubleshoot-link", "el.lang")).toBe(
      "de",
    );
    await page.close();
  }, 20_000);

  test("long labels wrap and narrow containers fit", async () => {
    const page = await open(
      `<div style="width:220px">${widget("ok", 'data-cap-i18n-initial-state="Please confirm that you are a real person before continuing"')}</div>`,
    );
    const fits = await page.evaluate(() => {
      const root = document.getElementById("cap").shadowRoot;
      const label = root.querySelector(".label").getBoundingClientRect();
      const box = root.querySelector(".captcha").getBoundingClientRect();
      return {
        width: box.width,
        inside: label.bottom <= box.bottom && label.right <= box.right,
      };
    });
    expect(fits).toEqual({ width: 220, inside: true });
    await page.close();
  }, 20_000);

  test("floating mode gives focus back to its button", async () => {
    const page = await open(
      `<div style="height:120px"></div>${widget("ok")}<button id="b" data-cap-floating="#cap">Send</button>`,
    );
    await page.focus("#b");
    await page.keyboard.press("Enter");
    await page.evaluate(() => document.getElementById("cap").focus());
    expect(await page.evaluate(() => document.activeElement.id)).toBe("cap");
    await page.waitForFunction(
      () => document.getElementById("cap").style.display === "none",
    );
    expect(await page.evaluate(() => document.activeElement.id)).toBe("b");
    await page.close();
  }, 20_000);

  test("forced colors keep the ring and the help button visible", async () => {
    const page = await open(widget("blocked"), {
      context: { forcedColors: "active", colorScheme: "dark" },
    });
    await solve(page);
    const colors = await page.evaluate(() => {
      const root = document.getElementById("cap").shadowRoot;
      const link = root.querySelector(".cap-troubleshoot-link");
      const ring = root.querySelector(".progress-ring-circle");
      return {
        ring: getComputedStyle(ring).stroke,
        icon: getComputedStyle(link, "::after").backgroundColor,
        border: getComputedStyle(link, "::before").borderTopWidth,
      };
    });
    expect(colors).toEqual({
      ring: "rgb(255, 255, 255)",
      icon: "rgb(255, 255, 0)",
      border: "1px",
    });
    await page.close();
  }, 20_000);
});
