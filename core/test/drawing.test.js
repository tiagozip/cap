import { describe, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { detectAutomation } from "../src/detect.js";
import { checkDrawing, drawingColors, makeDrawing } from "../src/drawing.js";
import {
  generateInstrumentation,
  verifyInstrumentationResult,
} from "../src/instrumentation.js";
import { boundPayload, drawnFor, emptyTrace, issue } from "./helpers.js";

const encode = (colors) => Buffer.from(colors).toString("base64");
const colorsOf = (seed) => drawingColors(makeDrawing(seed));
const clamp = (v) => Math.max(0, Math.min(255, v));
const seeds = Array.from({ length: 50 }, (_, i) => (i + 1) * 7919);

describe("the random drawing", () => {
  test("a seed always gives the same picture", () => {
    for (const seed of seeds) {
      expect(makeDrawing(seed)).toEqual(makeDrawing(seed));
      expect(checkDrawing(seed, encode(colorsOf(seed)))).toBe("match");
    }
  });

  test("small rounding differences still match", () => {
    for (const seed of seeds) {
      const off = colorsOf(seed).map((v, i) => clamp(v + (i % 2 ? 8 : -8)));
      expect(checkDrawing(seed, encode(off))).toBe("match");
    }
  });

  test("another challenge's picture doesn't match", () => {
    for (const seed of seeds) {
      expect(checkDrawing(seed, encode(colorsOf(seed + 1)))).toBe("wrong");
    }
  });

  test("one wrong spot is enough", () => {
    const colors = colorsOf(5);
    colors[40] = (colors[40] + 128) % 256;
    expect(checkDrawing(5, encode(colors))).toBe("wrong");
  });

  test("a flat color is blank and anything malformed is missing", () => {
    expect(checkDrawing(5, encode(Array(144).fill(255)))).toBe("blank");
    for (const answer of [undefined, null, 5, "", "AAAA", [1], "!".repeat(192)])
      expect(checkDrawing(5, answer)).toBe("missing");
  });

  test("the seed stays on the server", async () => {
    const { challenge, meta } = await issue();
    expect(meta.binding.dr).toBeInteger();
    expect(JSON.stringify(challenge)).not.toContain(String(meta.binding.dr));
  });
});

test("canvases that get read back stay off the graphics card", async () => {
  const meta = await generateInstrumentation({ obfuscationLevel: 1 });
  const script = inflateRawSync(
    Buffer.from(meta.instrumentation, "base64"),
  ).toString();
  const read = script.match(/=\w+\.getContext\(\\?"2d\\?"[^)]*\)/g);
  expect(read.length).toBe(4);
  expect(read.every((call) => call.includes("willReadFrequently"))).toBe(true);
});

describe("drawing_mismatch", () => {
  const flagsFor = async (answer, p = {}) => {
    const meta = await generateInstrumentation({ behavior: true });
    const dr = typeof answer === "function" ? answer(meta) : answer;
    return verifyInstrumentationResult(
      meta,
      boundPayload(meta, {
        bh: emptyTrace(),
        p: { ua: "Mozilla/5.0", cv: [1, 2486], ...p, dr },
      }),
    ).riskFlags;
  };
  const wrong = (meta) => encode(colorsOf(meta.binding.dr + 1));

  test("the right answer isn't flagged", async () => {
    expect(await flagsFor(drawnFor)).not.toContain("drawing_mismatch");
  });

  test("a wrong or missing answer is flagged", async () => {
    expect(await flagsFor(wrong)).toContain("drawing_mismatch");
    expect(await flagsFor(undefined)).toContain("drawing_mismatch");
  });

  test("a browser that hides its canvas is flagged as noisy instead", async () => {
    const blank = await flagsFor(encode(Array(144).fill(255)));
    expect(blank).toContain("canvas_noise");
    expect(blank).not.toContain("drawing_mismatch");
    const noisy = await flagsFor(wrong, { cv: [0, 2486] });
    expect(noisy).toContain("canvas_noise");
    expect(noisy).not.toContain("drawing_mismatch");
  });

  test("it never blocks, and is skipped without a seed", () => {
    const failed = detectAutomation({ dr: null }, { drawing: 2 });
    expect(failed.riskFlags).toContain("drawing_mismatch");
    expect(failed.blockedBy).not.toContain("drawing_mismatch");
    expect(detectAutomation({ dr: null }).riskFlags).not.toContain(
      "drawing_mismatch",
    );
  });
});

test("the docs site can check a drawing in the browser", () => {
  const { Buffer } = globalThis;
  const answer = Buffer.from(drawingColors(makeDrawing(7))).toString("base64");
  try {
    globalThis.Buffer = undefined;
    expect(checkDrawing(7, answer)).toBe("match");
  } finally {
    globalThis.Buffer = Buffer;
  }
});
