import { describe, expect, test } from "bun:test";
import { BOT_MARKS, botId } from "../src/policy/bots.js";
import { testCondition } from "../src/policy/rules.js";
import {
  applySignalPolicy,
  blocksBrowser,
  bypassFor,
  cleanSignalActions,
  SIGNAL_GROUPS,
} from "../src/policy/signals.js";
import {
  SPLIT_LABELS,
  SPLIT_SIGNALS,
  splitActions,
} from "../src/policy/split-signals.js";

const all = Object.entries(SPLIT_SIGNALS).flatMap(([old, parts]) =>
  parts.map((part) => [old, part]),
);

describe("signals that were split", () => {
  test("the parts are listed and the old ids only keep a label", () => {
    const ids = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
    for (const [old, part] of all) {
      expect(ids).toContain(part);
      expect(ids).not.toContain(old);
      expect(SPLIT_LABELS[old]).toBeString();
    }
  });

  test("a rule on an old id matches every part and nothing else", () => {
    for (const [old, part] of all) {
      const has = { field: "flag", op: "has", value: old };
      expect(testCondition(has, { flags: [part] })).toBe(true);
      expect(testCondition({ ...has, op: "not_has" }, { flags: [part] })).toBe(
        false,
      );
      expect(testCondition(has, { flags: ["webdriver_true"] })).toBe(false);
      expect(testCondition({ ...has, value: part }, { flags: [part] })).toBe(
        true,
      );
    }
  });

  test("a saved action covers the parts until one gets its own", () => {
    for (const [old, part] of all) {
      const riskFlags = [part];
      expect(
        applySignalPolicy({ signalActions: { [old]: "block" } }, { riskFlags })
          .blockedBy,
      ).toBe(part);
      expect(
        applySignalPolicy({ signalActions: { [old]: "off" } }, { riskFlags })
          .flags,
      ).toEqual([]);
      expect(
        bypassFor({ signalActions: { [old]: "allow" } }, { riskFlags }),
      ).toBe(`signal:${part}`);
      expect(splitActions({ [old]: "block", [part]: "allow" })[part]).toBe(
        "allow",
      );
      expect(cleanSignalActions({ [old]: "block" })[old]).toBeUndefined();
    }
  });

  test("bots keep the names they had", () => {
    for (const [old, part] of all)
      if (BOT_MARKS.includes(old))
        expect(botId([part, "webdriver_true"])).toBe(
          botId([old, "webdriver_true"]),
        );
  });

  test("the parts that blocked still block with Disguised bots", () => {
    const config = { blockAutomatedBrowsers: true };
    for (const old of ["stealth_patches", "devtools_globals", "signals_bot"])
      for (const id of [old, ...SPLIT_SIGNALS[old]])
        expect(blocksBrowser(config, [id])).toBe(true);
    for (const old of ["signals_bot_hints", "signals_tamper"])
      for (const id of SPLIT_SIGNALS[old])
        expect(blocksBrowser(config, [id])).toBe(false);
  });
});
