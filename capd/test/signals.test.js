import { describe, expect, test } from "bun:test";
import {
  applySignalPolicy,
  cleanSignalActions,
  SIGNAL_GROUPS,
} from "../src/policy/signals.js";

describe("signal policy", () => {
  test("desktop_app is allowed unless the key flags or blocks it", () => {
    const r = { riskFlags: ["desktop_app", "screen_override"] };
    expect(applySignalPolicy({}, r).flags).toEqual(["screen_override"]);
    const flagged = applySignalPolicy(
      { signalActions: cleanSignalActions({ desktop_app: "report" }) },
      r,
    );
    expect(flagged.blockedBy).toBeNull();
    expect(flagged.flags).toContain("desktop_app");
    expect(
      applySignalPolicy({ signalActions: { desktop_app: "block" } }, r)
        .blockedBy,
    ).toBe("desktop_app");
  });

  test("cleanSignalActions keeps a non-default action for default-off signals", () => {
    expect(
      cleanSignalActions({ desktop_app: "report", screen_override: "report" }),
    ).toEqual({ desktop_app: "report" });
    expect(cleanSignalActions({ desktop_app: "off" })).toEqual({});
  });

  test("a legacy widget can't skip a block on interaction flags", () => {
    const legacy = { riskFlags: ["legacy_widget"] };
    expect(applySignalPolicy({}, legacy).blockedBy).toBeNull();
    for (const flag of [
      "interaction_synthetic_clicks",
      "interaction_synthetic_keydowns",
    ]) {
      expect(
        applySignalPolicy({ signalActions: { [flag]: "block" } }, legacy)
          .blockedBy,
      ).toBe("legacy_widget");
      expect(
        applySignalPolicy(
          { signalActions: { [flag]: "block", legacy_widget: "off" } },
          legacy,
        ).blockedBy,
      ).toBe("legacy_widget");
    }
    expect(
      applySignalPolicy(
        { signalActions: { interaction_synthetic_clicks: "block" } },
        { riskFlags: [] },
      ).blockedBy,
    ).toBeNull();
  });

  test("an isolated frame can't skip a block on interaction flags", () => {
    const isolated = { riskFlags: ["isolated_frame"] };
    expect(applySignalPolicy({}, isolated).blockedBy).toBeNull();
    expect(
      applySignalPolicy(
        {
          signalActions: {
            interaction_synthetic_clicks: "block",
            isolated_frame: "off",
          },
        },
        isolated,
      ).blockedBy,
    ).toBe("isolated_frame");
  });

  test("listing a core signal doesn't make a key block it", () => {
    for (const flag of [
      "gecko_window_geometry",
      "driver_flash",
      "chromedriver_globals",
      "webgl_render_mismatch",
      "plugin_list_forged",
      "request_init_engine",
    ]) {
      expect(applySignalPolicy({}, { riskFlags: [flag] })).toEqual({
        flags: [flag],
        blockedBy: null,
        agentBlocked: false,
      });
      expect(cleanSignalActions({ [flag]: "report" })).toEqual({});
    }
  });

  test("the catalog lists the new flags and drops unused ones", () => {
    const ids = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
    expect(ids).toContain("legacy_widget");
    expect(ids).toContain("isolated_frame");
    expect(ids).toContain("csp_eval_blocked");
    expect(ids).toContain("host_unreachable");
    expect(ids).not.toContain("agent_report_mismatch");
    expect(new Set(ids).size).toBe(ids.length);
  });
});
