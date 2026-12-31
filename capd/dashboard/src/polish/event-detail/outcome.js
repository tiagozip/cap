import { EVENT_TYPES } from "../../lib/catalog.svelte.js";
import { accountTitle, isFlagged } from "../../views/events/labels.js";

const MUTED = "text-muted-foreground";
const PLAIN = "text-foreground";
const WARN = "text-warning-ink";
const STOP = "text-destructive";

export const DECISIONS = {
  timeout: ["Not solved", MUTED, "clock", `bg-muted ${MUTED}`],
  issued: ["Issued", MUTED, "radar", "bg-info/12 text-info"],
  pass: ["Allowed", PLAIN, "check", `bg-foreground/8 ${PLAIN}`],
  flagged: ["Flagged", WARN, "flag", `bg-warning/15 ${WARN}`],
  fail: ["Failed", MUTED, "x", `bg-muted ${MUTED}`],
  block: ["Blocked", STOP, "ban", `bg-destructive/12 ${STOP}`],
  limit: [
    "Rate limited",
    "text-violet",
    "hourglass",
    "bg-violet/12 text-violet",
  ],
  challenge: ["Asked for a code", WARN, "shield", `bg-warning/15 ${WARN}`],
};

const GATE_DECISIONS = {
  allow: DECISIONS.pass,
  challenge: ["Challenged", PLAIN, "radar", "bg-info/12 text-info"],
  deny: DECISIONS.block,
  maze: ["Sent to maze", WARN, "ban", `bg-warning/15 ${WARN}`],
};

const TITLES = {
  challenge: "Challenge issued",
  redeem: "Challenge solved",
  siteverify: "Token verified",
  gate: "Page request",
};

const STEPS = {
  challenge: "Challenge request",
  redeem: "Solve attempt",
  siteverify: "Token check",
};

export const issued = (x) => x.type === "challenge" && x.outcome === "pass";

export const decisionOf = (x) =>
  (x.type === "gate" && GATE_DECISIONS[x.action]) ||
  (DECISIONS[issued(x) ? "issued" : isFlagged(x) ? "flagged" : x.outcome] ?? [
    x.outcome,
    PLAIN,
  ]);

export const groupDecision = (g) => {
  if (g.timedOut) return DECISIONS.timeout;
  return g.events.length > 1
    ? (DECISIONS[g.decision] ?? DECISIONS.pass)
    : decisionOf(g.main);
};

export const titleOf = (x) => {
  if (x.type === "account") return accountTitle(x);
  const stopped =
    ["block", "limit"].includes(x.outcome) ||
    (x.outcome === "fail" && ["redeem", "siteverify"].includes(x.type));
  return (
    (stopped && STEPS[x.type]) ||
    (TITLES[x.type] ?? EVENT_TYPES[x.type] ?? x.type)
  );
};

const PROTOCOLS = { hashwx: "HashWX", "sha256-pow": "SHA-256" };

export const protocolName = (id) => PROTOCOLS[id] ?? id;

export const verdictName = (v) =>
  v === "ok" ? "OK" : `${v.charAt(0).toUpperCase()}${v.slice(1)}`;
