import { expect, test } from "bun:test";
import { reason } from "../dashboard/src/lib/reason.js";

test("a browser's own network error becomes a plain sentence", () => {
  for (const said of [
    "Failed to fetch",
    "Load failed",
    "NetworkError when attempting to fetch resource.",
  ])
    expect(reason(said)).not.toContain(said);
});

test("a page that isn't JSON is blamed on what answered", () => {
  for (const said of [
    "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
    "JSON Parse error: Unrecognized token '<'",
    "JSON.parse: unexpected character at line 1 column 1 of the JSON data",
  ])
    expect(reason(said)).toContain("proxy");
});

test("the server's own reason stays, and never repeats the title", () => {
  expect(reason("Key not found")).toBe("Key not found.");
  expect(reason("Is Valkey running?")).toBe("Is Valkey running?");
  expect(reason("Couldn't load lists", "Couldn't load lists")).toBe("");
  expect(reason(null)).toBe("");
});
