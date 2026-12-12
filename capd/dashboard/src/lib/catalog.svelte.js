import { reasonLabel } from "../../../src/policy/reasons.js";
import { api } from "./api.js";

export { reasonLabel };

export const catalog = $state({
  loaded: false,
  fields: {},
  ops: {},
  actions: [],
  signals: [],
  defaultOff: [],
  agents: [],
  signedAgents: [],
  risk: { weights: {}, weakCap: 0.6, threshold: 0.75 },
  webhookTriggers: [],
  webhookDigests: [],
  webhookMinCounts: [],
  webhookServices: [],
});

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

export const agentName = (id) =>
  catalog.agents.find(([a]) => a === id)?.[1] ?? id;

export function signalInfo(flag) {
  for (const g of catalog.signals) {
    const s = g.signals.find(([id]) => id === flag);
    if (s) return { id: s[0], text: s[1], strength: s[2], group: g.label };
  }
  if (flag.startsWith("agent:"))
    return {
      id: flag,
      text: `AI agent: ${agentName(flag.slice(6))}`,
      group: "AI agents",
    };
  if (flag.startsWith("rule:"))
    return { id: flag, text: `Matched rule ${flag.slice(5)}`, group: "Rules" };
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
      text: `Signed in with ${METHOD_NAMES[flag.slice(7)] ?? flag.slice(7)}`,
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
      text: `Would have ${flag.slice(16) === "deny" ? "denied" : "asked for a code"}`,
      group: "Account",
    };
  return { id: flag, text: flag };
}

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
  pass: { label: "Passed", icon: "check" },
  fail: { label: "Failed", icon: "x" },
  block: { label: "Blocked", icon: "ban" },
  limit: { label: "Rate limited", icon: "clock" },
  challenge: { label: "Step-up", icon: "shield" },
};

export const EVENT_TYPES = {
  challenge: "Challenge",
  redeem: "Redeem",
  siteverify: "Siteverify",
  account: "Account",
  gate: "Gate",
};
