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
  travelKm: [500, 100, 20_000],
  takeoverScore: [80, 30, 100],
  abuseScore: [80, 30, 100],
  riskyScore: [70, 10, 100],
  fastSolveBot: [30, 0, 100],
  agentBot: [60, 0, 100],
  verifiedAgentBot: [30, 0, 100],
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

export const BROWSER_HEADERS = [
  "accept-encoding",
  "accept-language",
  "cache-control",
  "referer",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
];

export const protocolOf = (config) =>
  config?.protocol === "sha256-pow" || (!config?.protocol && !config?.rsw)
    ? "sha256-pow"
    : "hashwx";

export const formFrom = (key) => {
  const c = key.config ?? {};
  return {
    name: key.name ?? "",
    protocol: protocolOf(c),
    difficulty: c.difficulty ?? 4,
    challengeCount: c.challengeCount ?? 80,
    hashwxDifficulty: c.hashwxDifficulty ?? 1_000_000,
    sha256Fallback: !!c.sha256Fallback,
    instrumentation: c.instrumentation !== false,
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
    accountEnabled: c.account?.enabled === true,
    accountEnforce: c.account?.mode === "enforce",
    accountMaxFactor: c.account?.maxFactor ?? 4,
    accountSitePressure: c.account?.sitePressure !== false,
    accountLimits: Object.fromEntries(
      Object.entries(ACCOUNT_LIMITS).map(([k, [fallback]]) => [
        k,
        c.account?.[k] ?? fallback,
      ]),
    ),
    accountSensitive: [...(c.account?.sensitiveEvents ?? SENSITIVE)],
    accountNetworkProof: c.account?.networkProof === true,
    accountMailProof: c.account?.mailProof === true,
    accountChallengeWhenSlow: c.account?.challengeWhenSlow === true,
    accountRefusePaid: c.account?.refusePaidNumbers === true,
  };
};

export const payloadOf = (f) => {
  const custom = f.accessCustom !== false;
  const origins =
    custom && f.corsOn ? f.origins.map(normalizeOrigin).filter(Boolean) : [];
  const headers =
    custom && f.headersOn
      ? BROWSER_HEADERS.filter((h) => f.requiredHeaders.includes(h))
      : [];
  const num = (v) =>
    v === null || v === "" || v === undefined ? null : Number(v);
  const seconds = custom ? num(f.ratelimitSeconds) : null;
  return {
    name: f.name.trim(),
    protocol: f.protocol,
    difficulty: num(f.difficulty),
    challengeCount: num(f.challengeCount),
    hashwxDifficulty: Number(f.hashwxDifficulty),
    sha256Fallback: f.protocol === "hashwx" && f.sha256Fallback,
    instrumentation: f.instrumentation,
    obfuscationLevel: Number(f.obfuscationLevel),
    blockAutomatedBrowsers: f.instrumentation && f.blockAutomatedBrowsers,
    detectAutomatedInteractions:
      f.instrumentation && f.detectAutomatedInteractions,
    blockAutomatedInteractions:
      f.instrumentation && f.blockAutomatedInteractions,
    behavior: f.behavior,
    blockAgents: f.blockAgents,
    allowVerifiedAgents: f.allowVerifiedAgents,
    ratelimitMax: custom ? num(f.ratelimitMax) : null,
    ratelimitDuration: seconds === null ? null : Math.round(seconds * 1000),
    corsOrigins: origins.length ? [...new Set(origins)] : null,
    blockNonBrowserUA: custom ? f.blockNonBrowserUA : null,
    requiredHeaders: headers.length ? headers : null,
    account: {
      enabled: f.accountEnabled,
      mode: f.accountEnforce ? "enforce" : "observe",
      maxFactor: Number(f.accountMaxFactor),
      sitePressure: f.accountSitePressure,
      ...Object.fromEntries(
        Object.entries(f.accountLimits).map(([k, v]) => [k, num(v)]),
      ),
      sensitiveEvents: SENSITIVE.filter((e) => f.accountSensitive.includes(e)),
      networkProof: f.accountNetworkProof,
      mailProof: f.accountMailProof,
      challengeWhenSlow: f.accountChallengeWhenSlow,
      refusePaidNumbers: f.accountRefusePaid,
    },
  };
};

export const changesOf = (form, baseline) => {
  const next = payloadOf(form);
  const prev = payloadOf(baseline);
  return Object.fromEntries(
    Object.entries(next).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify(prev[k]),
    ),
  );
};
