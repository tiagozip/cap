import { CONNECTOR_SIGNALS } from "../account/connector-catalog.js";
export const COLUMNS = [
  ["id", "string"],
  ["ts", "int"],
  ["site_key", "string"],
  ["type", "string"],
  ["outcome", "string"],
  ["reason", "string"],
  ["ip", "string"],
  ["country", "string"],
  ["asn", "int"],
  ["asn_org", "string"],
  ["ua", "string"],
  ["browser", "string"],
  ["os", "string"],
  ["platform", "string"],
  ["origin", "string"],
  ["lang", "string"],
  ["fp", "string"],
  ["protocol", "string"],
  ["solve_ms", "nint"],
  ["score", "nfloat"],
  ["verdict", "string"],
  ["agent", "string"],
  ["agent_confidence", "string"],
  ["agent_verified", "int"],
  ["flags", "array"],
  ["rule", "string"],
  ["token_id", "string"],
  ["city", "string"],
  ["lat", "nfloat"],
  ["lon", "nfloat"],
  ["account", "string"],
  ["action", "string"],
  ["risk_ato", "nint"],
  ["risk_abuse", "nint"],
  ["path", "string"],
  ["tz", "string"],
  ["flag_details", "array"],
];

export const COLUMN_NAMES = COLUMNS.map(([name]) => name);

export const EVENT_TYPES = [
  "challenge",
  "redeem",
  "siteverify",
  "account",
  "gate",
];
export const OUTCOMES = ["pass", "fail", "block", "limit", "challenge"];

const LET_IN_BUT_FAILED =
  "type = 'account' AND outcome = 'pass' AND action LIKE '%:failed%'";
export const RESULT = `(CASE WHEN ${LET_IN_BUT_FAILED} THEN 'fail' ELSE outcome END)`;
export const SCORED = "type = 'redeem' AND outcome IN ('pass', 'block')";
export const resultOf = (e) =>
  e.type === "account" && e.outcome === "pass" && e.action?.includes(":failed")
    ? "fail"
    : e.outcome;

export const FILTER_FIELDS = new Set([
  "bot",
  "type",
  "outcome",
  "reason",
  "ip",
  "country",
  "city",
  "asn",
  "asn_org",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "fp",
  "protocol",
  "verdict",
  "agent",
  "agent_confidence",
  "rule",
  "token_id",
  "flag",
  "account",
  "action",
  "path",
]);

export const TOP_DIMENSIONS = new Set([
  "country",
  "city",
  "asn",
  "asn_org",
  "ip",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "reason",
  "verdict",
  "agent",
  "rule",
  "fp",
  "flag",
  "action",
  "path",
]);

const MAX_INT = { risk_ato: 100, risk_abuse: 100 };

const MAX_LEN = {
  ua: 512,
  reason: 64,
  origin: 255,
  asn_org: 128,
  rule: 64,
  path: 255,
  tz: 64,
};

export function normalizeEvent(raw) {
  const event = {};
  for (const [name, kind] of COLUMNS) {
    const value = raw[name];
    if (kind === "string") {
      const s = value == null ? "" : String(value);
      event[name] = s.slice(0, MAX_LEN[name] ?? 96);
    } else if (kind === "int") {
      const n = Math.trunc(Number(value));
      event[name] = Number.isFinite(n) ? n : 0;
    } else if (kind === "nint") {
      const n = Math.trunc(Number(value));
      event[name] =
        value == null || value === "" || !Number.isFinite(n)
          ? null
          : Math.min(MAX_INT[name] ?? Number.MAX_SAFE_INTEGER, Math.max(0, n));
    } else if (kind === "nfloat") {
      const n = Number(value);
      event[name] = value == null || !Number.isFinite(n) ? null : n;
    } else {
      event[name] = Array.isArray(value)
        ? [...new Set(value.map(String))].slice(0, 32)
        : [];
    }
  }
  return event;
}

export function presentEvent(row) {
  const out = {};
  for (const [name, kind] of COLUMNS) {
    const value = row[name];
    if (kind === "array") {
      out[name] = Array.isArray(value)
        ? value
        : typeof value === "string"
          ? JSON.parse(value || "[]")
          : [];
    } else if (kind === "string") {
      out[name] = value === "" || value == null ? null : value;
    } else if (kind === "int") {
      out[name] = Number(value) || 0;
    } else {
      out[name] = value == null ? null : Number(value);
    }
  }
  out.agent_verified = out.agent_verified === 1;
  out.asn = out.asn || null;
  out.outcome = resultOf(out);
  return out;
}

export const siteKeyIn = (ps, siteKey) =>
  Array.isArray(siteKey) && siteKey.length > 1
    ? `site_key IN (${siteKey.map((k) => ps.add(k)).join(", ")})`
    : `site_key = ${ps.add([siteKey].flat()[0])}`;

export const SIGNALS = [
  "new_device",
  "new_country",
  "new_isp",
  "new_os",
  "new_language",
  "new_device_type",
  "impossible_travel",
  "timezone_area_mismatch",
  "carrier_ip_country_mismatch",
  "multiple_accounts_per_device",
  "multiple_aliases_per_email",
  "account_ring",
  "credential_stuffing",
  "high_activity_account",
  "high_activity_device",
  "busy_network_browser",
  "busy_ip",
  "blocked_user_ip",
  "high_activity_ip",
  "bot_behavior",
  "headless_browser",
  "http_client_library",
  "web_crawler",
  "spoofed_device",
  "solver_browser_changed",
  "solver_network_changed",
  "emulated_device",
  "replayed_device_data",
  "missing_device_data",
  "invalid_device_data",
  "missing_headers",
  "proxy_ip",
  "residential_proxy",
  "vpn_access",
  "tor_ip",
  "datacenter_ip",
  "abuse_ip",
  "disposable_email_domain",
  "fraudulent_email_domain",
  "generated_email",
  "invalid_email",
  "low_quality_email",
  "unreachable_email",
  "relay_email",
  "subaddressed_email",
  ...Object.keys(CONNECTOR_SIGNALS).filter(
    (s) => !["abuse_ip", "residential_proxy"].includes(s),
  ),
];

export const ENUMS = {
  type: EVENT_TYPES,
  outcome: OUTCOMES,
  verdict: ["ok", "suspicious", "automated", "agent"],
  platform: ["Desktop", "Phone", "Tablet"],
  signal: SIGNALS,
};
