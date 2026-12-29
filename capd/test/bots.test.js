import { describe, expect, test } from "bun:test";
import {
  blockedBy,
  blockedSince,
  blockWindow,
  botId,
  botMarks,
  disguisesOf,
  isSoftBot,
  namedBotId,
  sharedMarks,
} from "../src/policy/bots.js";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 20, 12);
const MARKS = [
  "webdriver_true",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
  "signals_bot",
];
const ID = botId(MARKS);
const has = (value) => ({ field: "flag", op: "has", value });
const rule = (extra) => ({
  id: "stop",
  name: "Stop it",
  enabled: true,
  match: "all",
  action: "block",
  conditions: MARKS.map(has),
  ...extra,
});

test("one soft flag alone doesn't name a bot", () => {
  for (const flags of [
    ["stealth_descriptors"],
    ["geometry_quantized"],
    ["stealth_descriptors", "native_tamper"],
  ]) {
    expect(botId(flags)).not.toBeNull();
    expect(isSoftBot(botId(flags))).toBe(true);
    expect(namedBotId(flags)).toBeNull();
  }
  expect(
    namedBotId(["stealth_descriptors", "geometry_quantized"]),
  ).not.toBeNull();
  expect(namedBotId(["webdriver_true"])).not.toBeNull();
  expect(namedBotId(["geometry_quantized"], "pass")).toBeNull();
  expect(namedBotId(["geometry_quantized"], "block")).not.toBeNull();
  expect(namedBotId([], "block")).toBeNull();
});

describe("blockedBy", () => {
  test("needs every condition to be a mark the bot has", () => {
    expect(blockedBy([rule()], MARKS)).toEqual({
      id: "stop",
      name: "Stop it",
      unless: null,
    });
    expect(blockedBy([rule()], MARKS.slice(1))).toBeNull();
    const country = { field: "country", op: "eq", value: "US" };
    expect(
      blockedBy([rule({ conditions: [has("signals_bot"), country] })], MARKS),
    ).toBeNull();
    expect(
      blockedBy(
        [rule({ match: "any", conditions: [has("signals_bot"), country] })],
        MARKS,
      )?.id,
    ).toBe("stop");
    expect(
      blockedBy([rule({ conditions: [has("webdriver_*")] })], MARKS)?.id,
    ).toBe("stop");
  });

  test("skips rules that are off, only flag, or come after an allow", () => {
    expect(blockedBy([rule({ enabled: false })], MARKS)).toBeNull();
    expect(blockedBy([rule({ action: "flag" })], MARKS)).toBeNull();
    const allow = rule({ id: "ok", name: "Let in", action: "allow" });
    expect(blockedBy([allow, rule()], MARKS)).toBeNull();
    const office = {
      ...allow,
      conditions: [{ field: "country", op: "eq", value: "PT" }],
    };
    expect(blockedBy([office, rule()], MARKS).unless).toBe("Let in");
  });
});

describe("blockedSince", () => {
  const by = { type: "dashboard", name: "admin" };
  const since = async (revisions) =>
    (
      await blockedSince(revisions, [{ id: ID, rule: "stop", marks: MARKS }])
    ).get(ID);

  test("finds the save that started the block", async () => {
    expect(
      await since([
        { n: 4, at: 40, by, rules: [rule({ name: "Renamed" })] },
        { n: 3, at: 30, by, rules: [rule()] },
        { n: 2, at: 20, by, rules: [] },
        { n: 1, at: 10, by: null, rules: [rule()] },
      ]),
    ).toBe(30);
    expect(await since([{ n: 1, at: 10, by, rules: [rule()] }])).toBe(10);
  });

  test("counts from the last time the rule was turned back on", async () => {
    expect(
      await since([
        { n: 3, at: 30, by, rules: [rule()] },
        { n: 2, at: 20, by, rules: [rule({ enabled: false })] },
        { n: 1, at: 10, by, rules: [rule()] },
      ]),
    ).toBe(30);
  });

  test("gives no time when history doesn't reach the start", async () => {
    expect(await since([])).toBeNull();
    expect(await since([{ n: 1, at: 10, by: null, rules: [rule()] }])).toBe(
      null,
    );
    expect(
      await since([
        { n: 2, at: 20, by, rules: [rule()] },
        { n: 1, at: 10, by: null, rules: [rule()] },
      ]),
    ).toBeNull();
    expect(await since([{ n: 7, at: 70, by, rules: [rule()] }])).toBeNull();
    expect(
      await since([
        { n: 2, at: 20, by, rules: [rule()] },
        { n: 1, at: 10, by, rules: [], truncated: true },
      ]),
    ).toBeNull();
    expect(await since([{ n: 2, at: 20, by, rules: [] }])).toBeNull();
  });
});

test("blockWindow compares equal whole days and stays inside the history", () => {
  const floor = NOW - 89 * DAY;
  expect(blockWindow(NOW - 12.5 * DAY, floor, NOW)).toEqual({
    from: NOW - 12.5 * DAY,
    since: NOW - 12.5 * DAY,
    days: 12,
  });
  expect(blockWindow(NOW - 86 * DAY, floor, NOW).days).toBe(3);
  expect(blockWindow(NOW - 45 * DAY, floor, NOW).days).toBe(30);
  expect(blockWindow(NOW - 1000, floor, NOW).days).toBe(0);
  for (const unknown of [null, floor - DAY])
    expect(blockWindow(unknown, floor, NOW)).toEqual({
      from: floor,
      since: null,
      days: 0,
    });
});

describe("a bot in disguise", () => {
  const swap = (drop, ...add) =>
    botId([...MARKS.filter((m) => !drop.includes(m)), ...add]);

  test("shares at least two thirds of all marks", () => {
    expect(sharedMarks(ID, swap(["headless_token"]))).toBe(4);
    expect(sharedMarks(ID, swap([], "viewport_override"))).toBe(5);
    expect(sharedMarks(ID, swap(["headless_token"], "viewport_override"))).toBe(
      4,
    );
    expect(sharedMarks(ID, swap(["headless_token", "cdp_console_trap"]))).toBe(
      0,
    );
    expect(
      sharedMarks(
        ID,
        swap(["headless_token"], "viewport_override", "stealth_patches"),
      ),
    ).toBe(0);
  });

  test("never matches itself or a bot with only a couple of marks", () => {
    expect(sharedMarks(ID, ID)).toBe(0);
    expect(sharedMarks("5", "d")).toBe(0);
    expect(botMarks("5")).toHaveLength(2);
  });

  test("has to show up soon after the block, more than once", () => {
    const id = swap(["headless_token"]);
    const since = NOW - 20 * DAY;
    const floor = NOW - 89 * DAY;
    const seen = (extra) => [{ id, first: since + DAY, n: 9, ...extra }];
    expect(disguisesOf(ID, since, floor, seen())).toHaveLength(1);
    expect(disguisesOf(ID, since, floor, seen({ first: since - 1 }))).toEqual(
      [],
    );
    expect(disguisesOf(ID, since, floor, seen({ n: 2 }))).toEqual([]);
    expect(disguisesOf(ID, null, floor, seen())).toEqual([]);
    expect(disguisesOf(ID, since, since - 13 * DAY, seen())).toEqual([]);
    const old = NOW - 60 * DAY;
    expect(
      disguisesOf(ID, old, floor, seen({ first: old + 31 * DAY })),
    ).toEqual([]);
  });
});
