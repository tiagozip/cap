import { expect, test } from "bun:test";
import {
  flagAccent,
  flagImage,
  flagName,
  flags,
  isFlag,
} from "../src/flags.js";

test("every flag has its own id and a drawing", () => {
  expect(new Set(flags.map((f) => f.id)).size).toBe(flags.length);
  for (const { id, name } of flags) {
    expect(isFlag(id)).toBe(true);
    expect(flagName(id)).toBe(name);
    const image = flagImage(id);
    expect(image).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\)$/);
    const svg = decodeURIComponent(image);
    expect(svg).not.toMatch(/undefined|NaN/);
    const { light, dark } = flagAccent(id);
    for (const color of [light, dark])
      expect(color).toMatch(/^hsl\(\d+ \d+% \d+%\)$/);
  }
});

test("unknown flags are refused", () => {
  expect(isFlag("nope")).toBe(false);
  expect(isFlag(undefined)).toBe(false);
});
