import { describe, expect, test } from "bun:test";
import { PRESETS } from "../dashboard/src/views/config/presets.js";
import {
  defersBlocks,
  instrumentationPolicy,
  judgeSolve,
} from "../src/policy/decide.js";
import { asksAfterSolve, stopsBot } from "../src/policy/signals.js";
import { strictConfig } from "../src/strict.js";

const NONE = { action: null, flags: [] };
const OBVIOUS = ["headless_token", "chrome_object_missing"];
const DISGUISED = ["stealth_patches"];
const judge = (config, riskFlags) =>
  judgeSolve(config, { riskFlags }, NONE, defersBlocks(config));
const level = (id) => PRESETS.find((p) => p.id === id).config;
const outcome = (id, flags) => {
  const config = level(id);
  return (
    (instrumentationPolicy(config, defersBlocks(config))
      .blockAutomatedBrowsers &&
      "core") ||
    judge(config, flags).reason
  );
};

describe("obvious bots", () => {
  test("each level treats them differently", () => {
    expect(outcome("relaxed", OBVIOUS)).toBe(null);
    expect(outcome("relaxed", DISGUISED)).toBe(null);
    expect(outcome("balanced", OBVIOUS)).toBe("instr_automated_browser");
    expect(outcome("balanced", DISGUISED)).toBe(null);
    expect(outcome("strict", DISGUISED)).toBe("core");
  });

  test("a key without the setting keeps its old behavior", () => {
    expect(judge({}, OBVIOUS).reason).toBe(null);
    expect(judge({ bypass: ["automation"] }, OBVIOUS).bypass).toBe(
      "detection:automation",
    );
    expect(judge({ harder: ["automation"] }, OBVIOUS).harder).toBe(
      "detection:automation",
    );
  });

  test("weak signs alone never count as obvious", () => {
    const flags = ["canvas_noise", "software_renderer", "html_automation_attr"];
    expect(judge({ obviousBots: "block" }, flags).reason).toBe(null);
  });

  test("the setting wins over the one for disguised bots", () => {
    const config = { blockAutomatedBrowsers: true, obviousBots: "report" };
    expect(defersBlocks(config)).toBe(true);
    expect(judge(config, OBVIOUS).reason).toBe(null);
    expect(judge(config, DISGUISED).reason).toBe("instr_automated_browser");
  });

  test("allow, harder and off work", () => {
    expect(judge({ obviousBots: "allow" }, OBVIOUS).bypass).toBe(
      "detection:obvious",
    );
    const harder = { obviousBots: "harder" };
    expect(asksAfterSolve(harder, [])).toBe(true);
    expect(judge(harder, OBVIOUS).harder).toBe("detection:obvious");
    expect(judge({ obviousBots: "off" }, OBVIOUS).flags).toEqual([
      "chrome_object_missing",
    ]);
  });

  test("an allowed agent or an allow rule still gets through", () => {
    const config = {
      obviousBots: "block",
      agentActions: { "browser-use": "allow" },
    };
    const agent = { detected: true, name: "browser-use", confidence: "high" };
    expect(judgeSolve(config, { riskFlags: OBVIOUS, agent }, NONE).reason).toBe(
      null,
    );
    expect(
      judgeSolve(config, { riskFlags: OBVIOUS }, { action: "allow", flags: [] })
        .reason,
    ).toBe(null);
  });

  test("temporary Strict blocks them whatever the key says", () => {
    const config = strictConfig({ obviousBots: "allow" });
    expect(defersBlocks(config)).toBe(false);
    expect(stopsBot(config, OBVIOUS)).toBe("automation");
  });

  test("the bots page knows which setting stops a bot", () => {
    expect(stopsBot(level("balanced"), OBVIOUS)).toBe("obvious");
    expect(stopsBot(level("balanced"), DISGUISED)).toBe(null);
    expect(stopsBot(level("strict"), DISGUISED)).toBe("automation");
    expect(
      stopsBot({ signalActions: { stealth_patches: "block" } }, DISGUISED),
    ).toBe("signal:stealth_patches");
  });
});
