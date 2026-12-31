import { botName } from "../../../../src/policy/bots.js";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  FACTOR_LABELS,
  METHOD_LABELS,
} from "../../../../src/policy/reasons.js";
import {
  agentName,
  isRiskFlag,
  OUTCOMES,
  reasonLabel,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { countryName } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";

export const countryFlag = (code) =>
  /^[a-z]{2}$/i.test(code ?? "")
    ? String.fromCodePoint(
        ...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)),
      )
    : "";

export const FILTER_LABELS = {
  type: "Source",
  outcome: "Outcome",
  reason: "Reason",
  ip: "IP",
  country: "Country",
  city: "City",
  asn: "ASN",
  asn_org: "Network",
  browser: "Browser",
  os: "Operating system",
  platform: "Device type",
  origin: "Website",
  lang: "Language",
  fp: "Device",
  verdict: "Bot verdict",
  agent: "AI agent",
  rule: "Rule",
  flag: "Signal",
  bot: "Signal cluster",
  token_id: "Token",
  protocol: "Protocol",
  agent_confidence: "AI agent confidence",
  account: "User",
  action: "Event",
  path: "Path",
  method: "Sign-in method",
  factor: "Factor",
};

export const SOURCES = {
  account: "Account event",
  challenge: "Widget challenge",
  redeem: "Widget solve",
  siteverify: "Server token check",
  gate: "Page request",
};

const FLAG_FIELDS = new Set(["method", "factor"]);

let languages;

export const filterValueLabel = (field, value) => {
  if (field === "country") return countryName(value.toUpperCase());
  if (field === "outcome") return OUTCOMES[value]?.label ?? value;
  if (field === "type") return SOURCES[value] ?? value;
  if (field === "reason") return reasonLabel(value);
  if (field === "agent") return agentName(value);
  if (field === "bot") return botName(value);
  if (field === "flag")
    return /^(method|factor):/.test(value)
      ? reasonLabel(value)
      : signalInfo(value).text;
  if (field === "method") return METHOD_LABELS[value] ?? value;
  if (field === "factor") return FACTOR_LABELS[value] ?? value;
  if (field === "action") return actionLabel(value);
  if (field === "asn") return `AS${value}`;
  if (field === "fp") return pawName(value);
  if (field === "lang") {
    try {
      languages ??= new Intl.DisplayNames(locale, { type: "language" });
      return languages.of(value) ?? value;
    } catch {
      return value;
    }
  }
  return value;
};

export const splitFilter = (f) => {
  const neg = f.startsWith("-");
  const body = neg ? f.slice(1) : f;
  const i = body.indexOf(":");
  const field = body.slice(0, i);
  const value = body.slice(i + 1);
  const j = value.indexOf(":");
  if (field === "flag" && FLAG_FIELDS.has(value.slice(0, j)))
    return { neg, field: value.slice(0, j), value: value.slice(j + 1) };
  return { neg, field, value };
};

export const isFlagged = (e) =>
  e.type === "redeem" && e.outcome === "pass" && !!e.flags?.length;

const lowerFirst = (s) =>
  /^[A-Z][a-z]/.test(s) ? `${s[0].toLowerCase()}${s.slice(1)}` : s;

export const ACCOUNT_EVENTS = {
  login: "Login",
  signup: "Signup",
  password_reset: "Password reset",
  custom: "Account action",
  magic_link_request: "Magic link request",
  otp_request: "Code request",
  password_change: "Password change",
  email_change: "Email change",
  phone_change: "Phone change",
  mfa_change: "Two-factor change",
  recovery: "Account recovery",
  oauth_link: "Linked sign-in",
};

const SEND_EVENTS = new Set(["magic_link_request", "otp_request"]);

const STEP_NAMES = {
  attempt: "checks",
  succeeded: "succeeded",
  failed: "failed",
  stepup: "codes entered",
  stepup_refused: "SMS codes refused",
  trusted: "second factor confirmed",
};

const GATE_ACTIONS = {
  allow: "Gate allowed",
  challenge: "Gate challenged",
  deny: "Gate blocked",
  maze: "Sent to maze",
};

function actionLabel(value) {
  if (GATE_ACTIONS[value]) return GATE_ACTIONS[value];
  const [event, step, reason] = value.split(":");
  const name = ACCOUNT_EVENTS[event] ?? event;
  if (!step) return name;
  if (step === "failed" && reason && reason !== "other")
    return `${name} failed: ${lowerFirst(reasonLabel(reason))}`;
  return `${name} ${STEP_NAMES[step] ?? step}`;
}

export function accountTitle(e) {
  const [event, step, reason] = (e.action ?? "").split(":");
  const name = ACCOUNT_EVENTS[event] ?? "Account action";
  const code = e.flags?.includes("factor:sms") ? "SMS code" : "Email code";
  if (step === "stepup")
    return e.outcome === "pass" ? `${code} passed` : `${code} failed`;
  if (step === "stepup_refused") return "SMS code refused: possible toll fraud";
  if (step === "trusted") return `${name}, second factor confirmed`;
  if (step === "failed")
    return reason && reason !== "other"
      ? `${name} failed: ${lowerFirst(reasonLabel(reason))}`
      : `${name} failed`;
  const ask = event === "signup" ? "email confirmation" : "code";
  const would = e.flags?.some((f) => f.startsWith("account_observe:"));
  if (step === "succeeded")
    return e.outcome === "challenge"
      ? `${name} succeeded, ${ask} suggested`
      : `${name} succeeded`;
  if (e.outcome === "challenge")
    return SEND_EVENTS.has(event)
      ? `${name} held`
      : `${name}, ${ask} suggested`;
  if (would && SEND_EVENTS.has(event)) return `${name}, would hold`;
  if (would)
    return `${name}, would suggest ${event === "signup" ? "an" : "a"} ${ask}`;
  return `${name} checked`;
}

export const failedReport = (e) =>
  e.type === "account" && /:failed(:|$)/.test(e.action ?? "");

export function accountKind(e) {
  if (failedReport(e))
    return [
      `${ACCOUNT_EVENTS[e.action.split(":")[0]] ?? "Account action"} failed`,
      "x",
      "bg-muted text-muted-foreground",
    ];
  const title = accountTitle(e);
  if (e.outcome === "block")
    return [title, "ban", "bg-destructive/12 text-destructive"];
  if (e.outcome === "challenge")
    return [title, "shield", "bg-warning/12 text-warning-ink"];
  if (/:succeeded$|:trusted$/.test(e.action ?? ""))
    return [title, "check", "bg-success/12 text-success-ink"];
  return [title, "shield", "bg-muted text-muted-foreground"];
}

export function eventSentence(e) {
  if (e.type === "account") return accountTitle(e);
  if (e.outcome === "pass") {
    const base =
      e.type === "challenge"
        ? "Challenge issued"
        : e.type === "siteverify"
          ? "Token checked by your server"
          : "Solved the challenge";
    if (e.agent) return `${base} by ${agentName(e.agent)}`;
    const n = e.flags?.filter(isRiskFlag).length ?? 0;
    if (n) return `${base} with ${n} risk ${n === 1 ? "signal" : "signals"}`;
    return base;
  }
  if (e.outcome === "limit") return "Sent too many requests";
  const label = OUTCOMES[e.outcome]?.label ?? e.outcome;
  if (!e.reason || e.reason === "rate_limited") return label;
  return `${label}: ${lowerFirst(reasonLabel(e.reason))}`;
}

export const TTL_OPTIONS = [
  [0, "Never"],
  [3600, "1 hour"],
  [86400, "1 day"],
  [604800, "7 days"],
  [2592000, "30 days"],
];

export const CHALLENGE_TTL = 15 * 60_000;
const ORDER = { challenge: 0, redeem: 1, siteverify: 2, account: 3 };
const WORST = ["block", "limit", "fail", "challenge", "flagged", "pass"];
const isIssued = (x) => x.type === "challenge" && x.outcome === "pass";

export function groupSolves(
  rows,
  settled = Date.now() - CHALLENGE_TTL,
  before = [],
) {
  const groups = [];
  const byToken = new Map();
  const waiting = before
    .filter((x) => x.type === "redeem")
    .map((x) => ({ before: true, events: [x] }));
  for (const e of rows) {
    if (e.token_id && e.type !== "challenge") {
      const known = byToken.get(e.token_id);
      const g = known ?? { id: e.id, ts: e.ts, events: [] };
      g.events.push(e);
      if (!known) {
        byToken.set(e.token_id, g);
        groups.push(g);
      }
      if (e.type === "redeem") waiting.push(g);
      continue;
    }
    if (isIssued(e)) {
      const at = waiting.findIndex((g) => {
        const r = g.events.find((x) => x.type === "redeem");
        return (
          r.ip === e.ip &&
          r.fp === e.fp &&
          r.ts >= e.ts &&
          r.ts - e.ts < CHALLENGE_TTL
        );
      });
      if (at >= 0) {
        if (!waiting[at].before) waiting[at].events.push(e);
        waiting.splice(at, 1);
        continue;
      }
    }
    groups.push({ id: e.id, ts: e.ts, events: [e] });
  }
  return groups.map((g) => {
    const events = g.events.toSorted(
      (a, b) => ORDER[a.type] - ORDER[b.type] || a.ts - b.ts,
    );
    const redeem = events.find((e) => e.type === "redeem");
    const verify = events.find((e) => e.type === "siteverify");
    const main = redeem ?? events.at(-1);
    const accounts = events.filter((e) => e.type === "account");
    const account =
      accounts.findLast((e) => !e.action?.endsWith(":attempt")) ??
      accounts.at(-1);
    const state = (e) => (isFlagged(e) ? "flagged" : e.outcome);
    return {
      ...g,
      id: main.id,
      timedOut: events.every(isIssued) && g.ts < settled,
      events,
      main,
      client: events.find((e) => e.type !== "siteverify") ?? main,
      decision:
        WORST.find((w) => events.some((e) => state(e) === w)) ?? main.outcome,
      title: account
        ? accountTitle(account)
        : redeem?.outcome === "pass"
          ? verify
            ? verify.outcome === "pass"
              ? "Solved and verified"
              : "Solved, verify failed"
            : "Solved"
          : redeem
            ? "Solve attempt"
            : "Token verified",
    };
  });
}
