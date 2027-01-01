export const SEND_EVENTS = [
  "magic_link_request",
  "otp_request",
  "password_reset_request",
];
export const SENSITIVE_EVENTS = [
  "password_change",
  "email_change",
  "phone_change",
  "mfa_change",
  "recovery",
  "oauth_link",
];
export const QUIET_EVENTS = ["transaction", "logout", "challenge", "custom"];
export const ACCOUNT_EVENTS = [
  "login",
  "signup",
  "password_reset",
  ...QUIET_EVENTS,
  ...SEND_EVENTS,
  ...SENSITIVE_EVENTS,
];
export const EVENT_ALIASES = { registration: "signup" };
export const CHALLENGE_STATUSES = ["requested", "succeeded", "failed"];

export const ACTION_STEPS = [
  "attempt",
  "succeeded",
  "failed",
  "requested",
  "stepup",
  "stepup_refused",
  "trusted",
];

export function splitAction(action = "") {
  const parts = String(action ?? "").split(":");
  const named =
    parts[0] === "custom" &&
    parts.length > 2 &&
    !ACTION_STEPS.includes(parts[1]);
  const [event, name, step, ...rest] = named
    ? parts
    : [parts[0], null, ...parts.slice(1)];
  return { event, name, step, detail: rest.join(":") };
}
export const METHODS = [
  "password",
  "passkey",
  "oauth",
  "sso",
  "magic_link",
  "email_otp",
  "sms_otp",
];
export const FACTORS = [
  "passkey",
  "security_key",
  "totp",
  "push",
  "sms",
  "email",
  "recovery_codes",
];
export const AUTH_TYPES = {
  password: { method: "password" },
  passkey: { method: "passkey", factor: "passkey" },
  social: { method: "oauth", provider: true },
  sso: { method: "sso", provider: true },
  email: { method: "email_otp", factor: "email" },
  phone: { method: "sms_otp", factor: "sms" },
  authenticator: { factor: "totp" },
  push: { factor: "push" },
  security_key: { factor: "security_key" },
  recovery_code: { factor: "recovery_codes" },
  biometrics: {},
  kba: {},
};
export const SECOND_FACTORS = [
  "passkey",
  "security_key",
  "totp",
  "push",
  "sms",
];
export const AMR_VALUES = [
  "face",
  "fpt",
  "geo",
  "hwk",
  "iris",
  "kba",
  "mca",
  "mfa",
  "otp",
  "pin",
  "pop",
  "pwd",
  "rba",
  "retina",
  "sc",
  "sms",
  "swk",
  "tel",
  "user",
  "vbm",
  "wia",
];
const AMR_PROOF = ["mfa", "hwk", "otp", "sms", "swk", "fpt", "face"];
const AMR_FACTORS = {
  hwk: "security_key",
  swk: "passkey",
  otp: "totp",
  sms: "sms",
};

export const amrProof = (amr) => !!amr?.some((v) => AMR_PROOF.includes(v));

export const amrFactor = (amr) =>
  AMR_FACTORS[amr?.find((v) => AMR_FACTORS[v])] ?? null;

export const mfaOf = (factors) =>
  factors.some((f) => SECOND_FACTORS.includes(f));

export const EMAIL_CLASSES = [
  "disposable",
  "relay",
  "subaddress",
  "alias",
  "generated",
  "invalid",
  "unreachable",
  "fraudulent",
  "lowQuality",
];
export const EMAIL_ACTIONS = ["off", "flag", "challenge", "block"];
export const ALIAS_WINDOW =
  /^([1-9]\d?h|[1-6]\d\dh|7[01]\dh|720h|[1-9]d|[12]\dd|30d)$/;
export const aliasWindowMs = (id) =>
  Number.parseInt(id, 10) * (id.endsWith("d") ? 86_400_000 : 3_600_000);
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
export const EMAIL_REASONS = {
  disposable: "email_disposable",
  relay: "email_relay",
  subaddress: "email_subaddress",
  alias: "email_alias_reuse",
  generated: "email_generated",
  invalid: "email_invalid",
  unreachable: "email_unreachable",
  fraudulent: "email_fraudulent",
  lowQuality: "email_low_quality",
};
export const emailDefaults = {
  disposable: "challenge",
  relay: "flag",
  subaddress: "off",
  alias: "challenge",
  generated: "flag",
  invalid: "flag",
  unreachable: "flag",
  fraudulent: "challenge",
  lowQuality: "flag",
  allowDomains: [],
  blockDomains: [],
  aliasWindow: "24h",
  onLogin: false,
};
const MAX_DOMAINS = 200;
const DOMAIN_NAME =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const domainList = (v) =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .map((d) =>
              String(d ?? "")
                .trim()
                .toLowerCase()
                .replace(/^.*@/, "")
                .replace(/\.$/, ""),
            )
            .filter((d) => DOMAIN_NAME.test(d)),
        ),
      ].slice(0, MAX_DOMAINS)
    : [];

export function emailConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  return {
    ...Object.fromEntries(
      EMAIL_CLASSES.map((k) => [
        k,
        EMAIL_ACTIONS.includes(c[k]) ? c[k] : emailDefaults[k],
      ]),
    ),
    allowDomains: domainList(c.allowDomains),
    blockDomains: domainList(c.blockDomains),
    aliasWindow: ALIAS_WINDOW.test(c.aliasWindow) ? c.aliasWindow : "24h",
    onLogin: c.onLogin === true,
  };
}

const inDomains = (domain, list) =>
  !!domain && list.some((d) => domain === d || domain.endsWith(`.${d}`));

export const aliasCount = (s, window = "24h") =>
  s[`email_alias_accounts_${window}`] ?? s.email_canonical_signups_24h ?? 0;

export function emailChecks(event, s, email = emailConfig()) {
  const domain = s.email_domain;
  const allowed = inDomains(domain, email.allowDomains);
  const facts = {
    disposable: s.email_disposable || inDomains(domain, email.blockDomains),
    relay: s.email_relay,
    subaddress: s.email_subaddress,
    alias: event === "signup" && aliasCount(s, email.aliasWindow) >= 1,
    generated: s.email_generated,
    invalid: s.email_invalid,
    unreachable: s.email_unreachable,
    fraudulent: s.email_fraudulent,
    lowQuality: s.email_low_quality,
  };
  const hits = allowed ? [] : EMAIL_CLASSES.filter((c) => !!facts[c]);
  const acting = event === "signup" || (email.onLogin && event === "login");
  const strict = acting
    ? hits.filter((c) => email[c] === "challenge" || email[c] === "block")
    : [];
  return {
    hits,
    reasons: strict.map((c) => EMAIL_REASONS[c]),
    block: strict.some((c) => email[c] === "block"),
    signals: hits
      .filter((c) => email[c] !== "off")
      .map((c) => EMAIL_SIGNALS[c]),
    off: EMAIL_CLASSES.filter((c) => allowed || email[c] === "off").map(
      (c) => EMAIL_SIGNALS[c],
    ),
  };
}

export const ACCOUNTS_OFF = "Account protection is off for this project";

export const accountDefaults = {
  enabled: false,
  mode: "observe",
  maxFactor: 4,
  sitePressure: true,
  smsPerHour: 5,
  smsPerIpHour: 30,
  smsPerPhoneHour: 5,
  tollIpAccounts: 10,
  tollIpCountries: 3,
  tollAsnAccounts: 50,
  tollAsnCountries: 10,
  sendsPerHour: 5,
  sendsPerDay: 10,
  ipSendsPerHour: 100,
  ipSendAccounts: 25,
  accountFailures: 10,
  accountNetworks: 4,
  newNetworkFailures: 3,
  successNetworks: 5,
  ipAccounts: 10,
  ipFailures: 5,
  ipFailurePercent: 50,
  ipUnknownAccounts: 3,
  rangeUnknownAccounts: 10,
  asnAccounts: 20,
  sprayAccounts: 30,
  siteFailures: 20,
  ipSignups: 3,
  domainSignups: 20,
  signupSurge: 20,
  phoneBlockNumbers: 10,
  dormantDays: 90,
  deviceAccounts: 3,
  emailAliases: 2,
  accountAttempts: 10,
  deviceAttempts: 20,
  networkBrowserAccounts: 10,
  ipDayAccounts: 25,
  travelKm: 500,
  takeoverScore: 80,
  abuseScore: 80,
  riskyScore: 70,
  fastSolveBot: 30,
  agentBot: 60,
  verifiedAgentBot: 30,
  sensitiveEvents: SENSITIVE_EVENTS,
  networkProof: false,
  mailProof: false,
  challengeWhenSlow: false,
  refusePaidNumbers: false,
};

export const ACCOUNT_BOUNDS = {
  maxFactor: [1, 10],
  smsPerHour: [1, 5],
  smsPerIpHour: [1, 1000],
  smsPerPhoneHour: [1, 100],
  tollIpAccounts: [2, 100],
  tollIpCountries: [2, 20],
  tollAsnAccounts: [5, 5000],
  tollAsnCountries: [2, 50],
  sendsPerHour: [2, 100],
  sendsPerDay: [3, 1000],
  ipSendsPerHour: [2, 10_000],
  ipSendAccounts: [2, 1000],
  accountFailures: [2, 1000],
  accountNetworks: [2, 100],
  newNetworkFailures: [1, 100],
  successNetworks: [2, 100],
  ipAccounts: [2, 10_000],
  ipFailures: [1, 10_000],
  ipFailurePercent: [1, 100],
  ipUnknownAccounts: [1, 1000],
  rangeUnknownAccounts: [2, 10_000],
  asnAccounts: [5, 100_000],
  sprayAccounts: [5, 10_000],
  siteFailures: [5, 100_000],
  ipSignups: [1, 1000],
  domainSignups: [2, 10_000],
  signupSurge: [5, 100_000],
  phoneBlockNumbers: [2, 1000],
  dormantDays: [7, 3650],
  deviceAccounts: [2, 100],
  emailAliases: [2, 100],
  accountAttempts: [2, 1000],
  deviceAttempts: [2, 10_000],
  networkBrowserAccounts: [2, 1000],
  ipDayAccounts: [2, 256],
  travelKm: [100, 20_000],
  takeoverScore: [30, 100],
  abuseScore: [30, 100],
  riskyScore: [10, 100],
  fastSolveBot: [0, 100],
  agentBot: [0, 100],
  verifiedAgentBot: [0, 100],
};

export const CHECK_THRESHOLDS = [
  "accountFailures",
  "accountNetworks",
  "newNetworkFailures",
  "successNetworks",
  "ipAccounts",
  "ipFailures",
  "ipFailurePercent",
  "ipUnknownAccounts",
  "rangeUnknownAccounts",
  "asnAccounts",
  "sprayAccounts",
  "siteFailures",
  "ipSignups",
  "domainSignups",
  "signupSurge",
  "phoneBlockNumbers",
  "dormantDays",
  "deviceAccounts",
  "emailAliases",
  "accountAttempts",
  "deviceAttempts",
  "networkBrowserAccounts",
  "ipDayAccounts",
  "travelKm",
  "takeoverScore",
  "abuseScore",
  "riskyScore",
  "fastSolveBot",
  "agentBot",
  "verifiedAgentBot",
];

export function accountConfig(keyConfig) {
  const c = keyConfig?.account ?? {};
  const bounded = Object.fromEntries(
    Object.entries(ACCOUNT_BOUNDS).map(([k, [min, max]]) => [
      k,
      Math.min(
        max,
        Math.max(
          min,
          Math.round(
            c[k] == null || c[k] === "" || !Number.isFinite(Number(c[k]))
              ? accountDefaults[k]
              : Number(c[k]),
          ),
        ),
      ),
    ]),
  );
  return {
    ...bounded,
    enabled: c.enabled === true,
    mode: c.mode === "enforce" ? "enforce" : "observe",
    sitePressure: c.sitePressure !== false,
    sensitiveEvents: Array.isArray(c.sensitiveEvents)
      ? SENSITIVE_EVENTS.filter((e) => c.sensitiveEvents.includes(e))
      : SENSITIVE_EVENTS,
    networkProof: c.networkProof === true,
    mailProof: c.mailProof === true,
    challengeWhenSlow: c.challengeWhenSlow === true,
    refusePaidNumbers: c.refusePaidNumbers === true,
    email: emailConfig(c.email),
  };
}

export const slowVerdict = (event, config = accountConfig()) =>
  SENSITIVE_EVENTS.includes(event) || config.challengeWhenSlow
    ? "challenge"
    : "allow";

export const tollFraud = (s, config = accountConfig()) =>
  s.ip_sms_accounts_1h >= config.tollIpAccounts ||
  s.ip_sms_countries_1h >= config.tollIpCountries ||
  s.asn_sms_accounts_1h >= config.tollAsnAccounts ||
  s.asn_sms_countries_1h >= config.tollAsnCountries ||
  (s.phone_block_numbers_1h ?? 0) >= config.phoneBlockNumbers;

export const refusedNumber = (s, config = accountConfig()) =>
  tollFraud(s, config) || (config.refusePaidNumbers && s.phone_paid === true);

export const REASONS = {
  account_many_failures: "Many failed logins on this account in the last day",
  account_many_networks:
    "This account was tried from many networks in the last hour",
  new_network_after_failures: "A new network after recent failed logins",
  account_many_success_networks:
    "Successful logins from many networks today, as with a shared or attacker-owned account",
  site_under_attack: "Most logins on this site are failing right now",
  site_stuffing: "Far more logins than usual are for accounts that don't exist",
  dormant_new_country:
    "The account was inactive for months and this login is from a new country",
  unfamiliar_login:
    "A browser the account hasn't proven, from a network provider and a country, OS or device type the account never used",
  high_takeover_risk: "The takeover score reached the limit for a code",
  high_abuse_risk: "The abuse score of a signup reached the limit for a code",
  new_device_login:
    "A password login from a new browser on an account that already has trusted browsers",
  dormant_new_network:
    "The account was inactive for a year and this login is from a new network",
  network_many_accounts: "Far more accounts than usual from this network",
  network_unknown_accounts:
    "This network keeps trying accounts that don't exist, with most of its logins failing",
  password_spray: "The same password failed on many accounts in the last hour",
  ip_many_accounts: "Many accounts tried from this IP in the last hour",
  leaked_credentials: "The site reported leaked credentials",
  email_alias_reuse:
    "Another signup used the same mailbox with a different alias",
  email_disposable: "The email uses a temporary mail provider",
  email_relay: "The email is a relay or masked address",
  email_subaddress: "The email uses a plus tag or Gmail dots",
  email_generated: "The email address looks machine-made",
  email_invalid: "The email address isn't valid",
  email_unreachable: "The email domain has no mail server",
  email_fraudulent: "The email domain is on the fraudulent domains list",
  email_low_quality: "The email is a role or low quality address",
  email_domain_burst: "Many signups from this email domain in the last hour",
  ip_many_signups: "Several signups from this IP in the last hour",
  account_many_sends:
    "Many sign-in links or codes were requested for this account recently",
  ip_many_sends: "Many sign-in links or codes were requested from this IP",
  ip_many_send_accounts:
    "This IP requested sign-in links or codes for many accounts",
  sms_toll_fraud:
    "This IP or network requested texts for many accounts, countries or numbers, as in SMS toll fraud",
  phone_paid_number:
    "The text goes to a premium-rate, shared-cost or personal number, which bills the sender",
  phone_many_sms:
    "Many texts were requested for this phone number in the last hour",
  sensitive_unproven:
    "A sensitive account change from a browser the account hasn't proven",
};

export const DORMANT_DAYS = 90;

export function siteAttack(stats) {
  const failures = stats.failures_5m ?? 0;
  if (failures < 20) return 0;
  const surge = failures / Math.max(1, stats.failures_5m_avg ?? 0);
  const ratio = stats.fail_ratio_5m ?? 0;
  const usual = stats.fail_ratio_1d ?? 0;
  const failing = surge >= 4 && ratio >= Math.max(usual * 1.5, usual + 0.05);
  const unknown = stats.unknown_ratio_5m ?? 0;
  const stuffing =
    unknown >= 0.2 && unknown >= (stats.unknown_ratio_1d ?? 0) * 3;
  if (!failing && !stuffing) return 0;
  return surge >= 10 || ratio >= 0.9 ? 2 : 1;
}

export function sitePressureFactor(stats, config) {
  if (!config.sitePressure) return 1;
  const level = siteAttack(stats);
  if (!level) return 1;
  return Math.min(config.maxFactor, level === 2 ? 2 : 1.5);
}

export function evaluateAccount(
  event,
  s,
  { leaked, proof, method, config = accountConfig() } = {},
) {
  const mail = emailChecks(event, s, config.email);
  if (mail.block) return { verdict: "deny", reasons: mail.reasons };
  if (proof) return { verdict: "allow", reasons: [] };
  const reasons = [];
  const add = (cond, reason) => cond && reasons.push(reason);
  add(!!leaked, "leaked_credentials");
  if (QUIET_EVENTS.includes(event))
    return { verdict: reasons.length ? "challenge" : "allow", reasons };
  if (SENSITIVE_EVENTS.includes(event)) {
    add(
      config.sensitiveEvents.includes(event) && !s.account_proven,
      "sensitive_unproven",
    );
  } else if (SEND_EVENTS.includes(event)) {
    add(
      !s.account_known_device &&
        (s.account_network_sends_1h >= config.sendsPerHour ||
          s.account_network_sends_24h >= config.sendsPerDay ||
          (!s.account_known_network &&
            (s.account_new_isp || !s.account_known) &&
            (s.account_last_send_min ?? 60) < 15 &&
            (s.account_sends_1h >= config.sendsPerHour * 4 ||
              s.account_sends_24h >= config.sendsPerDay * 5))),
      "account_many_sends",
    );
    add(s.ip_sends_1h >= config.ipSendsPerHour, "ip_many_sends");
    add(
      s.ip_send_accounts_1h >= config.ipSendAccounts,
      "ip_many_send_accounts",
    );
    add(method === "sms_otp" && tollFraud(s, config), "sms_toll_fraud");
    add(method === "sms_otp" && s.phone_paid === true, "phone_paid_number");
    add(
      method === "sms_otp" &&
        !s.account_known_device &&
        (s.account_new_isp || !s.account_known) &&
        s.phone_sms_1h >= config.smsPerPhoneHour,
      "phone_many_sms",
    );
  } else if (event === "signup") {
    reasons.push(...mail.reasons);
    add(
      s.email_domain_signups_1h >= config.domainSignups &&
        ![
          "gmail.com",
          "outlook.com",
          "hotmail.com",
          "yahoo.com",
          "icloud.com",
        ].includes(s.email_domain),
      "email_domain_burst",
    );
    add((s.ip_signups_1h ?? 0) >= config.ipSignups, "ip_many_signups");
  } else if (s.account_known_device) {
    add(
      s.account_device_failures >= config.accountFailures,
      "account_many_failures",
    );
    add(
      s.account_success_networks_24h >= config.successNetworks,
      "account_many_success_networks",
    );
  } else {
    add(
      s.account_failures_24h >= config.accountFailures,
      "account_many_failures",
    );
    add(
      s.account_networks_1h >= config.accountNetworks,
      "account_many_networks",
    );
    add(
      s.account_new_network &&
        s.account_failures_24h >= config.newNetworkFailures,
      "new_network_after_failures",
    );
    add(
      s.account_success_networks_24h >= config.successNetworks,
      "account_many_success_networks",
    );
    add(
      s.ip_accounts_1h >= config.ipAccounts &&
        s.ip_failures_1h >= config.ipFailures &&
        s.ip_fail_ratio_1h >= config.ipFailurePercent / 100,
      "ip_many_accounts",
    );
    add(
      (s.password_tag_accounts_1h ?? 0) >=
        Math.max(config.sprayAccounts, (s.site_failures_1h ?? 0) / 2000),
      "password_spray",
    );
    add(
      (s.ip_unknown_accounts_1h >= config.ipUnknownAccounts &&
        s.ip_fail_ratio_1h >= config.ipFailurePercent / 100) ||
        (s.range_unknown_accounts_1h >= config.rangeUnknownAccounts &&
          s.range_fail_ratio_1h >= config.ipFailurePercent / 100),
      "network_unknown_accounts",
    );
    add(
      s.account_new_isp &&
        (s.account_new_country ||
          s.account_unseen_country ||
          s.account_new_os ||
          s.account_new_device_type),
      "unfamiliar_login",
    );
    add(
      event === "login" &&
        s.account_new_device &&
        (method ?? "password") === "password",
      "new_device_login",
    );
    const inactive = s.account_inactive_days ?? 0;
    const newCountry = s.account_new_country || s.account_unseen_country;
    add(inactive >= config.dormantDays && newCountry, "dormant_new_country");
    add(
      inactive >= Math.max(365, config.dormantDays) &&
        (s.account_new_network || s.account_new_isp) &&
        !newCountry,
      "dormant_new_network",
    );
    add(
      siteAttack({
        failures_5m: s.site_failures_5m,
        failures_5m_avg: s.site_failures_5m_avg,
        fail_ratio_5m: s.site_fail_ratio_5m,
        fail_ratio_1d: s.site_fail_ratio_1d,
        unknown_ratio_5m: s.site_unknown_ratio_5m,
        unknown_ratio_1d: s.site_unknown_ratio_1d,
      }) > 0,
      "site_under_attack",
    );
    add(
      s.site_failures_1h >=
        Math.max(config.siteFailures, (s.site_failures_1h_avg ?? 0) * 4) &&
        s.site_unknown_ratio_1h >= 0.2 &&
        s.site_unknown_ratio_1h >= s.site_unknown_ratio_1d * 3,
      "site_stuffing",
    );
    add(
      s.asn_accounts_1h >= config.asnAccounts && s.asn_accounts_ratio >= 10,
      "network_many_accounts",
    );
  }
  if (event === "login") reasons.push(...mail.reasons);
  return {
    verdict: reasons.length ? "challenge" : "allow",
    reasons,
  };
}

export function stepupMethods(event, verdict, s) {
  if (verdict !== "challenge") return [];
  if (event === "signup") return ["verify_email"];
  const f = s.account_factors;
  const has = (factor) => (f ? f.includes(factor) : factor === "email");
  const all = [
    has("passkey") && "passkey",
    has("security_key") && "security_key",
    has("totp") && "totp",
    has("push") && "push",
    !f && s.account_mfa && "mfa",
    has("email") && "email_link",
    has("email") && "email_code",
    has("sms") && "sms_code",
  ].filter(Boolean);
  if (SEND_EVENTS.includes(event))
    return all.filter(
      (m) => !["email_link", "email_code", "sms_code"].includes(m),
    );
  return all.length ? all : ["email_link", "email_code"];
}

export function suggestion(event, verdict, s) {
  if (verdict !== "challenge") return null;
  const first = stepupMethods(event, verdict, s)[0];
  if (!first) return "wait";
  return first === "email_link" ? "email_code" : first;
}
