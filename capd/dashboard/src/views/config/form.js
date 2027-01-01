import { SENSITIVE_EVENT_NAMES } from "../../lib/catalog.svelte.js";
import { normalizeOrigin } from "./origins.js";

export const ACCOUNT_LIMITS = {
  smsPerHour: [5, 1, 5],
  smsPerIpHour: [30, 1, 1000],
  smsPerPhoneHour: [5, 1, 100],
  tollIpAccounts: [10, 2, 100],
  tollIpCountries: [3, 2, 20],
  tollAsnAccounts: [50, 5, 5000],
  tollAsnCountries: [10, 2, 50],
  sendsPerHour: [5, 2, 100],
  sendsPerDay: [10, 3, 1000],
  ipSendsPerHour: [100, 2, 10_000],
  ipSendAccounts: [25, 2, 1000],
  accountFailures: [10, 2, 1000],
  accountNetworks: [4, 2, 100],
  newNetworkFailures: [3, 1, 100],
  successNetworks: [5, 2, 100],
  ipAccounts: [10, 2, 10_000],
  ipFailures: [5, 1, 10_000],
  ipFailurePercent: [50, 1, 100],
  ipUnknownAccounts: [3, 1, 1000],
  rangeUnknownAccounts: [10, 2, 10_000],
  asnAccounts: [20, 5, 100_000],
  sprayAccounts: [30, 5, 10_000],
  siteFailures: [20, 5, 100_000],
  ipSignups: [3, 1, 1000],
  domainSignups: [20, 2, 10_000],
  signupSurge: [20, 5, 100_000],
  phoneBlockNumbers: [10, 2, 1000],
  dormantDays: [90, 7, 3650],
  deviceAccounts: [3, 2, 100],
  emailAliases: [2, 2, 100],
  accountAttempts: [10, 2, 1000],
  deviceAttempts: [20, 2, 10_000],
  networkBrowserAccounts: [10, 2, 1000],
  ipDayAccounts: [25, 2, 256],
  travelKm: [500, 100, 20_000],
  takeoverScore: [80, 30, 100],
  abuseScore: [80, 30, 100],
  riskyScore: [70, 10, 100],
  fastSolveBot: [30, 0, 100],
  agentBot: [60, 0, 100],
  verifiedAgentBot: [30, 0, 100],
};

export const LIMIT_NOUNS = {
  sendsPerHour: "Requests an hour per account",
  sendsPerDay: "Requests a day per account",
  ipSendsPerHour: "Requests an hour per IP",
  ipSendAccounts: "Accounts per IP",
  smsPerHour: "SMS codes per account",
  smsPerIpHour: "SMS codes per IP",
  smsPerPhoneHour: "SMS codes per phone number",
  tollIpAccounts: "Accounts per IP",
  tollIpCountries: "Country codes per IP",
  tollAsnAccounts: "Accounts per network",
  tollAsnCountries: "Country codes per network",
  phoneBlockNumbers: "Numbers per range",
  accountFailures: "Failed logins per account",
  accountNetworks: "Networks per account",
  newNetworkFailures: "Failed logins before a new network",
  successNetworks: "Networks with successful logins",
  ipAccounts: "Accounts per IP",
  ipFailures: "Failed logins per IP",
  ipFailurePercent: "Percent of logins failing",
  ipUnknownAccounts: "Unknown accounts per IP",
  rangeUnknownAccounts: "Unknown accounts per IP range",
  asnAccounts: "Accounts per provider",
  sprayAccounts: "Accounts per password",
  siteFailures: "Failed logins on the site",
  dormantDays: "Days inactive",
  travelKm: "Kilometres between logins",
  ipSignups: "Signups per IP",
  domainSignups: "Signups per email domain",
  signupSurge: "Signups in 5 minutes",
  emailAliases: "Accounts per mailbox",
  deviceAccounts: "Accounts per device",
  deviceAttempts: "Attempts per device",
  accountAttempts: "Attempts per account",
  networkBrowserAccounts: "Accounts per network and browser",
  ipDayAccounts: "Accounts per IP in a day",
  takeoverScore: "Takeover score",
  abuseScore: "Abuse score",
  riskyScore: "Risky score",
  fastSolveBot: "Bot points for a fast solve",
  agentBot: "Bot points for an AI agent",
  verifiedAgentBot: "Bot points for a verified AI agent",
};

export const CODE_LIMIT_FIELDS = [
  "smsPerHour",
  "smsPerIpHour",
  "smsPerPhoneHour",
  "tollIpAccounts",
  "tollIpCountries",
  "tollAsnAccounts",
  "tollAsnCountries",
  "sendsPerHour",
  "sendsPerDay",
  "ipSendsPerHour",
  "ipSendAccounts",
  "phoneBlockNumbers",
];

const SENSITIVE = Object.keys(SENSITIVE_EVENT_NAMES);

export const EMAIL_CLASSES = [
  ["disposable", "Temporary", "mailinator.com", "challenge"],
  ["relay", "Relay or masked", "duck.com", "flag"],
  ["subaddress", "Plus tag or dots", "user+shop@gmail.com", "off"],
  ["alias", "Mailbox already used", "", "challenge"],
  ["generated", "Looks generated", "xkqzvbw91@gmail.com", "flag"],
  ["invalid", "Invalid", "jane..doe@mail.com", "flag"],
  ["unreachable", "No mail server", "", "flag"],
  ["fraudulent", "Fraudulent domain", "", "challenge"],
  ["lowQuality", "Role or low quality", "noreply@acme.com", "flag"],
];
export const EMAIL_SIGNALS = {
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

export const EMAIL_ACTIONS = [
  ["off", "Allow"],
  ["flag", "Flag"],
  ["challenge", "Ask for a code"],
  ["block", "Block"],
];

const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const domains = (text) => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((d) => d.trim().toLowerCase().replace(/^.*@/, "").replace(/\.$/, ""))
      .filter(Boolean),
  ),
];

export const badDomain = (text) => domains(text).find((d) => !DOMAIN.test(d));

const emailFrom = (e = {}) => ({
  ...Object.fromEntries(
    EMAIL_CLASSES.map(([id, , , fallback]) => [
      id,
      EMAIL_ACTIONS.some(([a]) => a === e[id]) ? e[id] : fallback,
    ]),
  ),
  allow: (e.allowDomains ?? []).join("\n"),
  block: (e.blockDomains ?? []).join("\n"),
  aliasWindow: e.aliasWindow ?? "24h",
  onLogin: e.onLogin === true,
});

const emailPayload = (f) => ({
  ...Object.fromEntries(EMAIL_CLASSES.map(([id]) => [id, f[id]])),
  allowDomains: domains(f.allow),
  blockDomains: domains(f.block),
  aliasWindow: f.aliasWindow,
  onLogin: f.onLogin,
});

export const BROWSER_HEADERS = [
  "accept-encoding",
  "accept-language",
  "cache-control",
  "referer",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
];

export const OBFUSCATION = {
  3: "Light",
  5: "Standard (recommended)",
  8: "Strong",
  10: "Strongest",
};

export const obfuscationOf = (level) =>
  level <= 3 ? 3 : level <= 7 ? 5 : level === 8 ? 8 : 10;

const protocolOf = (config) =>
  config?.protocol === "sha256-pow" || (!config?.protocol && !config?.rsw)
    ? "sha256-pow"
    : "hashwx";

export const runsInstrumentation = (c) =>
  c.instrumentation !== false || ["report", "block"].includes(c.behavior);

export const formFrom = (key) => {
  const c = key.config ?? {};
  return {
    name: key.name ?? "",
    protocol: protocolOf(c),
    difficulty: c.difficulty ?? 4,
    challengeCount: c.challengeCount ?? 80,
    hashwxDifficulty: c.hashwxDifficulty ?? 1_000_000,
    sha256Fallback: !!c.sha256Fallback,
    instrumentation: runsInstrumentation(c),
    obfuscationLevel: c.obfuscationLevel ?? 5,
    blockAutomatedBrowsers: !!c.blockAutomatedBrowsers,
    detectAutomatedInteractions: !!c.detectAutomatedInteractions,
    blockAutomatedInteractions: !!c.blockAutomatedInteractions,
    behavior: c.behavior ?? "off",
    blockAgents: c.blockAgents ?? "off",
    allowVerifiedAgents: !!c.allowVerifiedAgents,
    accessCustom:
      c.ratelimitMax != null ||
      !!c.corsOrigins?.length ||
      c.blockNonBrowserUA != null ||
      !!c.requiredHeaders?.length,
    ratelimitMax: c.ratelimitMax ?? null,
    ratelimitSeconds: c.ratelimitDuration ? c.ratelimitDuration / 1000 : null,
    corsOn: !!c.corsOrigins?.length,
    origins: [...(c.corsOrigins ?? [])],
    blockNonBrowserUA: !!c.blockNonBrowserUA,
    headersOn: !!c.requiredHeaders?.length,
    requiredHeaders: [...(c.requiredHeaders ?? [])],
  };
};

const numberOf = (v) =>
  v === null || v === "" || v === undefined ? null : Number(v);

export const payloadOf = (f) => {
  const custom = f.accessCustom !== false;
  const origins =
    custom && f.corsOn ? f.origins.map(normalizeOrigin).filter(Boolean) : [];
  const headers =
    custom && f.headersOn
      ? BROWSER_HEADERS.filter((h) => f.requiredHeaders.includes(h))
      : [];
  const seconds = custom ? numberOf(f.ratelimitSeconds) : null;
  return {
    name: f.name.trim(),
    protocol: f.protocol,
    difficulty: numberOf(f.difficulty),
    challengeCount: numberOf(f.challengeCount),
    hashwxDifficulty: Number(f.hashwxDifficulty),
    sha256Fallback: f.protocol === "hashwx" && f.sha256Fallback,
    instrumentation: f.instrumentation,
    obfuscationLevel: Number(f.obfuscationLevel),
    blockAutomatedBrowsers: f.blockAutomatedBrowsers,
    detectAutomatedInteractions: f.detectAutomatedInteractions,
    blockAutomatedInteractions: f.blockAutomatedInteractions,
    behavior: f.instrumentation ? f.behavior : "off",
    blockAgents: f.blockAgents,
    allowVerifiedAgents: f.allowVerifiedAgents,
    ratelimitMax: custom ? numberOf(f.ratelimitMax) : null,
    ratelimitDuration: seconds === null ? null : Math.round(seconds * 1000),
    corsOrigins: origins.length ? [...new Set(origins)] : null,
    blockNonBrowserUA: custom ? f.blockNonBrowserUA : null,
    requiredHeaders: headers.length ? headers : null,
  };
};

export const accountFormFrom = (account = {}) => ({
  accountEnabled: account.enabled === true,
  accountEnforce: account.mode === "enforce",
  accountMaxFactor: account.maxFactor ?? 4,
  accountSitePressure: account.sitePressure !== false,
  accountLimits: Object.fromEntries(
    Object.entries(ACCOUNT_LIMITS).map(([k, [fallback]]) => [
      k,
      account[k] ?? fallback,
    ]),
  ),
  accountSensitive: [...(account.sensitiveEvents ?? SENSITIVE)],
  accountNetworkProof: account.networkProof === true,
  accountMailProof: account.mailProof === true,
  accountChallengeWhenSlow: account.challengeWhenSlow === true,
  accountRefusePaid: account.refusePaidNumbers === true,
  accountEmail: emailFrom(account.email),
});

export const accountPayloadOf = (f) => ({
  enabled: f.accountEnabled,
  mode: f.accountEnforce ? "enforce" : "observe",
  maxFactor: Number(f.accountMaxFactor),
  sitePressure: f.accountSitePressure,
  ...Object.fromEntries(
    Object.entries(f.accountLimits).map(([k, v]) => [k, numberOf(v)]),
  ),
  sensitiveEvents: SENSITIVE.filter((e) => f.accountSensitive.includes(e)),
  networkProof: f.accountNetworkProof,
  mailProof: f.accountMailProof,
  challengeWhenSlow: f.accountChallengeWhenSlow,
  refusePaidNumbers: f.accountRefusePaid,
  email: emailPayload(f.accountEmail),
});

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isGroup = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const changedFields = (next, prev) =>
  Object.fromEntries(
    Object.entries(next)
      .filter(([k, v]) => !same(v, prev[k]))
      .map(([k, v]) => [k, isGroup(v) ? changedFields(v, prev[k]) : v]),
  );

export const changesOf = (form, baseline) =>
  changedFields(payloadOf(form), payloadOf(baseline));

export const accountChangesOf = (form, baseline) =>
  changedFields(accountPayloadOf(form), accountPayloadOf(baseline));

export const withChanges = (config, { account, ...rest }) => ({
  ...config,
  ...rest,
  ...(account && {
    account: {
      ...config.account,
      ...account,
      ...(account.email && {
        email: { ...config.account?.email, ...account.email },
      }),
    },
  }),
});

export const keepEdits = (fresh, sent, now) =>
  Object.fromEntries(
    Object.entries(fresh).map(([k, v]) => {
      if (same(now[k], sent[k])) return [k, v];
      return [k, isGroup(v) ? keepEdits(v, sent[k], now[k]) : now[k]];
    }),
  );
