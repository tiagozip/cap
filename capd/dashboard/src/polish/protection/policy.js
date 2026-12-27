import { botId } from "../../../../src/policy/bots.js";
import { bypassFor, OBVIOUS_BOT } from "../../../../src/policy/signals.js";

const DETECTIONS = ["automation", "scripted", "behavior", "agents"];

const bypassed = (f, e) =>
  !!bypassFor(
    {
      bypass: DETECTIONS.filter((id) => f[id] === "allow"),
      obviousBots: f.obvious,
      signalActions: f.signals,
      agentActions: f.agentActions,
      allowVerifiedAgents: f.signedAgents,
    },
    {
      riskFlags: e.flags,
      agent: {
        detected: !!e.agent,
        name: e.agent,
        verified: !!e.agent_verified,
      },
      behavior: {
        verdict:
          e.score != null && e.score >= Number(f.threshold) ? "automated" : "",
      },
    },
  );

const isObvious = (e) => !!e.flags?.some((x) => OBVIOUS_BOT.has(x));
const stopsBrowser = (f, e) =>
  ((isObvious(e) && f.obvious) || f.automation) === "block";

const SCRIPTED = [
  "interaction_synthetic_clicks",
  "interaction_synthetic_keydowns",
];

const LAYERS = [
  "automation",
  "scripted",
  "behavior",
  "agents",
  "checks",
  "rules",
];

function blockedBy(f, e, signedAgents) {
  const flags = e.flags ?? [];
  const layers = [];
  if (flags.some((x) => f.signals[x] === "block")) layers.push("checks");
  if (f.scripted === "block" && flags.some((x) => SCRIPTED.includes(x)))
    layers.push("scripted");
  if (e.agent) {
    const trusted = e.agent_verified || !signedAgents.includes(e.agent);
    const override = trusted
      ? (f.agentActions[e.agent] ?? f.agentActions["*"])
      : undefined;
    if (override) {
      if (override === "block") layers.push("agents");
    } else if (
      !(f.signedAgents && e.agent_verified) &&
      (f.agents === "all" ||
        (f.agents === "identified" && e.agent_confidence === "high"))
    )
      layers.push("agents");
  }
  if (
    f.behavior === "block" &&
    e.score != null &&
    e.score >= Number(f.threshold)
  )
    layers.push("behavior");
  return layers;
}

const UNREADABLE = new Set([
  "instr_widget_outdated",
  "instr_isolated",
  "instr_host_unreachable",
]);

const UNREADABLE_FLAGS = [
  "legacy_widget",
  "isolated_frame",
  "host_unreachable",
];

const blocksAgents = (f) =>
  f.agents === "all" ||
  f.agents === "identified" ||
  Object.values(f.agentActions).includes("block");

const refusesUnreadable = (f) => f.automation === "block" || blocksAgents(f);

const needsInteraction = (f) => f.behavior === "block" && f.requireInteraction;

const lifts = (e, stored, saved, form, now, signedAgents) => {
  if (stored === "automation")
    return stopsBrowser(saved, e) && !stopsBrowser(form, e);
  if (e.reason === "behavior_missing")
    return saved.behavior !== "off" && form.behavior === "off";
  if (e.reason === "behavior_no_interaction")
    return needsInteraction(saved) && !needsInteraction(form);
  const was = blockedBy(saved, e, signedAgents);
  return now.length
    ? was.includes(stored) && !now.includes(stored)
    : was.length > 0;
};

const storedLayer = (reason = "") =>
  reason.startsWith("instr_automated_interaction")
    ? "scripted"
    : reason.startsWith("instr_")
      ? "automation"
      : reason.startsWith("behavior_agent")
        ? "agents"
        : reason.startsWith("behavior_")
          ? "behavior"
          : reason.startsWith("signal:")
            ? "checks"
            : "rules";

const layerOf = (reason, f) =>
  UNREADABLE.has(reason)
    ? blocksAgents(f)
      ? "agents"
      : "automation"
    : storedLayer(reason);

export function blockCounts(reasons, saved) {
  const out = Object.fromEntries(LAYERS.map((id) => [id, 0]));
  for (const { value, n } of reasons) out[layerOf(value, saved)] += n;
  return out;
}

function outcome(e, saved, form, signedAgents) {
  if (e.outcome === "fail" || e.outcome === "limit") return ["failed"];
  const stored = e.outcome === "block" ? storedLayer(e.reason ?? "") : null;
  if (stored === "rules" && e.reason) return ["blocked", "rules"];
  const skipped = /^allowed:(signal|agent|detection):/.test(e.reason);
  if (e.reason?.startsWith("allowed:") && !skipped)
    return [e.flags?.length || e.agent ? "flagged" : "allowed"];
  if (
    bypassed(form, e) &&
    !["behavior_missing", "instr_failed"].includes(e.reason)
  )
    return ["flagged"];
  if (
    !stored &&
    blocksAgents(form) &&
    e.flags?.some((x) => UNREADABLE_FLAGS.includes(x))
  )
    return ["blocked", "agents"];
  if (
    !stored &&
    stopsBrowser(form, e) &&
    (skipped || !stopsBrowser(saved, e)) &&
    (isObvious(e) || botId(e.flags))
  )
    return ["blocked", "automation"];
  const now = blockedBy(form, e, signedAgents);
  const lifted = UNREADABLE.has(e.reason)
    ? refusesUnreadable(saved) && !refusesUnreadable(form)
    : lifts(e, stored, saved, form, now, signedAgents);
  if (stored && !lifted) return ["blocked", layerOf(e.reason ?? "", form)];
  if (now.length) return ["blocked", now[0]];
  if (stored) return ["flagged"];
  return [e.flags?.length || e.agent ? "flagged" : "allowed"];
}

export function replay(sample, saved, form, signedAgents, counts = {}) {
  const out = {
    total: 0,
    sampled: 0,
    allowed: 0,
    flagged: 0,
    blocked: 0,
    failed: 0,
    layers: Object.fromEntries(LAYERS.map((id) => [id, 0])),
    more: 0,
    fewer: 0,
  };
  const recorded = blockCounts(
    sample.windows
      .flatMap((w) => w.events)
      .filter((e) => e.outcome === "block")
      .map((e) => ({ value: e.reason ?? "", n: 1 })),
    saved,
  );
  for (const w of sample.windows) {
    const n = w.events.length;
    if (!n) continue;
    out.total += w.total;
    out.sampled += n;
    for (const e of w.events) {
      const stored = e.outcome === "block" && layerOf(e.reason ?? "", saved);
      const weight = counts[stored]
        ? counts[stored] / recorded[stored]
        : w.total / n;
      const [result, layer] = outcome(e, saved, form, signedAgents);
      const was = outcome(e, saved, saved, signedAgents)[0];
      out[result] += weight;
      if (layer) out.layers[layer] += weight;
      if (result === "blocked" && was !== "blocked") out.more += weight;
      if (result !== "blocked" && was === "blocked") out.fewer += weight;
    }
  }
  return out;
}
