import { EVENT_LABELS, SIGNAL_LABELS } from "../../../../src/policy/reasons.js";
import {
  FACTOR_NAMES,
  METHOD_NAMES,
  OUTCOMES,
  reasonLabel,
  ruleLabel,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { countryName } from "../../lib/geo.js";
import {
  ACCOUNT_EVENTS,
  eventSentence,
  FILTER_LABELS,
  filterValueLabel,
} from "../events/labels.js";

export const FIELD_LABELS = {
  ...FILTER_LABELS,
  flag: "Raw flag",
  signal: "Signal",
  id: "Event ID",
  ua: "User agent",
  ts: "Time",
  solve_ms: "Solve time in ms",
  agent_verified: "Verified AI agent",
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
  none: { label: "Events", one: "Event" },
  account: { label: "Users", one: "User" },
  fp: { label: "Devices", one: "Device" },
  ip: { label: "IPs", one: "IP" },
  country: { label: "Countries", one: "Country" },
  asn: { label: "Networks", one: "Network" },
  browser: { label: "Browsers", one: "Browser" },
  os: { label: "Operating systems", one: "Operating system" },
  action: { label: "Event names", one: "Event name" },
  outcome: { label: "Outcomes", one: "Outcome" },
  rule: { label: "Rules", one: "Rule" },
};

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
    title:
      "New device, country, network or operating system, or impossible travel",
  },
  scores: {
    label: "Scores",
    title: "Takeover, abuse and bot scores, 0 to 100",
  },
  event: { label: "Event" },
  user: { label: "User" },
  location: { label: "Location" },
  connection: { label: "IP" },
  device: { label: "Device" },
  lists: { label: "Lists" },
  signals: { label: "Signals" },
  rule: { label: "Rule", field: "rule" },
  city: { label: "City", field: "city" },
  isp: { label: "Network", field: "asn_org" },
  fp: { label: "Device ID", field: "fp" },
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
  id: { label: "Event ID", field: "id" },
};

export const ANSWERS = {
  pass: ["Allowed", "text-foreground"],
  challenge: ["Asked for a code", "font-medium text-warning-ink"],
  block: ["Blocked", "font-medium text-destructive"],
  fail: ["Failed", "text-muted-foreground"],
  limit: ["Rate limited", "font-medium text-violet"],
};

export const outcomeWord = (outcome) =>
  ANSWERS[outcome] ?? [OUTCOMES[outcome]?.label ?? outcome, "text-foreground"];

const RISK_LEVELS = [
  [70, "High risk", "text-destructive", "bg-destructive"],
  [40, "Elevated", "text-warning-ink", "bg-warning"],
  [20, "Low", "text-foreground", "bg-muted-foreground"],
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
  isp: "Network",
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

export const signalName = (flag) => {
  if (flag.startsWith("signal:"))
    return SIGNAL_LABELS[flag.slice(7)] ?? humanize(flag.slice(7));
  const { text } = signalInfo(flag);
  return /^[a-z]+(_[a-z]+)+$/.test(text) ? humanize(text) : text;
};

export const isSignal = (flag) =>
  flag.startsWith("signal:") ||
  (flag.startsWith("account:") && flag !== "account:proof");

const EVENT_NAMES = {
  ...EVENT_LABELS,
  ...ACCOUNT_EVENTS,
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

export function valueLabel(field, value, labels = {}) {
  if (value == null || value === "") return "Empty";
  if (field === "signal")
    return signalName(`signal:${String(value).replace(/^signal:/, "")}`);
  if (field === "account") return labels[value] ?? "Unknown user";
  if (field === "list") return labels[value] ?? "A deleted list";
  if (field === "action") return actionName(value);
  if (field === "outcome") return outcomeWord(value)[0];
  if (field === "rule") {
    const label = labels[value] ?? ruleLabel(value);
    return label === value ? humanize(value) : label;
  }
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

export function prune(n) {
  if (!n || n.off) return null;
  const kids = n.$and ?? n.$or;
  if (!kids) return n;
  const items = kids.map(prune).filter(Boolean);
  return items.length ? { [n.$or ? "$or" : "$and"]: items } : null;
}

export function fromTree(tree) {
  const walk = (n) => {
    if (Array.isArray(n?.$and ?? n?.$or))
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
