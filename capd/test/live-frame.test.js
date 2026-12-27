import { expect, test } from "bun:test";
import { viewOf } from "../src/live-frame.js";

const said = (extra = {}) =>
  new URLSearchParams({
    w: 1440,
    d: 2,
    z: "Europe/Lisbon",
    l: "en-GB,en",
    ...extra,
  }).toString();

test("a visitor's window, zone and choices are read from the cookie", () => {
  const view = viewOf(said({ r: "30d", s: "0", p: "300" }));
  expect(view).toMatchObject({
    width: 1440,
    dpr: 2,
    zone: "Europe/Lisbon",
    languages: ["en-GB", "en"],
    range: "30d",
  });
  expect(Object.fromEntries(view.stored)).toEqual({
    cap_auth: "{}",
    cap_sidebar: "0",
    cap_sidebar_width: "300",
  });
});

test("a broken or hostile cookie never reaches the drawing", () => {
  expect(viewOf(undefined)).toBeNull();
  expect(viewOf("")).toBeNull();
  expect(viewOf("x".repeat(500))).toBeNull();
  expect(viewOf(said({ w: "1e9" }))).toBeNull();
  expect(viewOf(said({ z: "Nowhere/Land" }))).toBeNull();
  expect(viewOf(said({ l: "<script>" }))).toBeNull();
  const odd = viewOf(said({ r: "5y", d: "-1", p: '1"><b>' }));
  expect(odd.range).toBe("7d");
  expect(odd.dpr).toBe(1);
  expect(Object.fromEntries(odd.stored)).toEqual({ cap_auth: "{}" });
});
