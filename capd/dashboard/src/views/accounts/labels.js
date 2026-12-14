import { reasonLabel } from "../../lib/catalog.svelte.js";

export const METHODS = {
  password: "Password",
  passkey: "Passkey",
  oauth: "OAuth",
  sso: "Single sign-on",
  magic_link: "Magic link",
  email_otp: "Email code",
  sms_otp: "SMS code",
};

export const FACTORS = {
  passkey: "Passkey",
  security_key: "Security key",
  totp: "Authenticator app",
  push: "Push approval",
  sms: "SMS",
  email: "Email",
  email_link: "Email link",
  email_code: "Email code",
  sms_code: "SMS code",
};

export const RISKS = {
  denied: ["Denied by a rule", "danger"],
  asked_code: ["Asked for a code", "warning"],
  would_ask: ["Would ask for a code", "brand"],
  failing: ["Failing logins", "warning"],
  quiet: ["Quiet", null],
};

const EVENTS = {
  login: "Login",
  signup: "Signup",
  password_reset: "Password reset",
  custom: "Account action",
};

const lowerFirst = (s) =>
  /^[A-Z][a-z]/.test(s) ? `${s[0].toLowerCase()}${s.slice(1)}` : s;

export const methodLabel = (v) => METHODS[v] ?? v.replaceAll("_", " ");
export const factorLabel = (v) => FACTORS[v] ?? v.replaceAll("_", " ");

export function sessionTitle(s) {
  const name = EVENTS[s.event] ?? "Account action";
  if (s.result === "failed")
    return s.failure && s.failure !== "other"
      ? `${name} failed: ${lowerFirst(reasonLabel(s.failure))}`
      : `${name} failed`;
  if (s.result === "succeeded") return `${name} succeeded`;
  if (s.trusted) return `${name} confirmed by your second factor`;
  if (!s.decision && s.code.result) return "Email code checked";
  return `${name} checked, no result reported`;
}

export function decisionOf(s) {
  if (s.decision === "block") return ["Denied by a rule", "text-destructive"];
  if (s.decision === "challenge")
    return ["Asked for a code", "text-warning-ink"];
  if (s.observed === "challenge")
    return ["Would have asked for a code", "text-info"];
  if (s.observed === "deny") return ["Would have denied", "text-info"];
  if (s.decision === "pass") return ["Allowed", "text-success-ink"];
  return null;
}

export const CODE_RESULTS = {
  confirmed: ["Code confirmed", "text-success-ink"],
  wrong: ["Wrong code typed", "text-destructive"],
  locked: ["Code locked after 5 tries", "text-destructive"],
};
