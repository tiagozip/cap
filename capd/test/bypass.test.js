import { describe, expect, test } from "bun:test";
import { replay } from "../dashboard/src/polish/protection/policy.js";
import {
  behaviorPolicy,
  defersBlocks,
  instrumentationPolicy,
  judgeSolve,
} from "../src/policy/decide.js";
import { reasonLabel } from "../src/policy/reasons.js";
import { bypassFor, cleanBypass } from "../src/policy/signals.js";
import { strictConfig } from "../src/strict.js";

const NONE = { action: null, flags: [] };
const strict = {
  blockAutomatedBrowsers: true,
  blockAutomatedInteractions: true,
  behavior: "block",
  blockAgents: "all",
};
const agent = (name, verified = false) => ({
  detected: true,
  name,
  verified,
  confidence: "high",
});
const judge = (config, result, decision = NONE) =>
  judgeSolve(config, result, decision, defersBlocks(config));

describe("detections set to allow", () => {
  test("core keeps blocking by itself when nothing is allowed", () => {
    expect(defersBlocks(strict)).toBe(false);
    expect(instrumentationPolicy(strict, false).blockAutomatedBrowsers).toBe(
      true,
    );
    expect(behaviorPolicy(strict, false).block).toBe(true);
  });

  test("an allowed signal skips every other detection", () => {
    const config = { ...strict, signalActions: { screen_override: "allow" } };
    const riskFlags = ["screen_override", "webdriver_true"];
    expect(defersBlocks(config)).toBe(true);
    expect(judge(config, { riskFlags })).toMatchObject({
      reason: null,
      bypass: "signal:screen_override",
      flags: riskFlags,
    });
  });

  test("visitors without the allowed signal are still blocked the same way", () => {
    const config = { ...strict, signalActions: { screen_override: "allow" } };
    const reason = (result) => judge(config, result).reason;
    expect(reason({ riskFlags: ["webdriver_true"] })).toBe(
      "instr_automated_browser",
    );
    expect(reason({ riskFlags: ["automation_globals"] })).toBe(
      "instr_automated_browser",
    );
    expect(reason({ riskFlags: ["host_unreachable"] })).toBe(
      "instr_host_unreachable",
    );
    expect(reason({ riskFlags: ["host_unreachable", "legacy_widget"] })).toBe(
      "instr_widget_outdated",
    );
    expect(reason({ riskFlags: ["interaction_synthetic_clicks"] })).toBe(
      "instr_automated_interaction",
    );
    expect(reason({ behavior: { verdict: "automated" } })).toBe(
      "behavior_automated",
    );
    expect(reason({ behavior: { verdict: "no_interaction" } })).toBeNull();
    expect(reason({ riskFlags: [], agent: agent("browser-use") })).toBe(
      "behavior_agent",
    );
    expect(reason({ riskFlags: [] })).toBeNull();
  });

  test("your own block rules win over an allowed detection", () => {
    const config = { bypass: ["automation"] };
    const decision = { action: "block", rule: { id: "r1" }, flags: [] };
    expect(
      judge(config, { riskFlags: ["webdriver_true"] }, decision).reason,
    ).toBe("rule:r1");
  });

  test("your own allow rules win over the browser check", () => {
    const rule = { id: "r1", enabled: true, action: "allow" };
    const late = (extra) => defersBlocks(strict, [{ ...rule, ...extra }]);
    expect(late()).toBe(true);
    expect(late({ requestOnly: true })).toBe(false);
    expect(late({ accountStage: true })).toBe(false);
    expect(late({ enabled: false })).toBe(false);
    expect(late({ action: "flag" })).toBe(false);
    expect(late({ expires: 1 })).toBe(false);
    const seen = { riskFlags: ["webdriver_true"] };
    const allow = { action: "allow", rule, flags: [] };
    expect(judgeSolve(strict, seen, allow, true).reason).toBeNull();
    expect(judgeSolve(strict, seen, NONE, true).reason).toBe(
      "instr_automated_browser",
    );
  });

  test("a signal set to block doesn't count towards its allowed group", () => {
    const config = {
      bypass: ["automation"],
      signalActions: { webdriver_true: "block" },
    };
    expect(bypassFor(config, { riskFlags: ["webdriver_true"] })).toBeNull();
    expect(bypassFor(config, { riskFlags: ["headless_token"] })).toBe(
      "detection:automation",
    );
  });

  test("an unsigned visitor can't claim to be an allowed agent that signs", () => {
    for (const config of [
      { bypass: ["agents"] },
      { agentActions: { "chatgpt-agent": "allow" } },
      { allowVerifiedAgents: true },
    ]) {
      expect(bypassFor(config, { agent: agent("chatgpt-agent") })).toBeNull();
      expect(bypassFor(config, { agent: agent("chatgpt-agent", true) })).toBe(
        "agent:chatgpt-agent",
      );
    }
  });

  test("Strict drops the allowed groups", () => {
    expect(strictConfig({ bypass: ["automation"] }).bypass).toEqual([]);
  });

  test("unknown groups are dropped and reasons read well", () => {
    expect(cleanBypass(["agents", "x", "automation", "agents"])).toEqual([
      "automation",
      "agents",
    ]);
    expect(reasonLabel("allowed:detection:automation")).toBe(
      "Allowed by Disguised bots",
    );
  });

  test("the dashboard's estimate counts allowed visitors as let through", () => {
    const form = {
      automation: "block",
      scripted: "report",
      behavior: "report",
      agents: "off",
      threshold: 0.75,
      signals: {},
      agentActions: {},
    };
    const events = {
      windows: [
        {
          total: 1,
          events: [
            {
              outcome: "block",
              reason: "instr_automated_browser",
              flags: ["webdriver_true"],
            },
          ],
        },
      ],
    };
    const out = replay(events, form, { ...form, automation: "allow" }, []);
    expect(out).toMatchObject({ flagged: 1, blocked: 0, fewer: 1 });
  });
});
