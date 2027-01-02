import { partsOf } from "../policy/split-signals.js";
import { CONNECTOR_SIGNALS } from "./connector-catalog.js";

const HEADLESS_FLAGS = new Set([
  "webdriver_true",
  "webdriver_stripped",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
  "automation_globals",
  "html_automation_attr",
  ...partsOf("signals_bot"),
  "juggler_package",
  "document_intercepted",
  ...partsOf("devtools_globals"),
  "injected_globals",
]);

const BOT_FLAGS = new Set([
  "bh_untrusted_activation",
  "bh_linear_path",
  "bh_polynomial_path",
  "bh_hidden_activation",
  "bh_uniform_typing",
  "bh_superhuman_typing",
  "bh_activation_unseen",
  "bh_too_fast",
  "bh_screen_coords_leak",
  "interaction_synthetic_clicks",
  "interaction_synthetic_keydowns",
]);

const SPOOF_FLAGS = new Set([
  ...partsOf("stealth_patches"),
  "stealth_descriptors",
  "native_tamper",
  "engine_mismatch",
  "os_mismatch",
  "os_platform_mismatch",
  "chrome_build_mismatch",
  "keyboard_language_mismatch",
  "event_counts_mismatch",
  "arch_mismatch",
  "libc_mismatch",
  "editing_mismatch",
  "os_fonts_mismatch",
  "gecko_contradiction",
  "shader_mismatch",
  "webgpu_mismatch",
  "navigator_order",
  "attach_shadow_patched",
  "frame_mismatch",
  "worker_mismatch",
  "timezone_override",
]);

const EMULATED_FLAGS = new Set([
  "viewport_override",
  "window_exceeds_screen",
  "screen_override",
]);
const MISSING_FLAGS = new Set([
  "bh_missing",
  "probe_incomplete",
  "answers_missing",
]);

const any = (flags, set) => flags.some((f) => set.has(f));

export const TRAVEL_KM = 500;
export const TRAVEL_KMH = 1000;

export const SIGNAL_CHECKS = {
  new_device: (s) => s.account_new_device,
  new_country: (s) => s.account_new_country || s.account_unseen_country,
  new_isp: (s) => s.account_new_isp,
  new_os: (s) => s.account_new_os,
  new_language: (s) => s.account_new_language,
  new_device_type: (s) => s.account_new_device_type,
  impossible_travel: (s, c) =>
    !s.ip_kinds.length &&
    s.account_travel_km >= (c.travelKm ?? TRAVEL_KM) &&
    s.account_travel_kmh >= TRAVEL_KMH,
  multiple_accounts_per_device: (s, c) =>
    s.device_accounts_24h >= (c.deviceAccounts ?? 3),
  multiple_aliases_per_email: (s, c) =>
    (s.email_alias_accounts_24h ?? 0) >= (c.emailAliases ?? 2),
  account_ring: (s) => s.account_ring,
  signup_surge: (s) => s.signup_surge,
  high_activity_account: (s, c) =>
    s.account_attempts_1h >= (c.accountAttempts ?? 10) ||
    s.account_sends_1h >= (c.accountAttempts ?? 10),
  high_activity_ip: (s, c) =>
    (s.ip_accounts_1h >= (c.ipAccounts ?? 10) &&
      s.ip_failures_1h >= (c.ipFailures ?? 5) &&
      s.ip_fail_ratio_1h >= (c.ipFailurePercent ?? 50) / 100) ||
    s.ip_sends_1h >= (c.ipSendsPerHour ?? 100),
  login_ip_mismatch: (s) => s.login_ip_mismatch,
  high_activity_device: (s, c) =>
    s.device_attempts_1h >= (c.deviceAttempts ?? 20),
  busy_network_browser: (s, c) =>
    (s.network_browser_accounts_24h ?? 0) >= (c.networkBrowserAccounts ?? 10),
  busy_ip: (s, c) => (s.ip_accounts_24h ?? 0) >= (c.ipDayAccounts ?? 25),
  blocked_user_ip: (s, c) =>
    (s.ip_blocked_accounts_7d ?? 0) > 0 &&
    (s.ip_accounts_24h ?? 0) < (c.ipDayAccounts ?? 25),
  disposable_email_domain: (s) => s.email_disposable,
  fraudulent_email_domain: (s) => s.email_fraudulent,
  generated_email: (s) => s.email_generated,
  invalid_email: (s) => s.email_invalid,
  low_quality_email: (s) => s.email_low_quality,
  unreachable_email: (s) => s.email_unreachable,
  relay_email: (s) => s.email_relay,
  headless_browser: (s) =>
    s.browser === "HeadlessChrome" || any(s.flags, HEADLESS_FLAGS),
  bot_behavior: (s) => s.verdict === "automated" || any(s.flags, BOT_FLAGS),
  spoofed_device: (s) => any(s.flags, SPOOF_FLAGS),
  emulated_device: (s) => any(s.flags, EMULATED_FLAGS),
  replayed_device_data: (s) => s.flags.includes("bh_replayed"),
  missing_device_data: (s) => any(s.flags, MISSING_FLAGS),
  invalid_device_data: (s) => s.flags.includes("bh_malformed"),
  solver_browser_changed: (s) => s.flags.includes("solver_browser_changed"),
  solver_network_changed: (s) => s.flags.includes("solver_network_changed"),
  http_client_library: (s) => s.browser === "Non-browser",
  datacenter_ip: (s) => s.ip_kinds.includes("datacenter"),
  tor_ip: (s) => s.ip_kinds.includes("tor"),
  vpn_access: (s) => s.ip_kinds.includes("vpn"),
  proxy_ip: (s) => s.ip_kinds.includes("proxy"),
};

export const REASON_SIGNALS = {
  site_under_attack: "credential_stuffing",
  site_stuffing: "credential_stuffing",
  network_many_accounts: "credential_stuffing",
  network_unknown_accounts: "credential_stuffing",
  password_spray: "credential_stuffing",
  ip_many_accounts: "high_activity_ip",
  ip_many_signups: "high_activity_ip",
  ip_many_sends: "high_activity_ip",
  ip_many_send_accounts: "high_activity_ip",
  account_many_failures: "high_activity_account",
  account_many_networks: "high_activity_account",
  account_many_sends: "high_activity_account",
  email_alias_reuse: "multiple_aliases_per_email",
  email_disposable: "disposable_email_domain",
  email_relay: "relay_email",
  email_subaddress: "subaddressed_email",
  email_generated: "generated_email",
  email_invalid: "invalid_email",
  email_unreachable: "unreachable_email",
  email_fraudulent: "fraudulent_email_domain",
  email_low_quality: "low_quality_email",
  dormant_new_country: "new_country",
  new_device_login: "new_device",
};

const COVERS = {
  unfamiliar_login: ["new_isp", "new_country", "new_os", "new_device_type"],
  dormant_new_network: ["new_isp"],
  high_activity_ip: ["busy_ip"],
  busy_ip: ["busy_network_browser"],
};

const IP_TYPE_SIGNALS = ["tor_ip", "datacenter_ip", "proxy_ip", "vpn_access"];

export const weakerIpTypes = (names, weightOf) => {
  const held = IP_TYPE_SIGNALS.filter((n) => names.includes(n));
  const top = held.reduce(
    (a, b) => (a && weightOf(a) >= weightOf(b) ? a : b),
    null,
  );
  return new Set(held.filter((n) => n !== top));
};

export const covered = (names, weighted) => {
  const out = new Set();
  for (const n of names) {
    if (!weighted(n)) continue;
    if (REASON_SIGNALS[n]) out.add(REASON_SIGNALS[n]);
    for (const c of COVERS[n] ?? []) out.add(c);
  }
  return out;
};

export const SIGNAL_NAMES = [
  ...new Set([...Object.keys(SIGNAL_CHECKS), ...Object.values(REASON_SIGNALS)]),
];

export const SCORE_WEIGHTS = {
  leaked_credentials: [60, 0],
  new_network_after_failures: [45, 0],
  network_unknown_accounts: [45, 0],
  password_spray: [40, 0],
  account_many_failures: [30, 0],
  account_many_networks: [30, 0],
  account_many_success_networks: [30, 30],
  dormant_new_country: [35, 0],
  dormant_new_network: [25, 0],
  unfamiliar_login: [30, 0],
  new_device_login: [20, 0],
  sensitive_unproven: [35, 0],
  email_domain_burst: [0, 40],
  ip_many_signups: [0, 20],
  ip_many_send_accounts: [10, 30],
  account_many_sends: [10, 20],
  sms_toll_fraud: [0, 70],
  phone_many_sms: [0, 40],
  phone_paid_number: [0, 20],
  new_device: [15, 0],
  new_country: [20, 0],
  new_isp: [10, 0],
  new_os: [10, 0],
  new_language: [5, 0],
  new_device_type: [10, 0],
  impossible_travel: [40, 0],
  multiple_accounts_per_device: [20, 40],
  multiple_aliases_per_email: [0, 50],
  account_ring: [15, 45],
  signup_surge: [0, 20],
  credential_stuffing: [40, 10],
  high_activity_account: [20, 10],
  high_activity_ip: [20, 30],
  login_ip_mismatch: [25, 15],
  high_activity_device: [15, 30],
  busy_network_browser: [5, 10],
  busy_ip: [5, 15],
  blocked_user_ip: [10, 30],
  disposable_email_domain: [0, 50],
  fraudulent_email_domain: [15, 50],
  generated_email: [5, 25],
  invalid_email: [5, 60],
  low_quality_email: [0, 15],
  unreachable_email: [5, 60],
  relay_email: [0, 10],
  subaddressed_email: [0, 10],
  headless_browser: [30, 40],
  bot_behavior: [30, 40],
  spoofed_device: [25, 30],
  emulated_device: [15, 20],
  replayed_device_data: [30, 30],
  missing_device_data: [10, 10],
  invalid_device_data: [20, 20],
  solver_browser_changed: [25, 30],
  solver_network_changed: [5, 5],
  http_client_library: [30, 40],
  datacenter_ip: [20, 30],
  tor_ip: [35, 35],
  vpn_access: [10, 10],
  proxy_ip: [20, 25],
  ...Object.fromEntries(
    Object.entries(CONNECTOR_SIGNALS).map(([k, v]) => [k, v.weights]),
  ),
};

export const BOT_WEIGHTS = {
  headless_browser: 0.8,
  http_client_library: 0.85,
  bot_behavior: 0.7,
  replayed_device_data: 0.6,
  spoofed_device: 0.5,
  solver_browser_changed: 0.5,
  invalid_device_data: 0.4,
  emulated_device: 0.3,
  missing_device_data: 0.15,
  high_activity_device: 0.35,
  credential_stuffing: 0.3,
  high_activity_ip: 0.25,
  multiple_accounts_per_device: 0.2,
  datacenter_ip: 0.35,
  tor_ip: 0.3,
  proxy_ip: 0.25,
  vpn_access: 0.1,
  solver_network_changed: 0.05,
};

export const SOLVE_BOT_WEIGHTS = {
  fast_solve: "fastSolveBot",
  agent: "agentBot",
  verified_agent: "verifiedAgentBot",
};

export const FAST_SOLVE_MS = 50;

export const PROOF_DISCOUNT = 0.25;

export function castleSignals(s, reasons = [], bot = {}, config = {}) {
  const facts = {
    ...s,
    flags: bot.flags ?? [],
    verdict: bot.verdict,
    browser: bot.browser,
    ip_kinds: bot.ipKinds ?? [],
  };
  const names = new Set(
    Object.entries(SIGNAL_CHECKS)
      .filter(([, check]) => check(facts, config))
      .map(([name]) => name),
  );
  for (const r of reasons) if (REASON_SIGNALS[r]) names.add(REASON_SIGNALS[r]);
  return SIGNAL_NAMES.filter((n) => names.has(n));
}

export function riskScores(
  names,
  { proof = false, weights = {}, overrides = {} } = {},
) {
  let ato = 1;
  let abuse = 1;
  const weightOf = (name) =>
    overrides[name] ?? SCORE_WEIGHTS[name] ?? weights[name] ?? [0, 0];
  const skip = covered(names, (n) => weightOf(n).some((w) => w > 0));
  const unique = [...new Set(names)];
  const [lessAto, lessAbuse] = [0, 1].map((i) =>
    weakerIpTypes(unique, (n) => weightOf(n)[i]),
  );
  for (const name of unique) {
    if (skip.has(name)) continue;
    const [a, b] = weightOf(name);
    if (!lessAto.has(name)) ato *= 1 - a / 100;
    if (!lessAbuse.has(name)) abuse *= 1 - b / 100;
  }
  const raw = Math.round((1 - ato) * 100);
  return {
    ato: proof ? Math.round(raw * PROOF_DISCOUNT) : raw,
    abuse: Math.round((1 - abuse) * 100),
  };
}

export function splitScore(weights, limit = 100) {
  const left = (list) => list.reduce((k, w) => k * (1 - w / 100), 1);
  const raw = Math.round((1 - left(weights)) * 100);
  const scale = raw > limit ? limit / raw : 1;
  let before = 0;
  return weights.map((_, i) => {
    const now = Math.round((1 - left(weights.slice(0, i + 1))) * 100 * scale);
    const points = now - before;
    before = now;
    return points;
  });
}

const SOLVE_BOT_DEFAULTS = { fast_solve: 30, agent: 60, verified_agent: 30 };

export const botWeightOf = (name, overrides = {}, config = {}) => {
  if (SOLVE_BOT_WEIGHTS[name])
    return (config[SOLVE_BOT_WEIGHTS[name]] ?? SOLVE_BOT_DEFAULTS[name]) / 100;
  const o = overrides[name];
  if (o?.off) return 0;
  return o?.bot != null ? o.bot / 100 : (BOT_WEIGHTS[name] ?? 0);
};

export function botScore(
  names,
  { token, score, agent, solveMs, overrides, config } = {},
) {
  const base = Number(score);
  const measured = score != null && Number.isFinite(base);
  if (!token && !measured) return null;
  const evidence = [
    ...names,
    solveMs != null && solveMs >= 0 && solveMs < FAST_SOLVE_MS && "fast_solve",
    agent && (agent.verified ? "verified_agent" : "agent"),
  ];
  let keep = measured ? 1 - Math.min(Math.max(base, 0), 1) : 1;
  const weightOf = (name) => botWeightOf(name, overrides, config);
  const less = weakerIpTypes(evidence, weightOf);
  for (const name of evidence) if (!less.has(name)) keep *= 1 - weightOf(name);
  return Math.round((1 - keep) * 1000) / 1000;
}
