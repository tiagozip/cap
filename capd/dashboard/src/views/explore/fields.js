import { pawName } from "../../../../src/policy/pawname.js";
import { EVENT_LABELS, SIGNAL_LABELS } from "../../../../src/policy/reasons.js";
import {
  EVENT_TYPES,
  FACTOR_NAMES,
  METHOD_NAMES,
  OUTCOMES,
  reasonLabel,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { countryName } from "../../lib/geo.js";
import {
  ACCOUNT_EVENTS,
  eventSentence,
  FILTER_LABELS,
  filterValueLabel,
  splitFilter,
} from "../events/labels.js";

export const RANGES = [
  { id: "1h", short: "1h", label: "Past hour", long: "the last hour" },
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
  { id: "1y", short: "1y", label: "Past year", long: "the last year" },
  { id: "all", short: "All", label: "All time", long: "the full history" },
];

export const FIELD_LABELS = {
  ...FILTER_LABELS,
  action: "Event",
  outcome: "Outcome",
  rule: "Rule",
  type: "Source",
  account: "User",
  fp: "Device",
  asn_org: "ISP",
  asn: "ASN",
  os: "Operating system",
  platform: "Device type",
  flag: "Raw flag",
  signal: "Signal",
  id: "Event id",
  ua: "User agent",
  ts: "Time",
  solve_ms: "Solve time in ms",
  agent_verified: "Verified AI agent",
  agent_confidence: "AI agent confidence",
  verdict: "Bot verdict",
  score: "Bot score",
  risk_ato: "Takeover score",
  risk_abuse: "Abuse score",
  list: "List",
};

export const FIELD_GROUPS = [
  ["Event", ["action", "outcome", "rule", "signal", "list", "reason"]],
  ["Scores", ["risk_ato", "risk_abuse", "score"]],
  ["User and device", ["account", "fp", "browser", "os", "platform", "lang"]],
  ["Location and network", ["country", "city", "ip", "asn_org", "asn"]],
  [
    "More fields",
    [
      "type",
      "origin",
      "ua",
      "verdict",
      "agent",
      "agent_confidence",
      "agent_verified",
      "solve_ms",
      "flag",
      "protocol",
      "token_id",
      "id",
    ],
  ],
];

export const FIELD_HINTS = {
  action: "What the user did, like a login that succeeded",
  outcome: "Allowed, asked for a code or blocked",
  rule: "The rule that decided the outcome",
  signal: "Named risk signals, like new device",
  list: "The user, device or IP is on a list",
  reason: "Why Cap answered the way it did",
  account: "Search by email or label",
  fp: "Pawprint",
  asn_org: "Internet provider",
  type: "Account events or captcha traffic",
  flag: "Every flag on the event, unnamed",
};

export const SOURCES = {
  account: "Account event",
  challenge: "Widget challenge",
  redeem: "Widget solve",
  siteverify: "Server token check",
};

export const FIELD_ORDER = [
  "action",
  "outcome",
  "rule",
  "account",
  "list",
  "signal",
  "country",
  "city",
  "ip",
  "asn_org",
  "asn",
  "fp",
  "browser",
  "os",
  "platform",
  "risk_ato",
  "risk_abuse",
  "score",
  "type",
  "reason",
  "origin",
  "lang",
  "agent",
  "verdict",
  "flag",
  "ua",
  "token_id",
  "id",
  "protocol",
  "agent_confidence",
  "agent_verified",
  "solve_ms",
];

export const OP_LABELS = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  nin: "is not one of",
  contains: "contains",
  ncontains: "doesn't contain",
  starts: "starts with",
  ends: "ends with",
  gt: "is more than",
  lt: "is less than",
  between: "is between",
  regex: "matches",
  on: "is on",
  noton: "is not on",
  exists: "is set",
  missing: "is not set",
};

export const GROUPS = {
  none: { label: "Events", one: "Event", total: "events" },
  account: { label: "Users", one: "User", total: "users" },
  fp: { label: "Devices", one: "Device", total: "devices" },
  ip: { label: "IPs", one: "IP", total: "ips" },
  country: { label: "Countries", one: "Country", total: "countries" },
  asn: { label: "ISPs", one: "ISP" },
  browser: { label: "Browsers", one: "Browser" },
  os: { label: "Operating systems", one: "Operating system" },
  action: { label: "Event names", one: "Event name" },
  outcome: { label: "Outcomes", one: "Outcome" },
  rule: { label: "Rules", one: "Rule" },
};

export const BASE_GROUPS = ["none", "account", "fp", "ip", "country"];

export const CHANGE_FLAGS = [
  "signal:new_device",
  "signal:new_country",
  "signal:new_isp",
  "signal:new_os",
  "signal:impossible_travel",
];

export const COLUMNS = {
  time: { label: "Time" },
  policy: { label: "Outcome" },
  changes: {
    label: "Changed",
    title: "New device, country, ISP or operating system, or impossible travel",
  },
  scores: {
    label: "Scores",
    title: "Takeover, abuse and bot scores, 0 to 100",
  },
  event: { label: "Event" },
  user: { label: "User" },
  location: { label: "Location" },
  connection: { label: "Connection" },
  device: { label: "Device" },
  lists: { label: "Lists" },
  signals: { label: "Signals" },
  type: { label: "Source", field: "type" },
  reason: { label: "Reason", field: "reason" },
  origin: { label: "Website", field: "origin" },
  lang: { label: "Language", field: "lang" },
  platform: { label: "Device type", field: "platform" },
  agent: { label: "AI agent", field: "agent" },
  verdict: { label: "Bot verdict", field: "verdict" },
  asn: { label: "ASN", field: "asn" },
  solve: { label: "Solve time" },
  ua: { label: "User agent", field: "ua" },
  token_id: { label: "Token", field: "token_id" },
  id: { label: "Event id", field: "id" },
};

export const DEFAULT_COLUMNS = [
  "time",
  "policy",
  "scores",
  "event",
  "user",
  "location",
  "connection",
  "device",
  "signals",
];

export const POLICY = {
  pass: ["Allowed", "text-foreground"],
  challenge: ["Asked for a code", "font-medium text-warning-ink"],
  block: ["Blocked", "font-medium text-destructive"],
  fail: ["Failed", "text-muted-foreground"],
  limit: ["Rate limited", "font-medium text-violet"],
};

export const RISK_LEVELS = [
  [70, "High risk", "text-destructive", "bg-destructive"],
  [40, "Elevated", "text-warning-ink", "bg-warning"],
  [20, "Notice", "text-foreground", "bg-muted-foreground"],
  [0, "Clean", "text-success-ink", "bg-success"],
];

export const riskLevel = (v) =>
  v == null ? null : RISK_LEVELS.find(([min]) => v >= min);

export const scoreTone = (v) =>
  v == null
    ? "text-faint-foreground"
    : v >= 70
      ? "font-medium text-destructive"
      : v >= 40
        ? "font-medium text-warning-ink"
        : "text-foreground";

const WORDS = {
  ip: "IP",
  isp: "ISP",
  os: "OS",
  vpn: "VPN",
  tor: "Tor",
  http: "HTTP",
};

export const humanize = (id) => {
  const words = String(id).split(/[_:]/).filter(Boolean);
  return words
    .map((w, i) => {
      const fixed = WORDS[w.toLowerCase()];
      if (fixed) return fixed;
      return i ? w : `${w[0].toUpperCase()}${w.slice(1)}`;
    })
    .join(" ");
};

export const signalName = (flag) =>
  flag.startsWith("signal:")
    ? (SIGNAL_LABELS[flag.slice(7)] ?? humanize(flag.slice(7)))
    : signalInfo(flag).text;

export const isSignal = (flag) =>
  flag.startsWith("signal:") ||
  (flag.startsWith("account:") && flag !== "account:proof");

const EVENT_NAMES = {
  ...EVENT_LABELS,
  ...ACCOUNT_EVENTS,
  signup: "Registration",
  custom: "Custom event",
  profile_update: "Profile update",
  profile_reset: "Profile reset",
};

const STATUS = {
  attempt: "attempted",
  attempted: "attempted",
  requested: "requested",
  succeeded: "succeeded",
  failed: "failed",
  stepup: "code entered",
  stepup_refused: "SMS code refused",
  trusted: "second factor confirmed",
};

export const lowerLabel = (s) =>
  /^\p{Lu}\p{Ll}/u.test(s) ? `${s[0].toLowerCase()}${s.slice(1)}` : s;

export function actionName(value) {
  const parts = String(value ?? "").split(":");
  let [event, step, reason] = parts;
  let name = EVENT_NAMES[event] ?? humanize(event || "account event");
  if (event === "custom" && parts.length > 2) {
    name = humanize(parts[1]);
    [, , step, reason] = parts;
  }
  if (!step) return name;
  const status = STATUS[step] ?? humanize(step).toLowerCase();
  if (step === "failed" && reason && reason !== "other")
    return `${name} failed, ${lowerLabel(reasonLabel(reason))}`;
  return `${name} ${status}`;
}

const using = (flags = []) => {
  const method = flags.find((f) => f.startsWith("method:"))?.slice(7);
  if (method) return METHOD_NAMES[method] ?? humanize(method).toLowerCase();
  const factor = flags.find((f) => f.startsWith("factor:"))?.slice(7);
  if (factor) return FACTOR_NAMES[factor] ?? humanize(factor).toLowerCase();
  return null;
};

export function eventName(e) {
  if (e.type !== "account") return eventSentence(e);
  const step = (e.action ?? "").split(":")[1];
  if (step === "stepup") {
    const code = e.flags?.includes("factor:sms") ? "SMS code" : "Email code";
    return `${code} ${e.outcome === "pass" ? "accepted" : "rejected"}`;
  }
  const title = actionName(e.action);
  const how = using(e.flags);
  return how && !/ using |,/.test(title) ? `${title} using ${how}` : title;
}

export const shortHash = (h) => (h ? h.slice(0, 8) : "");

export function valueLabel(field, value, labels = {}) {
  if (value == null || value === "") return "Empty";
  if (field === "signal")
    return signalName(`signal:${String(value).replace(/^signal:/, "")}`);
  if (field === "account") return labels[value] ?? "Unknown user";
  if (field === "list") return labels[value] ?? "A deleted list";
  if (field === "fp") return pawName(value);
  if (field === "type") return SOURCES[value] ?? EVENT_TYPES[value] ?? value;
  if (field === "action") return actionName(value);
  if (field === "outcome") return POLICY[value]?.[0] ?? OUTCOMES[value]?.label;
  if (field === "rule") return labels[value] ?? humanize(value);
  if (field === "country") return countryName(String(value).toUpperCase());
  if (field === "flag") return signalName(String(value));
  if (field === "verdict") return humanize(value);
  if (field === "agent_verified") return value ? "Yes" : "No";
  if (field === "score" || field === "risk_ato" || field === "risk_abuse")
    return String(value);
  return filterValueLabel(field, String(value));
}

export function leafText(leaf, labels) {
  const v = leaf.value;
  if (leaf.op === "exists") return v === false ? OP_LABELS.missing : "";
  if (leaf.op === "between" && Array.isArray(v)) return `${v[0]} and ${v[1]}`;
  if (Array.isArray(v)) {
    const shown = v.slice(0, 2).map((x) => valueLabel(leaf.field, x, labels));
    return v.length > 2
      ? `${shown.join(", ")} and ${v.length - 2} more`
      : shown.join(" or ");
  }
  if (leaf.op === "regex" || leaf.op === "contains" || leaf.op === "ncontains")
    return `"${v}"`;
  if (leaf.op === "starts" || leaf.op === "ends") return `"${v}"`;
  return valueLabel(leaf.field, v, labels);
}

let seq = 0;
export const uid = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptyRoot = () => ({ id: uid(), join: "and", items: [] });

export function toTree(group) {
  const items = group.items
    .map((i) =>
      i.items
        ? i.items.length
          ? toTree(i)
          : null
        : {
            field: i.field,
            op: i.op,
            ...(i.value !== undefined && { value: i.value }),
            ...(i.off && { off: true }),
          },
    )
    .filter(Boolean);
  if (!items.length) return null;
  return {
    [group.join === "or" ? "$or" : "$and"]: items,
    ...(group.off && { off: true }),
  };
}

export function fromTree(tree) {
  const walk = (n) => {
    if (n?.$and || n?.$or)
      return {
        id: uid(),
        join: n.$or ? "or" : "and",
        off: !!n.off,
        items: (n.$and ?? n.$or).map(walk).filter(Boolean),
      };
    if (!n?.field) return null;
    return {
      id: uid(),
      field: n.field,
      op: n.op,
      value: n.value,
      off: !!n.off,
    };
  };
  const root = walk(tree);
  if (!root) return emptyRoot();
  return root.items ? root : { id: uid(), join: "and", items: [root] };
}

export function leafFromFilter(f) {
  const { neg, field, value } = splitFilter(f);
  if (field === "method" || field === "factor")
    return {
      id: uid(),
      field: "flag",
      op: neg ? "neq" : "eq",
      value: `${field}:${value}`,
    };
  if (field === "flag" && value.startsWith("signal:") && !value.includes(","))
    return {
      id: uid(),
      field: "signal",
      op: neg ? "neq" : "eq",
      value: value.slice(7),
    };
  if (field === "flag" && value.includes(","))
    return {
      id: uid(),
      field,
      op: neg ? "nin" : "in",
      value: value.split(","),
    };
  if (field === "action" && !neg && value.split(":").length < 3)
    return {
      id: uid(),
      field,
      op: "starts",
      value: value.includes(":") ? value : `${value}:`,
    };
  return {
    id: uid(),
    field,
    op: neg ? "neq" : "eq",
    value: field === "asn" ? Number(value) : value,
  };
}

export const countActive = (group) =>
  group.items.reduce(
    (a, i) => a + (i.off || group.off ? 0 : i.items ? countActive(i) : 1),
    0,
  );
