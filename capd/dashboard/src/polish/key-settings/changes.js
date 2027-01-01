import { SENSITIVE_EVENT_NAMES } from "../../lib/catalog.svelte.js";
import { durationText, windowSeconds } from "../../lib/duration.js";
import { locale } from "../../lib/locale.js";
import {
  ACCOUNT_LIMITS,
  CODE_LIMIT_FIELDS,
  EMAIL_ACTIONS,
  EMAIL_CLASSES,
  LIMIT_NOUNS,
  OBFUSCATION,
  obfuscationOf,
} from "../../views/config/form.js";

const onOff = (v) => (v ? "On" : "Off");
const plain = (v) =>
  typeof v === "number" ? v.toLocaleString(locale) : String(v);

const EMAIL_FIELDS = {
  ...Object.fromEntries(
    EMAIL_CLASSES.map(([id, label]) => [
      id,
      [label, `email-${id}`, (v) => EMAIL_ACTIONS.find(([a]) => a === v)?.[1]],
    ]),
  ),
  aliasWindow: [
    "Remember used mailboxes for",
    "cfgEmailChecks",
    (v) => (v === "24h" ? "24 hours" : durationText(windowSeconds(v))),
  ],
  onLogin: ["Also check logins", "emailOnLogin", onOff],
  allowDomains: ["Allowed domains", "emailAllow"],
  blockDomains: ["Treat as temporary", "emailBlock"],
};

const FIELDS = {
  ...EMAIL_FIELDS,
  name: ["Key name", "cfgName", plain],
  ratelimitMax: ["Rate limit requests", "cfgRatelimitMax"],
  ratelimitDuration: [
    "Rate limit window",
    "cfgRatelimitSeconds",
    (v) => `${(v / 1000).toLocaleString(locale)} seconds`,
  ],
  corsOrigins: ["Allowed websites", "cfgCorsEnabled"],
  blockNonBrowserUA: [
    "Block non-browsers",
    "cfgBlockNonBrowserUA",
    (v) => (v === null ? "Server default" : onOff(v)),
  ],
  requiredHeaders: ["Required headers", "cfgRequiredHeadersEnabled"],
  protocol: [
    "Puzzle type",
    "cfgChallengeProtocol",
    (v) => (v === "hashwx" ? "HashWX" : "SHA-256"),
  ],
  sha256Fallback: ["SHA-256 fallback", "cfgSha256Fallback", onOff],
  difficulty: ["Difficulty", "cfgDifficulty", plain],
  challengeCount: ["Puzzles per solve", "cfgChallengeCount", plain],
  hashwxDifficulty: ["HashWX difficulty", "sec-puzzle", plain],
  obfuscationLevel: [
    "Instrumentation obfuscation",
    "cfgObfuscation",
    (v) => OBFUSCATION[obfuscationOf(v)],
  ],
  instrumentation: ["Instrumentation", "cfgInstrumentation", onOff],
  obviousBots: [
    "Obvious bots",
    null,
    (v) =>
      ({
        off: "Do nothing",
        report: "Flag",
        harder: "Harder puzzle",
        block: "Block",
        allow: "Allow",
      })[v] ?? "Same as disguised bots",
  ],
  blockAutomatedBrowsers: ["Block automated browsers", null, onOff],
  detectAutomatedInteractions: ["Detect automated input", null, onOff],
  blockAutomatedInteractions: ["Block automated input", null, onOff],
  behavior: [
    "Behavior check",
    null,
    (v) => (v === "off" ? "Off" : v[0].toUpperCase() + v.slice(1)),
  ],
  blockAgents: [
    "AI agents",
    null,
    (v) => (v === "off" ? "Off" : v[0].toUpperCase() + v.slice(1)),
  ],
  bypass: [
    "Detections that let visitors through",
    null,
    (v) => (v?.length ? String(v.length) : "None"),
  ],
  harder: [
    "Detections that ask for a harder puzzle",
    null,
    (v) => (v?.length ? String(v.length) : "None"),
  ],
  ignore: [
    "Detections that are ignored",
    null,
    (v) => (v?.length ? String(v.length) : "None"),
  ],
  allowVerifiedAgents: ["Allow verified agents", null, onOff],
  enabled: ["Account protection", "cfgAccountEnabled", onOff],
  mode: [
    "Protection mode",
    "accountState",
    (v) => (v === "enforce" ? "Act" : "Only record"),
  ],
  maxFactor: ["Longest puzzle", "cfgAccountMaxFactor", (v) => `${v}x`],
  sitePressure: [
    "Slow down attacks on the whole site",
    "cfgAccountSitePressure",
    onOff,
  ],
  networkProof: [
    "Let a trusted network prove a sensitive change",
    "cfgAccountNetworkProof",
    onOff,
  ],
  mailProof: [
    "Trust browsers after a magic link or code",
    "cfgAccountMailProof",
    onOff,
  ],
  challengeWhenSlow: [
    "Ask for a code when account checks time out",
    "cfgAccountChallengeWhenSlow",
    onOff,
  ],
  refusePaidNumbers: [
    "Refuse texts to premium-rate numbers",
    "cfgAccountRefusePaid",
    onOff,
  ],
  sensitiveEvents: ["Ask for proof on these changes", "cfgAccountProof"],
  ...Object.fromEntries(
    Object.keys(ACCOUNT_LIMITS).map((k) => [
      k,
      [
        LIMIT_NOUNS[k],
        `cfgAccount-${k}`,
        plain,
        CODE_LIMIT_FIELDS.includes(k) ? "cfgAccountLimits" : "cfgAccounts",
      ],
    ]),
  ),
};

const flat = ({ account: { email, ...account } = {}, ...rest }) => ({
  ...rest,
  ...account,
  ...email,
});

export const describe = (changes, before, defaults) => {
  const prev = flat(before);
  return Object.entries(flat(changes)).map(([key, next]) => {
    const [label, target, fmt = plain, folded] = FIELDS[key] ?? [key, null];
    const before = prev[key];
    if (Array.isArray(next) || Array.isArray(before)) {
      const bare = (v) =>
        SENSITIVE_EVENT_NAMES[v] ?? String(v).replace(/^https:\/\//, "");
      const a = (before ?? []).map(bare);
      const b = (next ?? []).map(bare);
      return {
        key,
        label,
        target,
        before: a,
        after: b,
        added: b.filter((x) => !a.includes(x)),
        removed: a.filter((x) => !b.includes(x)),
        empty: key === "corsOrigins" ? "Any website" : "None",
        cleared: !b.length,
      };
    }
    const show = (v) =>
      v === null || v === undefined
        ? `Default${defaults[key] === undefined ? "" : ` (${fmt(defaults[key])})`}`
        : v === ""
          ? "Empty"
          : fmt(v);
    return { key, label, target, folded, from: show(before), to: show(next) };
  });
};
