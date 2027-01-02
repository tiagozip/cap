import { partsOf, SPLIT_SIGNALS, splitActions } from "./split-signals.js";

export { KNOWN_AGENTS, SIGNAL_GROUPS } from "./signal-list.js";

export const DETECTION_ACTIONS = ["off", "report", "harder", "block", "allow"];
const SIGNAL_ACTIONS = new Set(DETECTION_ACTIONS);
export const DEFAULT_OFF_SIGNALS = new Set(["desktop_app"]);
export const signalAction = (actions, flag) =>
  actions?.[flag] ?? (DEFAULT_OFF_SIGNALS.has(flag) ? "off" : "report");
const AGENT_ACTIONS = new Set(["allow", "off", "report", "harder", "block"]);

export function cleanSignalActions(input) {
  const out = {};
  for (const [k, v] of Object.entries(splitActions(input)).slice(0, 200)) {
    if (
      /^[a-z0-9_:-]{1,48}$/.test(k) &&
      SIGNAL_ACTIONS.has(v) &&
      v !== (DEFAULT_OFF_SIGNALS.has(k) ? "off" : "report")
    )
      out[k] = v;
  }
  return out;
}

export function cleanAgentActions(input) {
  const out = {};
  for (const [k, v] of Object.entries(input ?? {}).slice(0, 100)) {
    if (/^[a-z0-9_-]{1,48}$/.test(k) && AGENT_ACTIONS.has(v)) out[k] = v;
  }
  return out;
}

export const SIGNED_AGENTS = new Set([
  "chatgpt-agent",
  "harkbot",
  "google-agent",
  "manus",
  "grok-bot",
  "browserbase",
  "kernel",
  "hyperbrowser",
  "anchor-browser",
  "cloudflare-browser-run",
  "aws-agentcore",
  "agi-agent",
]);

export const BYPASSES = ["automation", "scripted", "behavior", "agents"];
export const cleanBypass = (input) =>
  BYPASSES.filter((id) => input?.includes(id));
const IGNORABLE = ["automation", "agents"];
export const cleanIgnore = (input) =>
  IGNORABLE.filter((id) => input?.includes(id));
export const HARDER_FACTOR = 2;

export const BLOCKED_WITH = {
  automation: [
    "probe_incomplete",
    "geometry_quantized",
    "geometry_unmeasured",
    "webdriver_true",
    "webdriver_stripped",
    "gecko_contradiction",
    "window_exceeds_screen",
    "viewport_override",
    "headless_token",
    ...SPLIT_SIGNALS.stealth_patches,
    "juggler_package",
    "chrome_object_missing",
    "worker_mismatch",
    "webgl_render_mismatch",
    "css_program_mismatch",
    "answers_missing",
    "arch_mismatch",
    ...SPLIT_SIGNALS.devtools_globals,
    "gecko_window_geometry",
    "driver_flash",
    "chromedriver_globals",
    ...SPLIT_SIGNALS.signals_bot,
    "plugin_list_forged",
    "request_init_engine",
  ],
  scripted: ["interaction_synthetic_clicks", "interaction_synthetic_keydowns"],
};
const INTERACTION_FLAGS = BLOCKED_WITH.scripted;

export const OBVIOUS_BOT = new Set([
  "webdriver_true",
  "headless_token",
  "juggler_package",
  "automation_globals",
  "driver_flash",
  "chromedriver_globals",
]);
const BROWSER_MARKS = new Set([
  ...BLOCKED_WITH.automation,
  "stealth_patches",
  "devtools_globals",
  "signals_bot",
  "automation_globals",
  "html_automation_attr",
]);

const setsObvious = (config, flags) =>
  !!config.obviousBots && flags.some((f) => OBVIOUS_BOT.has(f));

export const blocksBrowser = (config, flags) => {
  if (setsObvious(config, flags)) return config.obviousBots === "block";
  return (
    config.blockAutomatedBrowsers === true &&
    flags.some((f) => BROWSER_MARKS.has(f))
  );
};

const detectionSetTo = (config, flags, action, hits) => {
  const obvious = setsObvious(config, flags);
  if (
    obvious &&
    config.obviousBots === action &&
    flags.some((f) => OBVIOUS_BOT.has(f) && hits(f))
  )
    return "detection:obvious";
  const listed = config[action === "allow" ? "bypass" : "harder"];
  const id = ["automation", "scripted"].find(
    (id) =>
      listed?.includes(id) &&
      !(obvious && id === "automation") &&
      flags.some((f) => BLOCKED_WITH[id].includes(f) && hits(f)),
  );
  return id && `detection:${id}`;
};

const trustedAgent = (agent) =>
  agent.verified || !SIGNED_AGENTS.has(agent.name);

const agentOverride = (config, agent) =>
  trustedAgent(agent)
    ? (config.agentActions?.[agent.name] ?? config.agentActions?.["*"])
    : undefined;

const agentAllowed = (config, agent) => {
  if (!agent?.detected) return false;
  const override = agentOverride(config, agent);
  if (override) return override === "allow";
  return (
    (config.allowVerifiedAgents === true && agent.verified === true) ||
    (trustedAgent(agent) && config.bypass?.includes("agents") === true)
  );
};

export function bypassFor(config, result) {
  const actions = splitActions(config.signalActions);
  const flags = result.riskFlags ?? [];
  const signal = flags.find((f) => actions[f] === "allow");
  if (signal) return `signal:${signal}`;
  const agent = result.behavior?.agent ?? result.agent;
  if (agentAllowed(config, agent)) return `agent:${agent.name}`;
  const detection = detectionSetTo(
    config,
    flags,
    "allow",
    (f) => actions[f] !== "block",
  );
  if (detection) return detection;
  return config.bypass?.includes("behavior") &&
    result.behavior?.verdict === "automated"
    ? "detection:behavior"
    : null;
}

export const agentIgnored = (config, agent) => {
  if (!agent?.detected) return false;
  const override = agentOverride(config, agent);
  return override
    ? override === "off"
    : config.ignore?.includes("agents") === true;
};

export function harderFor(config, result) {
  const actions = splitActions(config.signalActions);
  const flags = result.riskFlags ?? [];
  const signal = flags.find((f) => actions[f] === "harder");
  if (signal) return `signal:${signal}`;
  const agent = result.behavior?.agent ?? result.agent;
  if (agent?.detected) {
    const action =
      agentOverride(config, agent) ??
      (config.harder?.includes("agents") ? "harder" : "");
    if (action === "harder") return `agent:${agent.name}`;
  }
  const detection = detectionSetTo(config, flags, "harder", (f) => !actions[f]);
  if (detection) return detection;
  return config.harder?.includes("behavior") &&
    result.behavior?.verdict === "automated"
    ? "detection:behavior"
    : null;
}

export const signalIgnored = (config, flag) =>
  signalAction(splitActions(config.signalActions), flag) === "off" ||
  (!splitActions(config.signalActions)[flag] &&
    (config.obviousBots && OBVIOUS_BOT.has(flag)
      ? config.obviousBots === "off"
      : config.ignore?.includes("automation") === true &&
        BLOCKED_WITH.automation.includes(flag)));

export function stopsBot(config, marks) {
  if (bypassFor(config, { riskFlags: marks })) return null;
  if (blocksBrowser(config, marks))
    return setsObvious(config, marks) ? "obvious" : "automation";
  const actions = splitActions(config.signalActions);
  const signal = marks.find((f) =>
    partsOf(f).some((x) => actions[x] === "block"),
  );
  return signal ? `signal:${signal}` : null;
}

export const asksAfterSolve = (config, rules) =>
  config.harder?.length > 0 ||
  config.obviousBots === "harder" ||
  Object.values(config.signalActions ?? {}).includes("harder") ||
  Object.values(config.agentActions ?? {}).includes("harder") ||
  rules.some((r) => r.enabled && r.action === "harder" && !r.requestOnly);

export function applySignalPolicy(config, result) {
  const actions = splitActions(config.signalActions);
  const flags = [];
  let blockedBy = null;
  for (const flag of result.riskFlags ?? []) {
    if (signalIgnored(config, flag)) continue;
    if (actions[flag] === "block" && !blockedBy) blockedBy = flag;
    flags.push(flag);
  }
  if (!blockedBy && INTERACTION_FLAGS.some((f) => actions[f] === "block")) {
    blockedBy =
      ["legacy_widget", "isolated_frame"].find((f) =>
        result.riskFlags?.includes(f),
      ) ?? null;
  }

  const agent = result.behavior?.agent ?? result.agent;
  let agentBlocked = false;
  if (agent?.detected) {
    const override = agentOverride(config, agent);
    if (override) {
      agentBlocked = override === "block";
    } else {
      const mode = config.blockAgents;
      agentBlocked =
        !(config.allowVerifiedAgents && agent.verified) &&
        (mode === "all" ||
          (mode === "identified" && agent.confidence === "high"));
    }
  }

  return { flags, blockedBy, agentBlocked };
}
