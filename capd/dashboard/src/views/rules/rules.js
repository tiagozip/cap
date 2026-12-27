import { agentName, catalog, signalInfo } from "../../lib/catalog.svelte.js";
import { isListField } from "../../polish/protection/impact.js";

export const OP_LABELS = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  not_in: "is not one of",
  contains: "contains",
  not_contains: "doesn't contain",
  starts_with: "starts with",
  matches: "matches regex",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  exists: "is present",
  not_exists: "is missing",
  in_list: "is on list",
  not_in_list: "is not on list",
  has: "includes",
  not_has: "doesn't include",
  is_true: "is yes",
  is_false: "is no",
};

export const NO_VALUE_OPS = ["exists", "not_exists", "is_true", "is_false"];

export const ACTION_LABELS = {
  allow: "Allow",
  flag: "Flag",
  challenge: "Ask for a code",
  block: "Block",
  harder: "Harder puzzle",
};

export const ACTION_ORDER = Object.keys(ACTION_LABELS);

export const WEBHOOK_CONDITIONS = {
  all: [
    "Every event",
    "Each challenge, solve and token check",
    "Traffic",
    "activity",
  ],
  challenge: [
    "Every challenge",
    "A visitor's browser asked for a puzzle",
    "Traffic",
    "radar",
  ],
  solve: [
    "Every passed solve",
    "A visitor solved the puzzle and got a token",
    "Traffic",
    "check",
  ],
  siteverify: [
    "Every token check",
    "Your backend called siteverify",
    "Traffic",
    "eye",
  ],
  block: [
    "Blocked requests",
    "Rules, lists or detection blocked the request",
    "Problems",
    "ban",
  ],
  fail: [
    "Failed solves",
    "Wrong answers, expired or reused challenges",
    "Problems",
    "x",
  ],
  limit: [
    "Rate-limited requests",
    "A visitor went over the rate limit",
    "Problems",
    "clock",
  ],
  siteverify_fail: [
    "Failed token checks",
    "Your backend sent a token that didn't verify",
    "Problems",
    "x",
  ],
  flagged: [
    "Solves with risk flags",
    "Passed, but a detection signal fired",
    "Detection",
    "flag",
  ],
  score: [
    "Risk score over a value",
    "Behavior scoring rated the solve as risky",
    "Detection",
    "trendUp",
  ],
  agent: [
    "AI agents",
    "A known AI agent or browser solved",
    "Detection",
    "bot",
  ],
  reason: [
    "Specific reasons",
    "Pick the block and failure reasons you care about",
    "Detection",
    "info",
  ],
  rule: [
    "Rule matches",
    "Any rule, or only the ones you pick",
    "Rules",
    "rules",
  ],
  account_failed: [
    "Failed logins",
    "Your site reported a wrong password or unknown account",
    "Accounts",
    "user",
  ],
  account_challenge: [
    "Logins asked for a code",
    "Cap told your site to ask for an email code or confirmation",
    "Accounts",
    "shield",
  ],
  account_stepup: [
    "Email codes entered",
    "Someone entered a step-up code, right or wrong",
    "Accounts",
    "key",
  ],
  account_attack: [
    "Login attacks",
    "Credential stuffing or one network trying many accounts, at most every 15 minutes",
    "Accounts",
    "ban",
  ],
  account_sensitive: [
    "Sensitive account changes",
    "A password, email, phone, two-factor, recovery or linked sign-in change",
    "Accounts",
    "edit",
  ],
  account_sms_fraud: [
    "SMS toll fraud",
    "Cap refused texts for a suspicious IP or network, at most every 15 minutes",
    "Accounts",
    "ban",
  ],
  account_send_held: [
    "Email or SMS bombing",
    "Cap held sign-in links or codes asked for too often, at most every 15 minutes",
    "Accounts",
    "clock",
  ],
  account_proof: [
    "Owner proved with a second factor",
    "A passkey, security key, authenticator app, push or SMS check passed",
    "Accounts",
    "check",
  ],
  entity_blocked: [
    "Blocked",
    "A user, email, device, IP or range was blocked in this project",
    "Bans",
    "ban",
  ],
  entity_unblocked: [
    "Unblocked",
    "A block or challenge in this project was removed",
    "Bans",
    "check",
  ],
  entity_challenged: [
    "Asked for a code",
    "A user, device or IP was put on this project's challenge list",
    "Bans",
    "shield",
  ],
  review_done: [
    "Review agent finished",
    "How many users it looked at and what it suggests",
    "Accounts",
    "bot",
  ],
  login: [
    "Dashboard sign-ins",
    "Someone signed in with the admin key or the sign-in proxy",
    "Access",
    "key",
  ],
  login_failed: [
    "Failed sign-in attempts",
    "Someone tried a wrong admin key",
    "Access",
    "shield",
  ],
  access: [
    "API keys, MCP apps and share links",
    "Created, revoked or reset",
    "Access",
    "share",
  ],
  keys: [
    "Site key, rule and list changes",
    "Keys created or deleted, settings, rules, lists and blocks",
    "Changes",
    "rules",
  ],
  list_items: [
    "List entries",
    "Entries added to or removed from a list",
    "Changes",
    "list",
  ],
  settings: [
    "Server setting changes",
    "Rate limits, CORS, IP database, analytics and more",
    "Changes",
    "settings",
  ],
  automation: [
    "Anything MCP apps or API keys change",
    "Every change that didn't come from the dashboard",
    "Changes",
    "bot",
  ],
  config_changed: [
    "Every change, with who made it",
    "Settings, rules, blocks, lists and webhooks, the same entries as History",
    "Changes",
    "edit",
  ],
  update: ["New capd versions", "A newer release is out", "Updates", "refresh"],
  security: [
    "Security advisories",
    "A published advisory affects this version",
    "Updates",
    "shield",
  ],
};

export const TRIGGER_LABELS = Object.fromEntries(
  Object.entries(WEBHOOK_CONDITIONS).map(([id, [label]]) => [id, label]),
);

export const VERDICTS = [
  "ok",
  "suspicious",
  "automated",
  "agent",
  "no_interaction",
  "missing",
];

const lowerFirst = (s) =>
  /^[A-Z][a-z]/.test(s) ? `${s[0].toLowerCase()}${s.slice(1)}` : s;

const anyAgent = (c) =>
  (c.field === "agent" && c.op === "neq" && !c.value) ||
  (c.field === "flag" && c.op === "has" && c.value === "agent:*");

const shortLabel = (label) => {
  if (!label) return label;
  const i = label.search(/,? such as /);
  return i === -1 ? label : label.slice(0, i);
};

const signalName = (field, value) => {
  if (String(value).endsWith("*")) return value;
  return signalInfo(field === "flag" ? value : `signal:${value}`).text;
};

export function conditionText(c, lists) {
  if (anyAgent(c)) return "an AI agent was detected";
  if (isListField(c.field) && (c.op === "in_list" || c.op === "not_in_list"))
    return `the ${c.field === "list" ? "device" : "user"} is ${c.op === "in_list" ? "on" : "not on"} the ${lists.find((l) => l.id === c.value)?.name ?? c.value} list`;
  const f = catalog.fields[c.field];
  const name =
    c.field === "header"
      ? `the ${c.header} header`
      : c.field === "account_property"
        ? `the ${c.header} property`
        : c.field === "connector_value"
          ? c.header
          : lowerFirst(shortLabel(f?.label) ?? c.field);
  let value = c.value;
  if (isListField(c.field))
    value = lists.find((l) => l.id === c.value)?.name ?? c.value;
  else if (c.field === "agent")
    value = c.value ? agentName(c.value) : "any agent";
  else if (["flag", "account_signal"].includes(c.field) && value)
    value = signalName(c.field, value);
  else if (Array.isArray(value)) value = value.join(", ");
  return `${name} ${OP_LABELS[c.op] ?? c.op}${value != null && value !== "" ? ` ${value}` : ""}`;
}

export const groupText = ({ match, conditions }, lists) =>
  conditions
    .map((c) => conditionText(c, lists))
    .join(match === "any" ? " or " : " and ");

const FIELD_ICONS = {
  ip: "globe",
  country: "flag",
  asn: "affiliate",
  asn_org: "affiliate",
  origin: "link",
  header: "code",
  ua: "code",
  browser: "globe",
  os: "monitor",
  platform: "monitor",
  score: "pointer",
  verdict: "pointer",
  agent: "bot",
  agent_confidence: "bot",
  agent_verified: "bot",
  flag: "flag",
  account_signal: "radar",
  email_domain: "inbox",
};
const STAGE_ICONS = { account: "user", request: "globe", result: "shield" };
const VALUES_SHOWN = 3;
const CONDITIONS_SHOWN = 4;
const EXCEPTIONS_SHOWN = 2;

const conditionPieces = (c, lists) => {
  const { field, op, value } = conditionParts(c, lists);
  const list = isListField(c.field) && lists.find((l) => l.id === c.value);
  const chip = {
    icon: list
      ? null
      : (FIELD_ICONS[c.field] ??
        STAGE_ICONS[catalog.fields[c.field]?.stage] ??
        "rules"),
    text: field.replace(/ from 0 to 100$/, ""),
  };
  const values = list
    ? [{ icon: "list", id: list.id, text: list.name }]
    : Array.isArray(c.value)
      ? c.value.map((text) => ({ text: String(text) }))
      : value
        ? [{ text: value }]
        : [];
  const more = values.length - VALUES_SHOWN;
  return [
    ...(list ? [`the ${field.toLowerCase()} ${op}`] : [chip, op]),
    ...values.slice(0, VALUES_SHOWN).map((v) => ({ ...v, value: true })),
    ...(more > 0 ? [`and ${more} more`] : []),
  ];
};

const groupPieces = ({ match, conditions }, lists) => {
  const more = conditions.length - CONDITIONS_SHOWN;
  return [
    ...conditions
      .slice(0, CONDITIONS_SHOWN)
      .flatMap((c, i) => [
        ...(i ? [match === "any" ? "or" : "and"] : []),
        ...conditionPieces(c, lists),
      ]),
    ...(more > 0
      ? [
          `${match === "any" ? "or" : "and"} ${more} more ${more === 1 ? "condition" : "conditions"}`,
        ]
      : []),
  ];
};

export const rulePieces = (r, lists) => {
  const unless = r.unless ?? [];
  const more = unless.length - EXCEPTIONS_SHOWN;
  const [first, ...rest] = [
    ...groupPieces(r, lists),
    ...unless
      .slice(0, EXCEPTIONS_SHOWN)
      .flatMap((g) => ["unless", ...groupPieces(g, lists)]),
    ...(more > 0
      ? [`and ${more} more ${more === 1 ? "exception" : "exceptions"}`]
      : []),
  ];
  return [
    first.text ? first : first[0].toUpperCase() + first.slice(1),
    ...rest,
  ];
};

export const ruleSentence = (r, lists) => {
  const verb =
    r.action === "harder"
      ? `Make the puzzle ${r.factor ?? 2}× harder`
      : ACTION_LABELS[r.action];
  const unless = (r.unless ?? []).map((g) => groupText(g, lists));
  return `${verb} when ${groupText(r, lists)}${unless.length ? ` unless ${unless.join(" or ")}` : ""}`;
};

const VERB =
  /^(?:(?:always )?(?:allow|bypass)|block|flag|challenge|ask for a code|harder puzzles?|make the puzzle \d+× harder)(?: (?:when|for|on|from))?(?: the)? /i;

export const subjectOf = (name) => {
  const rest = name.replace(VERB, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : name;
};

export function conditionParts(c, lists) {
  if (anyAgent(c)) return { field: "AI agent", op: "is present" };
  if (isListField(c.field) && (c.op === "in_list" || c.op === "not_in_list"))
    return {
      field: c.field === "list" ? "Device" : "User",
      op: c.op === "in_list" ? "is on" : "isn't on",
      value: lists.find((l) => l.id === c.value)?.name ?? c.value,
      list: true,
    };
  const f = catalog.fields[c.field];
  const field =
    c.field === "header"
      ? `${c.header} header`
      : c.field === "account_property"
        ? `${c.header} property`
        : c.field === "connector_value"
          ? c.header
          : (shortLabel(f?.label) ?? c.field);
  const op = OP_LABELS[c.op] ?? c.op;
  if (NO_VALUE_OPS.includes(c.op)) return { field, op };
  let value = c.value;
  if (isListField(c.field))
    value = lists.find((l) => l.id === c.value)?.name ?? c.value;
  else if (c.field === "agent")
    value = c.value ? agentName(c.value) : "any agent";
  else if (["flag", "account_signal"].includes(c.field) && value)
    value = signalName(c.field, value);
  else if (Array.isArray(value)) value = value.join(", ");
  return {
    field,
    op,
    value: value == null || value === "" ? null : String(value),
    mono: ["ip", "ua", "header", "visitor"].includes(c.field),
    list: isListField(c.field),
  };
}

export const actionLabel = (r) =>
  r.action === "harder"
    ? `${ACTION_LABELS.harder} ×${r.factor ?? 2}`
    : ACTION_LABELS[r.action];

export const shortField = (label) => label.split(", such as ")[0];
