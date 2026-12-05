import { describe, expect, test } from "bun:test";
import {
  applySignalPolicy,
  requestBindingSignals,
  SIGNAL_GROUPS,
} from "../src/policy/signals.js";

const binding = (ip, asn = 64500, userAgentHash = "01234567") => ({
  ip,
  asn,
  userAgentHash,
});

describe("signal policy", () => {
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

  test("the catalog lists the new flags and drops unused ones", () => {
    const ids = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
    expect(ids).toContain("legacy_widget");
    expect(ids).toContain("isolated_frame");
    expect(ids).toContain("csp_eval_blocked");
    expect(ids).toContain("host_unreachable");
    expect(ids).toContain("request_ua_changed");
    expect(ids).toContain("request_ip_changed");
    expect(ids).toContain("request_subnet_changed");
    expect(ids).toContain("request_asn_changed");
    expect(ids).toContain("request_asn_unknown");
    expect(ids).not.toContain("request_binding_missing");
    expect(ids).not.toContain("agent_report_mismatch");
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("request binding changes produce independently enforceable signals", () => {
    const original = binding("198.51.100.7");
    expect(
      requestBindingSignals(
        binding("198.51.100.7", 64500, "fedcba98"),
        original,
      ),
    ).toEqual(["request_ua_changed"]);
    expect(
      requestBindingSignals(binding("198.51.100.8"), original),
    ).toEqual(["request_ip_changed"]);
    expect(
      requestBindingSignals(
        binding("2001:0db8:0:0:0:0:0:1"),
        binding("2001:db8::1"),
      ),
    ).toEqual([]);
    expect(
      requestBindingSignals(binding("198.51.101.8", 64501), original),
    ).toEqual([
      "request_ip_changed",
      "request_subnet_changed",
      "request_asn_changed",
    ]);
    expect(
      requestBindingSignals(
        binding("2001:db8:1::1", 0),
        binding("2001:db8::1"),
      ),
    ).toEqual([
      "request_ip_changed",
      "request_subnet_changed",
      "request_asn_unknown",
    ]);
  });
});
