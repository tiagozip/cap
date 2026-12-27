import { describe, expect, test } from "bun:test";
import { findSpikes } from "../dashboard/src/polish/overview/spikes.js";
import { replay } from "../dashboard/src/polish/protection/policy.js";

const settings = (over = {}) => ({
  automation: "report",
  scripted: "report",
  behavior: "report",
  agents: "off",
  signedAgents: false,
  threshold: 0.75,
  signals: {},
  agentActions: {},
  ...over,
});

const sample = (events, total = events.length) => ({
  windows: [
    { events, total },
    { events: [], total: 0 },
  ],
});

describe("settings replay", () => {
  test("keeps stored outcomes when nothing changed", () => {
    const saved = settings();
    const out = replay(
      sample([
        { outcome: "pass" },
        { outcome: "pass", flags: ["x"] },
        { outcome: "block", reason: "rule:abc" },
        { outcome: "fail" },
      ]),
      saved,
      saved,
      [],
    );
    expect(out).toMatchObject({
      allowed: 1,
      flagged: 1,
      blocked: 1,
      failed: 1,
      more: 0,
      fewer: 0,
    });
    expect(out.layers.rules).toBe(1);
  });

  test("keeps rule blocks whatever the checks say", () => {
    const events = sample([
      {
        outcome: "block",
        reason: "rule:abc",
        agent: "claude",
        agent_confidence: "high",
      },
    ]);
    const saved = settings({ agents: "all" });
    const out = replay(events, saved, settings(), []);
    expect(out).toMatchObject({ blocked: 1, flagged: 0, fewer: 0 });
    expect(out.layers.rules).toBe(1);
    expect(replay(events, saved, saved, []).layers.agents).toBe(0);
  });

  test("ties unreadable pages to every setting that refuses them", () => {
    const events = sample([
      { outcome: "block", reason: "instr_widget_outdated" },
    ]);
    const agents = settings({ agents: "all" });
    const both = settings({ agents: "all", automation: "block" });
    expect(replay(events, agents, settings(), []).fewer).toBe(1);
    expect(replay(events, both, agents, []).fewer).toBe(0);
    expect(replay(events, both, settings(), []).fewer).toBe(1);
  });

  test("counts solves a stricter threshold would block, scaled to the total", () => {
    const out = replay(
      sample([{ outcome: "pass", score: 0.8 }, { outcome: "pass" }], 200),
      settings(),
      settings({ behavior: "block" }),
      [],
    );
    expect(out.blocked).toBe(100);
    expect(out.more).toBe(100);
    expect(out.layers.behavior).toBe(100);
    expect(out.sampled).toBe(2);
  });

  test("lets solves back through when their check stops blocking", () => {
    const events = [
      { outcome: "block", reason: "instr_automated_browser" },
      { outcome: "block", reason: "behavior_automated", score: 0.9 },
      { outcome: "block", reason: "rule:abc" },
    ];
    const out = replay(
      sample(events),
      settings({ automation: "block", behavior: "block" }),
      settings(),
      [],
    );
    expect(out.flagged).toBe(2);
    expect(out.blocked).toBe(1);
    expect(out.fewer).toBe(2);
  });
});

describe("traffic spikes", () => {
  const quiet = Array.from({ length: 24 }, (_, b) => ({
    b,
    challenges: 100,
    flagged: 5,
    blocked: 5,
  }));

  test("finds nothing in steady traffic", () => {
    expect(findSpikes(quiet)).toEqual([]);
  });

  test("joins neighbouring intervals into one spike", () => {
    const series = quiet.map((s, i) =>
      i >= 10 && i <= 12 ? { ...s, blocked: 40 + i } : s,
    );
    const [spike, ...rest] = findSpikes(series);
    expect(rest).toEqual([]);
    expect(spike).toMatchObject({ start: 10, end: 12, at: 12 });
  });
});
