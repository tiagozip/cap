import { CONNECTOR_SIGNALS } from "../account/connector-catalog.js";
import { KNOWN_AGENTS, SIGNAL_GROUPS } from "./signal-list.js";
import { SPLIT_LABELS } from "./split-signals.js";

const HARDER = {
  ip_failures: "many failed logins from this IP",
  range_failures: "many failed logins from this IP range",
  asn_failures: "many failed logins from this network",
  tor: "Tor exit",
  datacenter: "hosting provider",
  proxy: "proxy",
};

export const UNPROVEN_CALLS = new Set([
  "secret_missing",
  "secret_wrong",
  "secret_is_site_key",
  "secret_not_a_secret",
  "secret_outdated",
  "token_missing",
  "token_other_key",
]);

export const REASONS = {
  invalid_solution: "Wrong proof-of-work answer",
  invalid_solutions: "Malformed solutions",
  invalid_token: "Invalid challenge token",
  expired: "Challenge expired",
  already_redeemed: "Challenge reused",
  scope_mismatch: "Token from another key",
  rate_limited: "Rate limited",
  non_browser_ua: "Non-browser user agent",
  missing_header: "Missing required header",
  behavior_automated: "Interaction looked automated",
  behavior_agent: "AI agent blocked",
  behavior_missing: "No interaction trace",
  behavior_no_interaction: "Solved without interacting",
  instr_automated_browser: "Automated browser",
  instr_automated_interaction: "Script-dispatched clicks or keys",
  instr_failed: "Browser check failed",
  instr_missing: "Browser check missing",
  instr_timeout: "Browser check timed out",
  instr_corrupted: "Browser check tampered with",
  instr_widget_outdated: "Widget too old for this key",
  instr_isolated: "Isolated page can't meet this key",
  instr_csp_blocked: "Page CSP blocked the browser check",
  instr_natives_tampered: "Browser functions patched before the check",
  instr_env_failed: "Browser environment check failed",
  instr_script_failed: "Browser check script crashed",
  instr_host_unreachable: "Browser check couldn't read the page",
  instr_probe_missing: "Browser probe missing",
  instr_expired: "Browser check expired",
  instr_stale: "Browser check result too old",
  instr_oversized: "Browser check result too large",
  instr_wasm_available: "Asked for SHA-256 with WebAssembly available",
  failed_challenge: "Wrong browser check answer",
  token_not_found: "Unknown or used token",
  token_expired: "Token expired",
  action_mismatch: "Token made for another action",
  secret_missing: "No secret key sent",
  secret_wrong: "Wrong secret key",
  secret_is_site_key: "Site key sent instead of the secret key",
  secret_not_a_secret: "Not a secret key",
  secret_outdated: "Secret key needs a reset",
  token_missing: "No token sent",
  token_other_key: "Token from another site key",
  bad_password: "Wrong password",
  unknown_account: "Unknown account",
  locked: "Account locked by the site",
  mfa_failed: "Second factor failed",
  other: "Other reason",
  stepup_passed: "Code passed",
  wrong_code: "Wrong code",
  too_many_attempts: "Too many wrong codes",
  site_pressure: "Harder puzzle during a site-wide attack",
  observe_site_pressure: "Would make the puzzle harder: site-wide attack",
  stale_difficulty:
    "Solved a puzzle made before its network needed a harder one",
  harder_puzzle: "Asked to solve a harder puzzle",
  harder_skipped:
    "The network lookup was too slow, so the puzzle used the last known value",
  account_many_failures: "Many failed logins",
  account_many_networks: "Tried from many networks",
  new_network_after_failures: "New network after failures",
  account_many_success_networks: "Logged in from many networks",
  site_under_attack: "Site-wide login failures",
  site_stuffing: "Logins for unknown accounts",
  dormant_new_country: "Inactive account, new country",
  dormant_new_network: "Inactive account on a new network",
  unfamiliar_login: "New network provider and place or device for the account",
  high_takeover_risk: "High takeover score",
  high_abuse_risk: "High abuse score",
  new_device_login: "Password login from a new browser",
  network_many_accounts: "Network trying many accounts",
  network_unknown_accounts: "Network trying accounts that don't exist",
  password_spray: "Password spray",
  ip_many_accounts: "IP trying many accounts",
  leaked_credentials: "Leaked credentials",
  email_alias_reuse: "Reused mailbox alias",
  email_disposable: "Temporary email",
  email_relay: "Relay or masked email",
  email_subaddress: "Plus tag or Gmail dots",
  email_generated: "Generated-looking email",
  email_invalid: "Invalid email",
  email_unreachable: "Email domain takes no mail",
  email_fraudulent: "Fraudulent email domain",
  email_low_quality: "Low-quality email",
  email_domain_burst: "Signup burst from one domain",
  ip_many_signups: "Many signups from one IP",
  account_many_sends: "Many codes for one account",
  ip_many_sends: "Many codes from one IP",
  ip_many_send_accounts: "Codes for many accounts",
  sms_toll_fraud: "Possible SMS toll fraud",
  phone_many_sms: "Many texts to one phone number",
  phone_paid_number: "Text to a premium-rate number",
  sensitive_unproven: "Sensitive change from an unproven browser",
  proof: "Owner proved with a second factor",
  second_factor: "Second factor passed",
  too_many_codes: "Too many codes requested",
  sms_needs_visitor: "SMS code without a visitor",
};

export const SIGNAL_LABELS = {
  new_device: "New device",
  new_country: "New country",
  new_isp: "New network",
  new_os: "New operating system",
  new_language: "New language",
  new_device_type: "New device type",
  impossible_travel: "Impossible travel",
  multiple_accounts_per_device: "Several accounts on one device",
  multiple_aliases_per_email: "Several aliases of one email",
  account_ring: "Part of a linked-account ring",
  signup_surge: "Signup surge across the site",
  credential_stuffing: "Credential stuffing",
  high_activity_account: "Many attempts on one account",
  high_activity_ip: "Many attempts from one IP",
  login_ip_mismatch: "Login from a different network than the puzzle",
  high_activity_device: "Many attempts from one device",
  busy_network_browser: "Many accounts from one network and browser",
  busy_ip: "Many accounts from one IP in a day",
  blocked_user_ip: "IP used by a blocked user",
  disposable_email_domain: "Disposable email domain",
  fraudulent_email_domain: "Fraudulent email domain",
  generated_email: "Generated-looking email",
  invalid_email: "Invalid email",
  low_quality_email: "Low-quality email",
  unreachable_email: "Email domain takes no mail",
  relay_email: "Relay or masked email",
  subaddressed_email: "Plus tag or Gmail dots",
  headless_browser: "Headless browser",
  bot_behavior: "Bot behavior",
  spoofed_device: "Spoofed device",
  emulated_device: "Emulated device",
  replayed_device_data: "Replayed device data",
  missing_device_data: "Missing device data",
  invalid_device_data: "Invalid device data",
  solver_browser_changed: "Puzzle solved in another browser",
  solver_network_changed: "Puzzle solved on another network",
  http_client_library: "HTTP library, not a browser",
  datacenter_ip: "Datacenter IP",
  tor_ip: "Tor",
  vpn_access: "VPN",
  proxy_ip: "Proxy",
  ...Object.fromEntries(
    Object.entries(CONNECTOR_SIGNALS).map(([k, v]) => [k, v.label]),
  ),
};

export const EVENT_LABELS = {
  login: "Login",
  signup: "Registration",
  password_reset: "Password reset",
  password_reset_request: "Password reset request",
  transaction: "Transaction",
  logout: "Logout",
  challenge: "Challenge",
  custom: "Custom event",
  magic_link_request: "Magic link request",
  otp_request: "Code request",
  password_change: "Password change",
  email_change: "Email change",
  phone_change: "Phone change",
  mfa_change: "Two-factor change",
  recovery: "Account recovery",
  oauth_link: "Linked sign-in",
};

export const AUTH_LABELS = {
  password: "Password",
  passkey: "Passkey",
  social: "Social sign-in",
  sso: "Single sign-on",
  email: "Email",
  phone: "Phone",
  authenticator: "Authenticator app",
  push: "Push approval",
  security_key: "Security key",
  recovery_code: "Recovery code",
  biometrics: "Biometrics",
  kba: "Security questions",
};

export const METHOD_LABELS = {
  password: "Password",
  passkey: "Passkey",
  oauth: "OAuth",
  sso: "Single sign-on",
  magic_link: "Magic link",
  email_otp: "Email code",
  sms_otp: "SMS code",
};

export const FACTOR_LABELS = {
  passkey: "Passkey",
  security_key: "Security key",
  totp: "Authenticator app",
  push: "Push approval",
  sms: "SMS",
  email: "Email",
  recovery_codes: "Recovery code",
};

const AGENT_NAMES = new Map(KNOWN_AGENTS.map(([id, name]) => [id, name]));
const DETECTOR_LABELS = new Map([
  ...Object.entries(SPLIT_LABELS),
  ...SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id, label]) => [id, label])),
]);

const DETECTION_LABELS = {
  obvious: "Obvious bots",
  automation: "Disguised bots",
  scripted: "Scripted clicks",
  behavior: "Robotic movement",
};

export function reasonLabel(r) {
  if (!r) return "";
  if (r.startsWith("allowed:signal:"))
    return `Allowed by ${reasonLabel(r.slice(8))}`;
  if (r.startsWith("allowed:agent:"))
    return `Allowed as ${AGENT_NAMES.get(r.slice(14)) ?? r.slice(14)}`;
  if (r.startsWith("allowed:detection:"))
    return `Allowed by ${DETECTION_LABELS[r.slice(18)] ?? r.slice(18)}`;
  if (r.startsWith("rule:")) return `Rule ${r.slice(5)}`;
  if (r.startsWith("allowed:")) return `Allowed by ${r.slice(8)}`;
  if (r.startsWith("signal:"))
    return (
      SIGNAL_LABELS[r.slice(7)] ??
      (r.startsWith("signal:custom_")
        ? r
            .slice(14)
            .replaceAll("_", " ")
            .replace(/^./, (c) => c.toUpperCase())
        : (DETECTOR_LABELS.get(r.slice(7)) ??
          r
            .slice(7)
            .replaceAll("_", " ")
            .replace(/^./, (c) => c.toUpperCase())))
    );
  if (r.startsWith("auth:"))
    return `Authentication: ${AUTH_LABELS[r.slice(5)] ?? r.slice(5)}`;
  if (r.startsWith("trigger:")) {
    const [event, status] = r.slice(8).split(":");
    return `Challenged after ${(EVENT_LABELS[event] ?? event).toLowerCase()} ${status}`;
  }
  if (r.startsWith("harder_x")) return `Puzzle ×${r.slice(8)}`;
  if (r.startsWith("harder:"))
    return `Harder puzzle: ${HARDER[r.slice(7)] ?? r.slice(7)}`;
  if (r.startsWith("observe_harder:"))
    return `Would make the puzzle harder: ${HARDER[r.slice(15)] ?? r.slice(15)}`;
  if (r.startsWith("method:"))
    return `Method: ${METHOD_LABELS[r.slice(7)] ?? r.slice(7)}`;
  if (r.startsWith("factor:"))
    return `Factor: ${FACTOR_LABELS[r.slice(7)] ?? r.slice(7)}`;
  return REASONS[r] ?? r;
}
