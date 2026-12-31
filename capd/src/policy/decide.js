import { headerNames } from "./header-names.js";
import {
  applySignalPolicy,
  BLOCKED_WITH,
  blocksBrowser,
  bypassFor,
  harderFor,
} from "./signals.js";
import { zoneMismatch } from "./timezone.js";

const BROWSER_UA = /Mozilla\/|Chrome\/|Safari\/|Firefox\/|Opera\/|Edg\//i;

export const requestRefusal = (config, filtering, ctx, headers) => {
  const blockUA = config.blockNonBrowserUA ?? filtering.blockNonBrowserUA;
  if (blockUA && !BROWSER_UA.test(ctx.ua ?? "")) return "non_browser_ua";
  const required = config.requiredHeaders?.length
    ? headerNames(config.requiredHeaders)
    : filtering.requiredHeaders;
  return required?.some((h) => !headers.get(h)) ? "missing_header" : null;
};

const blocksAutomation = (config) => config.blockAutomatedBrowsers === true;
const blocksScripted = (config) =>
  config.blockAutomatedInteractions === true ||
  BLOCKED_WITH.scripted.every((f) => config.signalActions?.[f] === "block");

export const defersBlocks = (config, rules = []) =>
  (rules.some(
    (r) =>
      r.enabled &&
      r.action === "allow" &&
      !r.requestOnly &&
      !r.accountStage &&
      !(r.expires && r.expires <= Date.now()),
  ) ||
    config.bypass?.length > 0 ||
    (config.obviousBots && config.obviousBots !== "block") ||
    config.allowVerifiedAgents === true ||
    Object.values(config.signalActions ?? {}).includes("allow") ||
    Object.values(config.agentActions ?? {}).includes("allow")) &&
  (blocksAutomation(config) ||
    blocksScripted(config) ||
    config.behavior === "block");

export const instrumentationPolicy = (config, reportOnly) => {
  if (config.instrumentation === false) return false;
  return {
    blockAutomatedBrowsers: !reportOnly && blocksAutomation(config),
    detectAutomatedInteractions:
      config.detectAutomatedInteractions === true ||
      blocksScripted(config) ||
      config.bypass?.includes("scripted") === true ||
      config.harder?.includes("scripted") === true ||
      BLOCKED_WITH.scripted.some((f) =>
        ["block", "allow", "harder"].includes(config.signalActions?.[f]),
      ),
    blockAutomatedInteractions: !reportOnly && blocksScripted(config),
  };
};

export const behaviorPolicy = (config, reportOnly) =>
  ["report", "block"].includes(config.behavior)
    ? {
        block: !reportOnly && config.behavior === "block",
        ...(config.behaviorThreshold && {
          threshold: config.behaviorThreshold,
        }),
        ...(config.behaviorStrict && { strict: true }),
        ...(config.requireInteraction !== true && {
          requireInteraction: false,
        }),
        blockAgents: false,
      }
    : false;

export const noteSolve = (ctx, result, handoff = []) => {
  const agent = result.behavior?.agent ?? result.agent;
  ctx.score = result.behavior?.score;
  ctx.verdict = result.behavior?.verdict;
  ctx.agent = agent?.detected ? agent.name : "";
  ctx.agent_confidence = agent?.detected ? agent.confidence : "";
  ctx.agent_verified = !!agent?.verified;
  if (zoneMismatch(result.zone, ctx.country))
    result.riskFlags = [
      ...(result.riskFlags ?? []),
      "timezone_country_mismatch",
    ];
  if (handoff.length)
    result.riskFlags = [...(result.riskFlags ?? []), ...handoff];
  ctx.flags = result.riskFlags ?? [];
};

const instrumentationRefusal = (config, flags) => {
  const checksAgents =
    config.blockAgents === "all" ||
    config.blockAgents === "identified" ||
    Object.values(config.agentActions ?? {}).includes("block");
  if (!checksAgents) return null;
  if (flags?.includes("host_unreachable")) return "instr_host_unreachable";
  const reduced = ["legacy_widget", "isolated_frame"].find((f) =>
    flags?.includes(f),
  );
  if (!reduced) return null;
  return reduced === "isolated_frame"
    ? "instr_isolated"
    : "instr_widget_outdated";
};

const deferredRefusal = (config, result) => {
  const flags = result.riskFlags ?? [];
  const reduced = flags.includes("legacy_widget")
    ? "instr_widget_outdated"
    : flags.includes("isolated_frame")
      ? "instr_isolated"
      : null;
  const { verdict } = result.behavior ?? {};
  if (blocksAutomation(config)) {
    if (flags.includes("host_unreachable"))
      return reduced ?? "instr_host_unreachable";
    if (blocksBrowser(config, flags)) return "instr_automated_browser";
  }
  if (blocksScripted(config)) {
    if (reduced) return reduced;
    if (flags.some((f) => BLOCKED_WITH.scripted.includes(f)))
      return "instr_automated_interaction";
  }
  if (config.behavior !== "block") return null;
  if (verdict === "missing") return reduced ?? "behavior_missing";
  if (verdict === "automated") return "behavior_automated";
  return config.requireInteraction === true && verdict === "no_interaction"
    ? "behavior_no_interaction"
    : null;
};

const REASON_NAMES = {
  instr_automated_browser: "automated_browser_detected",
  instr_automated_interaction: "automated_interaction_detected",
};

const refusalResponse = (reason) =>
  reason.startsWith("behavior_")
    ? { error: "Blocked by interaction checks", reason }
    : {
        instr_error: true,
        error: "Blocked by instrumentation",
        reason: REASON_NAMES[reason] ?? reason,
      };

export function judgeSolve(config, result, decision, deferred = false) {
  const policy = applySignalPolicy(config, result);
  const flags = [...policy.flags, ...decision.flags];
  if (decision.action === "block")
    return {
      flags,
      reason: `rule:${decision.rule.id}`,
      rule: decision.rule.id,
      response: { error: "Blocked", reason: "rule" },
    };
  if (decision.action === "allow") return { flags, reason: null };
  const bypass = bypassFor(config, result);
  if (bypass) return { flags, reason: null, bypass };
  const reason =
    (deferred && deferredRefusal(config, result)) ||
    (config.obviousBots === "block" &&
      blocksBrowser(config, result.riskFlags ?? []) &&
      "instr_automated_browser") ||
    instrumentationRefusal(config, result.riskFlags) ||
    (policy.agentBlocked && "behavior_agent");
  if (reason) return { flags, reason, response: refusalResponse(reason) };
  if (policy.blockedBy)
    return {
      flags,
      reason: `signal:${policy.blockedBy}`,
      response: { error: "Blocked", reason: "signal" },
    };
  return { flags, reason: null, harder: harderFor(config, result) };
}
