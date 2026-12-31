import {
  reasonLabel as baseReason,
  SIGNAL_LABELS,
} from "../../../src/policy/reasons.js";
import { SPLIT_LABELS } from "../../../src/policy/split-signals.js";
import { api } from "./api.js";

export const ruleNames = $state({ key: null, loaded: false, names: {} });

const rulesInFlight = new Map();

export function fetchRules(siteKey) {
  let request = rulesInFlight.get(siteKey);
  if (!request) {
    request = api("GET", `/keys/${siteKey}/rules`).finally(() =>
      rulesInFlight.delete(siteKey),
    );
    rulesInFlight.set(siteKey, request);
  }
  return request.then((r) => structuredClone(r));
}

export function loadRuleNames(siteKey) {
  if (!siteKey || ruleNames.key === siteKey) return;
  ruleNames.key = siteKey;
  ruleNames.loaded = false;
  ruleNames.names = {};
  fetchRules(siteKey).then((r) => {
    if (ruleNames.key === siteKey && Array.isArray(r)) setRuleNames(siteKey, r);
  });
}

export function setRuleNames(siteKey, rules) {
  ruleNames.key = siteKey;
  ruleNames.loaded = true;
  ruleNames.names = Object.fromEntries(
    rules.filter((x) => x.name).map((x) => [x.id, x.name]),
  );
}

export const addRuleNames = (rules) => {
  for (const r of rules) ruleNames.names[r.id] ??= r.name;
};

export const ruleName = (id) => ruleNames.names[id];

const RANDOM_ID = /^r_[0-9a-f]{12}$/;

export const ruleLabel = (id) =>
  ruleNames.names[id] ??
  (RANDOM_ID.test(id) ? (ruleNames.loaded ? "Deleted rule" : "Rule") : id);

const GATE_REASONS = { trapped: "Trapped crawler" };

export const reasonLabel = (r) =>
  r?.startsWith("rule:")
    ? ruleNames.names[r.slice(5)]
      ? `${ruleNames.names[r.slice(5)]} rule`
      : ruleLabel(r.slice(5))
    : (GATE_REASONS[r] ?? baseReason(r));

class Catalog {
  loaded = $state(false);
  fields = $state({});
  ops = $state.raw({});
  actions = $state.raw([]);
  signals = $state.raw([]);
  defaultOff = $state.raw([]);
  agents = $state.raw([]);
  signedAgents = $state.raw([]);
  risk = $state.raw({ weights: {}, weakCap: 0.6, threshold: 0.75 });
  webhookTriggers = $state.raw([]);
  webhookInstanceTriggers = $state.raw();
  webhookDigests = $state.raw([]);
  webhookMinCounts = $state.raw([]);
  webhookServices = $state.raw([]);
}

export const catalog = new Catalog();

const agentNames = $derived(new Map(catalog.agents));
const signalsById = $derived(
  new Map(
    catalog.signals.flatMap((g) =>
      g.signals.map(([id, text, strength]) => [
        id,
        { id, text, strength, group: g.label },
      ]),
    ),
  ),
);

let pending;
export function loadCatalog() {
  pending ??= api("GET", "/policy/catalog").then((c) => {
    if (c?.error) {
      pending = null;
      return catalog;
    }
    Object.assign(catalog, c, { loaded: true });
    return catalog;
  });
  return pending;
}

export const agentName = (id) => agentNames.get(id) ?? id;

const EMAIL_SIGNALS = {
  disposable: "disposable_email_domain",
  relay: "relay_email",
  subaddress: "subaddressed_email",
  alias: "multiple_aliases_per_email",
  generated: "generated_email",
  invalid: "invalid_email",
  unreachable: "unreachable_email",
  fraudulent: "fraudulent_email_domain",
  lowQuality: "low_quality_email",
};

export function signalInfo(flag) {
  const known = signalsById.get(flag);
  if (known) return known;
  if (SPLIT_LABELS[flag])
    return {
      id: flag,
      text: SPLIT_LABELS[flag],
      group: "Headless browser detection",
    };
  if (flag.startsWith("signal:")) {
    const id = flag.slice(7);
    return {
      id: flag,
      text:
        SIGNAL_LABELS[id] ??
        id.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()),
      group: "Account",
    };
  }
  if (flag.startsWith("email:")) {
    const label = SIGNAL_LABELS[EMAIL_SIGNALS[flag.slice(6)]] ?? flag.slice(6);
    return {
      id: flag,
      text: `Email check: ${label.toLowerCase()}`,
      group: "Email checks",
    };
  }
  if (flag.startsWith("agent:"))
    return {
      id: flag,
      text: `AI agent: ${agentName(flag.slice(6))}`,
      group: "AI agents",
    };
  if (flag.startsWith("rule:"))
    return {
      id: flag,
      text: `Matched rule: ${ruleLabel(flag.slice(5))}`,
      group: "Rules",
    };
  if (flag.startsWith("metric:")) {
    const [id, value] = flag.slice(7).split("=");
    return {
      id: flag,
      text: `${catalog.fields[`metric:${id}`]?.label ?? id} was ${value}`,
      group: "Metrics",
      metric: id,
      value: Number(value),
    };
  }
  if (flag.startsWith("account:"))
    return { id: flag, text: reasonLabel(flag.slice(8)), group: "Account" };
  if (flag.startsWith("method:"))
    return {
      id: flag,
      text: `Used ${METHOD_NAMES[flag.slice(7)] ?? flag.slice(7)}`,
      group: "Account",
    };
  if (flag.startsWith("factor:"))
    return {
      id: flag,
      text: `Confirmed with ${FACTOR_NAMES[flag.slice(7)] ?? flag.slice(7)}`,
      group: "Account",
    };
  if (flag.startsWith("leaked:"))
    return {
      id: flag,
      text: `Leaked ${flag.slice(7) === "pair" ? "credentials" : flag.slice(7)}`,
      group: "Account",
    };
  if (flag.startsWith("harder:") || flag.startsWith("observe_harder:"))
    return { id: flag, text: reasonLabel(flag), group: "Account" };
  if (flag.startsWith("account_observe:"))
    return {
      id: flag,
      text: `Would have ${flag.slice(16) === "deny" ? "blocked it" : "asked for a code"}`,
      group: "Account",
    };
  return { id: flag, text: reasonLabel(flag) };
}

export const isRiskFlag = (flag) =>
  !/^(rule|method|factor|metric|harder|observe_harder|account_observe):/.test(
    flag,
  );

export const METHOD_NAMES = {
  password: "a password",
  passkey: "a passkey",
  oauth: "a social login",
  sso: "single sign-on",
  magic_link: "a magic link",
  email_otp: "an email code",
  sms_otp: "an SMS code",
};

export const FACTOR_NAMES = {
  passkey: "a passkey",
  security_key: "a security key",
  totp: "an authenticator app",
  push: "a push prompt",
  sms: "an SMS code",
  email: "email",
  email_link: "an email link",
  email_code: "an email code",
  sms_code: "an SMS code",
  recovery_codes: "a recovery code",
};

export const SENSITIVE_EVENT_NAMES = {
  password_change: "Password change",
  email_change: "Email change",
  phone_change: "Phone change",
  mfa_change: "Two-factor change",
  recovery: "Account recovery",
  oauth_link: "Linked sign-in",
};

export const OUTCOMES = {
  pass: { label: "Passed", icon: "check", color: "var(--chart-3)" },
  allowed: { label: "Allowed", icon: "check", color: "var(--chart-3)" },
  flagged: { label: "Flagged", icon: "flag", color: "var(--warning)" },
  fail: { label: "Failed", icon: "x", color: "var(--faint-foreground)" },
  block: { label: "Blocked", icon: "ban", color: "var(--destructive)" },
  limit: { label: "Rate limited", icon: "hourglass", color: "var(--violet)" },
  challenge: {
    label: "Asked for a code",
    icon: "passcode",
    color: "var(--warning)",
  },
};

export const EVENT_TYPES = {
  challenge: "Challenge",
  redeem: "Redeem",
  siteverify: "Siteverify",
  account: "Account",
  gate: "Gate",
};
