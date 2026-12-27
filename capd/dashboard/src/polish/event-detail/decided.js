import { OBVIOUS_BOT } from "../../../../src/policy/signals.js";

const place = (section) => ({ tab: "protection", query: `section=${section}` });
const setting = (label) => ({ label, to: place("defaults") });
const access = (label) => ({
  label,
  to: { tab: "configuration", query: "section=access" },
});

const OBVIOUS = setting("Obvious bots");
const AUTOMATION = setting("Disguised bots");
const SCRIPTED = setting("Scripted clicks");
const MOVEMENT = setting("Robotic movement");
const AGENTS = setting("AI agents");

const BLOCKS = {
  instr_automated_browser: AUTOMATION,
  instr_automated_interaction: SCRIPTED,
  behavior_automated: MOVEMENT,
  behavior_missing: MOVEMENT,
  behavior_no_interaction: MOVEMENT,
  instr_host_unreachable: AGENTS,
  instr_isolated: AGENTS,
  instr_widget_outdated: AGENTS,
  non_browser_ua: access("request filters"),
  missing_header: access("request filters"),
};

const byRule = (verb, id, names) =>
  names.rule(id)
    ? { before: `${verb} by your rule `, label: names.rule(id), rule: id }
    : { before: `${verb} by one of your rules` };

const refused = (e, names) => {
  const reason = e.reason ?? "";
  if (reason.startsWith("rule:"))
    return {
      ...byRule("Blocked", reason.slice(5), names),
      after: ".",
    };
  if (reason.startsWith("signal:"))
    return {
      before: "Blocked by your check ",
      label: names.signal(reason.slice(7)),
      to: place("checks"),
      after: ".",
    };
  if (reason === "behavior_agent")
    return {
      before: "Blocked by your ",
      ...AGENTS,
      after: " setting.",
    };
  const by =
    reason === "instr_automated_browser" &&
    e.flags?.some((f) => OBVIOUS_BOT.has(f))
      ? OBVIOUS
      : BLOCKS[reason];
  if (!by) return null;
  return {
    before: "Blocked by your ",
    ...by,
    after: by.label === "request filters" ? "." : " setting.",
  };
};

export function decided(e, { config = {}, names }) {
  if (e.type === "account" || e.type === "gate") return null;
  if (e.outcome === "limit") {
    const max = config.ratelimitMax;
    const seconds = config.ratelimitDuration / 1000;
    return {
      before: "Your ",
      ...access("rate limit"),
      after:
        max && seconds
          ? ` is ${max} every ${seconds === 1 ? "second" : `${seconds} seconds`}.`
          : " stopped it.",
    };
  }
  if (/^allowed:(signal|agent|detection):/.test(e.reason))
    return { before: `${names.reason(e.reason)}.` };
  if (e.outcome === "pass")
    return e.reason?.startsWith("allowed:")
      ? { ...byRule("Allowed", e.reason.slice(8), names), after: "." }
      : null;
  const by = refused(e, names);
  if (by) return by;
  return e.reason ? { before: `${names.reason(e.reason)}.` } : null;
}

export const wouldBlock = (rules) => {
  const first = rules?.find(
    (r) => r.enabled && ["allow", "block"].includes(r.action),
  );
  return first?.action === "block" ? first : null;
};
