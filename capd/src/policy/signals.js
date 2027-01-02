import { partsOf, SPLIT_SIGNALS, splitActions } from "./split-signals.js";

export const SIGNAL_GROUPS = [
  {
    id: "instrumentation",
    label: "Headless browser detection",
    requires: "instrumentation",
    signals: [
      ["webdriver_true", "navigator.webdriver is true"],
      ["webdriver_stripped", "navigator.webdriver was deleted or redefined"],
      ["headless_token", "Headless token in the user agent or client hints"],
      ["native_tamper", "Native browser functions were patched"],
      [
        "viewport_override",
        "Viewport doesn't match the window, as with an emulated device",
      ],
      ["window_exceeds_screen", "The window is larger than the screen"],
      [
        "gecko_window_geometry",
        "Firefox reports a page outside its own window",
      ],
      ["geometry_quantized", "Text measures in whole pixels, as in Camoufox"],
      [
        "geometry_unmeasured",
        "Text measured zero wide, so the page hid the check",
      ],
      ["gecko_contradiction", "Claims to be Firefox but lacks Gecko behavior"],
      ["probe_incomplete", "The browser probe came back incomplete"],
      ["cdp_console_trap", "A DevTools protocol client is attached"],
      [
        "ua_hints_blank",
        "Client hints are empty, as with nodriver or Helium's privacy flag",
        "weak",
      ],
      ["iframe_patched", "Frames were patched, as stealth plugins do"],
      ["chrome_runtime_forged", "window.chrome.runtime is fake"],
      ["engine_mismatch", "The JavaScript engine doesn't match the browser"],
      ["os_mismatch", "Claims Windows but renders like Linux or macOS"],
      [
        "timezone_override",
        "The timezone was overridden, as automation tools do",
      ],
      [
        "solver_browser_changed",
        "The browser that solved the puzzle isn't the one that asked for it",
      ],
      [
        "solver_network_changed",
        "The puzzle was solved on a different network from the one that asked for it",
        "weak",
      ],
      ["libc_mismatch", "The C library doesn't match the claimed OS"],
      ["editing_mismatch", "Text editing behaves like a different OS"],
      ["languages_inconsistent", "Browser languages are empty or disagree"],
      ["frame_mismatch", "The page and Cap's frame report different values"],
      [
        "document_intercepted",
        "The page was served by an automation tool, as patchright does",
      ],
      ["attach_shadow_patched", "attachShadow was replaced by a script"],
      [
        "software_renderer",
        "WebGL renders in software, as on a VM or a server with no GPU",
        "weak",
      ],
      ["webgl_render_mismatch", "WebGL draws in software but names a real GPU"],
      [
        "css_program_mismatch",
        "The browser returned the wrong result for a CSS calculation",
        "weak",
      ],
      [
        "drawing_mismatch",
        "The browser drew Cap's random picture wrong, or didn't draw it",
        "weak",
      ],
      [
        "arch_mismatch",
        "Client hints claim a different CPU than the one running the page",
      ],
      [
        "injected_globals",
        "A script added variables to every frame, as init scripts do",
      ],
      ["devtools_variable", "A DevTools variable was left in the page"],
      ["event_trust_forged", "Scripted events pass as real input"],
      [
        "stealth_descriptors",
        "Browser properties were redefined, as stealth plugins do",
      ],
      ["navigator_order", "Navigator properties were deleted and added back"],
      [
        "shader_mismatch",
        "The claimed GPU backend doesn't match how shaders compile",
      ],
      ["webgpu_mismatch", "WebGL and WebGPU report different GPU vendors"],
      ["voices_missing", "Google Chrome without its built-in Google voices"],
      [
        "chrome_build_mismatch",
        "Claims Google Chrome but lacks H.264, as in Chromium builds",
        "weak",
      ],
      [
        "os_platform_mismatch",
        "Line endings or drive-letter URLs don't match the claimed OS",
      ],
      [
        "screen_override",
        "CSS device size doesn't match the screen size, as with DevTools emulation",
        "weak",
      ],
      [
        "keyboard_language_mismatch",
        "A QWERTY keyboard with a language that expects AZERTY or QWERTZ",
        "weak",
      ],
      [
        "event_counts_mismatch",
        "The interaction trace has more trusted input than the browser counted",
      ],
      [
        "webmcp_testing",
        "navigator.modelContextTesting is on, a flag used to test AI agents",
        "weak",
      ],
      ["desktop_app", "Running inside a Tauri or Electron app", "weak"],
      ["os_fonts_mismatch", "The system fonts don't match the claimed OS"],
      [
        "html_automation_attr",
        "An automation tool's attribute is on the page's root element",
      ],
      ["automation_globals", "Automation tool variables found in the page"],
      [
        "driver_flash",
        "nodriver or zendriver drew its click marker in the page",
      ],
      ["chromedriver_globals", "ChromeDriver looked for its own variables"],
      ["node_process", "Node.js is running in the page"],
      ["frame_webdriver", "navigator.webdriver is true in a new frame"],
      ["math_random_fixed", "Math.random always returns the same number"],
      [
        "framework_globals",
        "Selenium, PhantomJS or a similar framework left its variables",
      ],
      ["automation_stack", "An automation tool shows up in the error stack"],
      ["signals_missing", "Part of the browser check never came back"],
      ["embedded_browser", "The browser is embedded in a .NET app", "weak"],
      ["stripped_browser", "The browser lacks several common features", "weak"],
      ["attack_tool_globals", "An attack tool left its variables", "weak"],
      ["navigator_patched", "Navigator's values or functions were patched"],
      ["user_agent_changed", "The user agent changed during the check"],
      ["plugin_prototypes_forged", "The plugin list has made-up objects"],
      ["signal_check_threw", "A browser check crashed"],
      ["plugin_list_forged", "The browser's plugin list was forged"],
      [
        "request_init_engine",
        "Makes requests like Chrome but claims to be another browser",
      ],
      [
        "request_init_not_blink",
        "Claims to be desktop Chrome but makes requests like another browser",
      ],
      [
        "request_init_order",
        "Reads request options in an order no browser uses",
      ],
      [
        "ua_header_mismatch",
        "The User-Agent header doesn't match navigator.userAgent",
      ],
      [
        "brands_header_mismatch",
        "The Sec-CH-UA header doesn't match navigator.userAgentData",
      ],
      [
        "language_header_mismatch",
        "The Accept-Language header doesn't match the browser's languages",
      ],
      [
        "juggler_package",
        "Firefox with Playwright's Juggler package registered",
      ],
      [
        "chrome_object_missing",
        "Desktop Chromium without window.chrome, as in chrome-headless-shell",
      ],
      [
        "worker_mismatch",
        "The page and a worker report different browser values",
      ],
      [
        "interaction_synthetic_clicks",
        "Three or more script-dispatched clicks during the check",
      ],
      [
        "interaction_synthetic_keydowns",
        "Three or more script-dispatched key presses during the check",
      ],
      [
        "host_unreachable",
        "Cap's frame couldn't read the page it was embedded in",
      ],
      ["legacy_widget", "Solved by a widget too old to send interaction data"],
      [
        "isolated_frame",
        "The page set CAP_ISOLATE, so the check couldn't read the page",
      ],
      [
        "csp_eval_blocked",
        "The page's CSP blocked eval, so the eval checks were skipped",
      ],
      [
        "wasm_fallback",
        "Solved SHA-256 because the browser couldn't run WebAssembly",
      ],
    ],
  },
  {
    id: "privacy",
    label: "Privacy tools",
    requires: "instrumentation",
    signals: [
      [
        "geo_spoofed",
        "An extension that fakes the location and timezone is installed",
      ],
      ["timezone_faked", "Only the page's timezone was changed", "weak"],
      ["location_faked", "The location functions were replaced", "weak"],
      [
        "user_agent_faked",
        "The browser gives a made-up name or version",
        "weak",
      ],
      ["canvas_altered", "Steady noise is added to canvas images", "weak"],
      ["canvas_noise", "Canvas reads back differently each time", "weak"],
      ["canvas_patched", "Canvas functions were replaced", "weak"],
      ["cores_masked", "The number of CPU cores is made up", "weak"],
      ["gpu_masked", "The graphics card's name is hidden", "weak"],
      ["audio_altered", "Audio samples read back changed", "weak"],
      ["font_sizes_patched", "Text size functions were replaced", "weak"],
      ["clock_rounded", "The clock is rounded", "weak"],
      ["lockdown_mode", "The browser is in Lockdown Mode", "weak"],
      [
        "timezone_country_mismatch",
        "The browser's timezone doesn't fit the IP's country",
        "weak",
      ],
    ],
  },
  {
    id: "behavior",
    label: "Interaction flags",
    requires: "behavior",
    signals: [
      [
        "bh_untrusted_activation",
        "The widget was clicked by a script",
        "strong",
      ],
      [
        "bh_linear_path",
        "Pointer moved in a perfectly straight, evenly spaced line",
        "strong",
      ],
      [
        "bh_polynomial_path",
        "Pointer followed a Bézier curve sampled at even steps",
        "strong",
      ],
      ["bh_hidden_activation", "Pressed while the tab was hidden", "strong"],
      ["bh_uniform_typing", "Key intervals were near identical", "strong"],
      ["bh_superhuman_typing", "Typed faster than a person can", "strong"],
      ["bh_replayed", "The same interaction trace was used before", "strong"],
      [
        "bh_activation_unseen",
        "Pressed without the widget ever entering the viewport",
        "strong",
      ],
      [
        "bh_too_fast",
        "Pressed under 120ms after the widget appeared",
        "strong",
      ],
      [
        "bh_screen_coords_leak",
        "Screen coordinates match an automation input path",
        "strong",
      ],
      [
        "bh_malformed",
        "The trace could not have come from the widget",
        "strong",
      ],
      ["bh_missing", "No interaction trace was sent", "strong"],
      [
        "bh_warp_click",
        "Cursor appeared on the widget without moving there",
        "weak",
      ],
      ["bh_instant_press", "Press shorter than 8ms", "weak"],
      ["bh_center_hit", "Clicked the exact center", "weak"],
      ["bh_instant_key", "Enter or Space held under 8ms", "weak"],
      ["bh_idle_then_act", "Long idle followed by a warp click", "weak"],
      ["bh_touch_geometry", "Touch contact looks synthetic", "weak"],
      [
        "bh_unexplained_scroll",
        "Page scrolled with no input behind it",
        "weak",
      ],
    ],
  },
];

export const KNOWN_AGENTS = [
  ["claude-in-chrome", "Claude (Claude in Chrome)"],
  ["claude-agent", "Claude (hosted browser)"],
  ["claude-desktop", "Claude (desktop app browser)"],
  ["chatgpt-agent", "ChatGPT (agent)"],
  ["codex", "ChatGPT (Codex)"],
  ["zcode", "ZCode (browser)"],
  ["chrome-mcp", "Chrome MCP (extension)"],
  ["chatgpt-user", "ChatGPT (browser fetch)"],
  ["google-agent", "Google (agent)"],
  ["google-antigravity", "Google (Antigravity)"],
  ["perplexity-comet", "Perplexity (Comet)"],
  ["grok-bot", "Grok (agent)"],
  ["gemini-in-chrome", "Google (Gemini in Chrome)"],
  ["brave-leo", "Brave (Leo)"],
  ["cursor", "Cursor (browser)"],
  ["manus", "Manus (agent)"],
  ["nova-act", "Amazon (Nova Act)"],
  ["monica", "Monica (extension)"],
  ["sider", "Sider (extension)"],
  ["harpa", "HARPA AI (extension)"],
  ["maxai", "MaxAI (extension)"],
  ["rtrvr", "rtrvr.ai (extension)"],
  ["kimi", "Kimi (WebBridge)"],
  ["do-browser", "Do Browser (extension)"],
  ["nanobrowser", "Nanobrowser (extension)"],
  ["dassi", "dassi (extension)"],
  ["browserbase", "Browserbase (cloud browser)"],
  ["hyperbrowser", "Hyperbrowser (cloud browser)"],
  ["hyperagent", "Hyperbrowser (HyperAgent)"],
  ["kernel", "Kernel (cloud browser)"],
  ["anchor-browser", "Anchor (cloud browser)"],
  ["cloudflare-browser-run", "Cloudflare (Browser Run)"],
  ["aws-agentcore", "AWS (AgentCore browser)"],
  ["agi-agent", "AGI (agent)"],
  ["twin", "Twin (agent)"],
  ["agent-browser", "Vercel (agent-browser)"],
  ["agentql", "AgentQL (framework)"],
  ["magnitude", "Magnitude (framework)"],
  ["lavague", "LaVague (framework)"],
  ["genspark", "Genspark (browser)"],
  ["fellou", "Fellou (browser)"],
  ["sigma", "Sigma (browser)"],
  ["browser-use", "browser-use (framework)"],
  ["stagehand", "Stagehand (framework)"],
  ["skyvern", "Skyvern (framework)"],
  ["browserflow", "Browserflow (extension)"],
  ["thunderbit", "Thunderbit (extension)"],
  ["2captcha-solver", "2Captcha (solver extension)"],
  ["claude-user", "Claude (browser fetch)"],
  ["claude-code", "Claude Code (fetch)"],
  ["perplexity-user", "Perplexity (browser fetch)"],
  ["mistral-user", "Mistral (browser fetch)"],
  ["meta-externalfetcher", "Meta (fetcher)"],
  ["harkbot", "Hark (agent)"],
  ["cdp-automation", "Playwright or Puppeteer"],
];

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
