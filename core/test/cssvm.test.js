import { expect, test } from "bun:test";
import {
  clientCssProgram,
  evaluateCssProgram,
  makeCssProgram,
} from "../src/cssvm.js";
import { detectAutomation } from "../src/detect.js";
import {
  generateInstrumentation,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import { layoutSlots, packLayout, unpackLayout } from "../src/seal.js";
import { boundPayload } from "./helpers.js";

test("CSS instructions rotate and wrap byte registers", () => {
  expect(evaluateCssProgram({ registers: [1, 3, 7], code: [0] })).toBe(
    0xfe0703,
  );
  expect(evaluateCssProgram({ registers: [255, 3, 7], code: [129] })).toBe(
    0x040703,
  );
});

test("CSS steps never take mod() of a negative number", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { registers, code } = makeCssProgram(seed);
    const source = clientCssProgram({ registers, code });
    const values = [...registers];
    for (const i of code.keys()) {
      const [, expr] = source.match(
        new RegExp(`--r${i + 3}:mod\\((.*?),256\\)`),
      );
      const before = Function(
        "r",
        `return ${expr.replace(/var\(--r(\d+)\)/g, "r[$1]")}`,
      )(values);
      expect(before).toBeGreaterThanOrEqual(0);
      values.push(before % 256);
    }
    const [a, b, c] = values.slice(-3);
    expect(a + 256 * b + 65536 * c).toBe(
      evaluateCssProgram({ registers, code }),
    );
  }
});

test("CSS answers are checked against the issued program", async () => {
  const meta = await generateInstrumentation();
  const program = makeCssProgram(meta.binding.css);
  const answer = evaluateCssProgram(program);
  const verify = (css) =>
    verifyInstrumentationResult(
      meta,
      boundPayload(meta, { p: { ua: "Mozilla/5.0", css } }),
    );
  const flag = "css_program_mismatch";
  expect(verify(answer).riskFlags).not.toContain(flag);
  for (const value of [undefined, -1, answer + 1, String(answer)]) {
    const verdict = verify(value);
    expect(verdict.riskFlags).toContain(flag);
    expect(verdict.blockedBy).toContain(flag);
  }
  const run = Function(
    "document",
    "getComputedStyle",
    "CSS",
    `return (${clientCssProgram(program)})()`,
  );
  expect(run()).toBe(-1);
  const unsupported = run({}, () => {}, { supports: () => false });
  expect(unsupported).toBeNull();
  expect(verify(unsupported).riskFlags).toContain(flag);
  expect(detectAutomation({}).riskFlags).not.toContain(flag);
});

test("pending challenges keep their pre-CSS slot order", () => {
  const layout = [123, "0".repeat(32)];
  const { probe, signals } = layoutSlots(layout);
  expect(probe.css).toBeUndefined();
  expect(probe.ua).toBe(35);
  expect(probe.dr).toBe(37);
  expect(signals[0]).toBe("intlLocale");
  const data = { p: { ua: "test", dr: "colors" } };
  expect(unpackLayout(layout, packLayout(layout, data))).toEqual(data);
});
