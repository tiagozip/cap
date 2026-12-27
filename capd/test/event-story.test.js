import { describe, expect, test } from "bun:test";
import {
  decided,
  wouldBlock,
} from "../dashboard/src/polish/event-detail/decided.js";
import { reasonLabel } from "../src/policy/reasons.js";

const names = {
  rule: (id) => ({ r1: "Block scrapers" })[id],
  signal: () => "Stealth plugin patches found",
  reason: reasonLabel,
};

const say = (event, rest) => {
  const s = decided(event, { names, ...rest });
  return s && `${s.before}${s.label ?? ""}${s.after ?? ""}`;
};

const redeem = (extra) => ({ type: "redeem", outcome: "pass", ...extra });

describe("what Cap decided", () => {
  test("names the rule", () => {
    const event = { type: "challenge", outcome: "block", reason: "rule:r1" };
    expect(say(event)).toBe("Blocked by your rule Block scrapers.");
    expect(decided(event, { names }).rule).toBe("r1");
    expect(say({ ...event, type: "redeem", reason: "rule:gone" })).toBe(
      "Blocked by one of your rules.",
    );
  });

  test("links the setting behind every setting block", () => {
    for (const reason of [
      "instr_automated_browser",
      "instr_automated_interaction",
      "behavior_automated",
      "behavior_agent",
      "signal:stealth_patches",
      "non_browser_ua",
    ]) {
      const s = decided(redeem({ outcome: "block", reason }), { names });
      expect(s.label).toBeTruthy();
      expect(s.to.tab).toBeTruthy();
    }
  });

  test("says nothing about a plain pass", () => {
    expect(say(redeem())).toBeNull();
    expect(say(redeem({ reason: "allowed:r1" }))).toBe(
      "Allowed by your rule Block scrapers.",
    );
  });

  test("states the rate limit only when the key has its own", () => {
    const event = { type: "challenge", outcome: "limit" };
    expect(
      say(event, { config: { ratelimitMax: 30, ratelimitDuration: 5000 } }),
    ).toBe("Your rate limit is 30 every 5 seconds.");
    expect(say(event)).toBe("Your rate limit stopped it.");
  });

  test("leaves account and gate events to their own wording", () => {
    expect(say({ type: "account", outcome: "block" })).toBeNull();
    expect(say({ type: "gate", outcome: "block" })).toBeNull();
  });
});

test("an allow that runs before a block wins", () => {
  const block = { id: "b", action: "block", enabled: true };
  const allow = { id: "a", action: "allow", enabled: true };
  expect(wouldBlock([block])?.id).toBe("b");
  expect(wouldBlock([allow, block])).toBeNull();
  expect(wouldBlock([{ ...allow, enabled: false }, block])?.id).toBe("b");
  expect(wouldBlock(undefined)).toBeNull();
});
