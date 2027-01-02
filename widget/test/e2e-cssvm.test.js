import { expect, test } from "bun:test";
import {
  clientCssProgram,
  evaluateCssProgram,
  makeCssProgram,
} from "../../core/src/cssvm.js";

const programs = Array.from({ length: 200 }, (_, i) =>
  makeCssProgram((i + 1) * 7919),
);
for (const n of [0, 1, 0x7fffff, 0x800000, 0x800001, 0xffffff]) {
  programs.push({ registers: [n & 255, (n >> 8) & 255, n >> 16], code: [] });
}

if (!process.env.SKIP_E2E) {
  const { chromium, firefox } = await import("playwright");
  for (const engine of [chromium, firefox]) {
    test(`${engine.name()} preserves all 24 CSS result bits`, async () => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        const calls = programs.map((p) => `(${clientCssProgram(p)})()`);
        const results = await page.evaluate(`[${calls.join(",")}]`);
        expect(results).toEqual(programs.map(evaluateCssProgram));
        expect(await page.locator("body > div").count()).toBe(0);
      } finally {
        await browser.close();
      }
    }, 30_000);
  }
}
