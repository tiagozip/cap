import { expect, test } from "bun:test";
import { pawName, pawPattern } from "../src/policy/pawname.js";

test("a device name maps back to the pawprint characters that make it", () => {
  for (let i = 0; i < 500; i++) {
    const fp = crypto
      .getRandomValues(new Uint8Array(8))
      .reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
    const { nibbles, tail } = pawPattern(pawName(fp));
    expect(fp.slice(4, 8)).toBe(tail);
    expect(nibbles).toContain(fp[3]);
  }
  expect(pawPattern("not a real name")).toBeNull();
  expect(pawPattern("puffy scarlet")).toBeNull();
});
