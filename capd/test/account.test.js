import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { createHash } from "node:crypto";
import { RedisClient } from "bun";
import {
  canonicalEmail,
  emailFeatures,
  normalizeIdentifier,
  paidNumber,
  phoneOf,
  resolveIdentity,
} from "../src/account/identity.js";
import { integrationStatus } from "../src/account/integration.js";
import {
  accountConfig,
  accountDefaults,
  amrFactor,
  amrProof,
  evaluateAccount,
  refusedNumber,
  SENSITIVE_EVENTS,
  sitePressureFactor,
  slowVerdict,
  stepupMethods,
  suggestion,
  tollFraud,
} from "../src/account/policy.js";
import {
  networkPressure,
  noteNetworkOutcome,
} from "../src/account/reputation.js";
import { riskScores } from "../src/account/risk.js";
import { parseAccountInput, parseAmr } from "../src/account/routes.js";
import { noteIntegration } from "../src/account/store.js";
import { normalizeEntry } from "../src/policy/lists.js";
import { isAccountRule, validateRules } from "../src/policy/rules.js";

const quiet = {
  account_failures_24h: 0,
  account_networks_1h: 1,
  account_new_network: false,
  account_known_network: false,
  account_success_networks_24h: 0,
  ip_accounts_1h: 1,
  asn_accounts_1h: 1,
  asn_accounts_ratio: 0.2,
  site_attempts_5m: 3,
  site_fail_ratio_5m: 0.1,
  site_fail_ratio_1d: 0.1,
  email_canonical_signups_24h: 0,
  email_domain_signups_1h: 0,
};

describe("account identity", () => {
  test("normalizes case, width and whitespace", () => {
    expect(normalizeIdentifier("  Jane.Doe@Example.COM ")).toBe(
      "jane.doe@example.com",
    );
    expect(normalizeIdentifier("ｊａｎｅ")).toBe("jane");
    expect(normalizeIdentifier("")).toBeNull();
    expect(normalizeIdentifier(42)).toBeNull();
    expect(normalizeIdentifier("a".repeat(400))).toBeNull();
  });

  test("folds gmail dots and plus tags into one mailbox", () => {
    expect(canonicalEmail("j.a.n.e+shop@googlemail.com")).toBe(
      "jane@gmail.com",
    );
    expect(canonicalEmail("jane+x@example.com")).toBe("jane@example.com");
    expect(canonicalEmail("j.ane@example.com")).toBe("j.ane@example.com");
    expect(canonicalEmail("not-an-email")).toBeNull();
    expect(canonicalEmail("+tag@example.com")).toBeNull();
  });

  test("keeps only coarse email features", () => {
    expect(emailFeatures("jo.e+1@gmail.com")).toEqual({
      domain: "gmail.com",
      localLength: 6,
      localDigits: 1,
      plusTag: true,
      dotted: true,
      subaddress: true,
      relay: false,
      generated: false,
      invalid: false,
      lowQuality: false,
    });
    expect(emailFeatures("username")).toBeNull();
  });
});

describe("account policy", () => {
  test("allows quiet logins", () => {
    expect(evaluateAccount("login", quiet)).toEqual({
      verdict: "allow",
      reasons: [],
    });
  });

  test("never denies, only challenges", () => {
    const loud = {
      ...quiet,
      account_failures_24h: 500,
      account_networks_1h: 60,
      account_success_networks_24h: 40,
      ip_accounts_1h: 200,
    };
    const result = evaluateAccount("login", loud, { leaked: "pair" });
    expect(result.verdict).toBe("challenge");
    expect(result.reasons).toContain("leaked_credentials");
    expect(result.reasons).toContain("account_many_failures");
    expect(result.reasons).toContain("account_many_success_networks");
  });

  test("site-wide attack challenges every browser the account hasn't proven", () => {
    const attack = {
      ...quiet,
      site_failures_5m: 390,
      site_failures_5m_avg: 2,
      site_fail_ratio_5m: 0.97,
    };
    expect(evaluateAccount("login", attack).reasons).toEqual([
      "site_under_attack",
    ]);
    expect(
      evaluateAccount("login", { ...attack, account_known_network: true })
        .reasons,
    ).toEqual(["site_under_attack"]);
    expect(
      evaluateAccount("login", { ...attack, account_known_device: true })
        .verdict,
    ).toBe("allow");
  });

  test("flags signup alias reuse and ip bursts", () => {
    const r = evaluateAccount("signup", {
      ...quiet,
      email_canonical_signups_24h: 2,
      ip_signups_1h: 3,
    });
    expect(r.reasons).toEqual(["email_alias_reuse", "ip_many_signups"]);
    expect(
      evaluateAccount("signup", { ...quiet, ip_accounts_1h: 9 }).reasons,
    ).toEqual([]);
  });

  test("flags networks trying unknown accounts and password sprays", () => {
    const unproven = { ...quiet, account_known_device: false };
    expect(
      evaluateAccount("login", {
        ...unproven,
        ip_unknown_accounts_1h: 3,
        ip_fail_ratio_1h: 0.8,
      }).reasons,
    ).toContain("network_unknown_accounts");
    expect(
      evaluateAccount("login", {
        ...unproven,
        ip_unknown_accounts_1h: 3,
        ip_fail_ratio_1h: 0.2,
      }).reasons,
    ).not.toContain("network_unknown_accounts");
    expect(
      evaluateAccount("login", { ...unproven, password_tag_accounts_1h: 30 })
        .reasons,
    ).toContain("password_spray");
    expect(
      evaluateAccount("login", {
        ...unproven,
        password_tag_accounts_1h: 30,
        site_failures_1h: 200_000,
      }).reasons,
    ).not.toContain("password_spray");
  });

  test("a reason and the signal it maps to count once", () => {
    const both = riskScores(["new_device_login", "new_device"]);
    expect(both.ato).toBe(riskScores(["new_device_login"]).ato);
    const unfamiliar = riskScores(["unfamiliar_login", "new_isp", "new_os"]);
    expect(unfamiliar.ato).toBe(30);
  });

  test("a dormant account asks for a code from a new country, not a new ISP", () => {
    const dormant = {
      ...quiet,
      account_inactive_days: 200,
      account_new_network: true,
    };
    expect(
      evaluateAccount("login", { ...dormant, account_new_country: true })
        .reasons,
    ).toEqual(["dormant_new_country"]);
    expect(evaluateAccount("login", dormant).verdict).toBe("allow");
    expect(
      evaluateAccount("login", { ...dormant, account_inactive_days: 400 })
        .reasons,
    ).toEqual(["dormant_new_network"]);
  });

  test("stuffing is relative to the site's own unknown-account rate", () => {
    const wave = {
      ...quiet,
      site_failures_1h: 25,
      site_unknown_ratio_1h: 0.6,
      site_unknown_ratio_1d: 0.05,
    };
    expect(evaluateAccount("login", wave).reasons).toEqual(["site_stuffing"]);
    expect(
      evaluateAccount("login", { ...wave, site_failures_1h_avg: 10 }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", { ...wave, site_unknown_ratio_1d: 0.4 }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", { ...wave, account_known_device: true }).verdict,
    ).toBe("allow");
  });

  test("site pressure compares failures with the site's own normal", () => {
    const config = { maxFactor: 4, sitePressure: true };
    const small = {
      failures_5m: 24,
      failures_5m_avg: 1,
      fail_ratio_5m: 0.95,
      fail_ratio_1d: 0.1,
    };
    expect(sitePressureFactor(small, config)).toBe(2);
    expect(sitePressureFactor({ ...small, failures_5m_avg: 20 }, config)).toBe(
      1,
    );
    expect(sitePressureFactor({ ...small, failures_5m: 12 }, config)).toBe(1);
    expect(sitePressureFactor(small, { ...config, sitePressure: false })).toBe(
      1,
    );
  });

  test("a large site sees a stuffing wave that is a small share of logins", () => {
    const config = { maxFactor: 4, sitePressure: true };
    const big = {
      failures_5m: 6000,
      failures_5m_avg: 1000,
      fail_ratio_5m: 0.18,
      fail_ratio_1d: 0.04,
    };
    expect(sitePressureFactor(big, config)).toBe(1.5);
    expect(sitePressureFactor({ ...big, failures_5m: 12000 }, config)).toBe(2);
    expect(sitePressureFactor({ ...big, failures_5m: 2500 }, config)).toBe(1);
    expect(
      sitePressureFactor(
        {
          ...big,
          failures_5m: 1500,
          fail_ratio_5m: 0.05,
          unknown_ratio_5m: 0.4,
          unknown_ratio_1d: 0.05,
        },
        config,
      ),
    ).toBe(1.5);
  });

  test("a correct password from a new country and network provider asks for a code", () => {
    const away = {
      ...quiet,
      account_new_country: true,
      account_new_isp: true,
    };
    expect(evaluateAccount("login", away).reasons).toEqual([
      "unfamiliar_login",
    ]);
    expect(
      evaluateAccount("login", { ...away, account_new_isp: false }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", {
        ...quiet,
        account_new_isp: true,
        account_new_os: true,
      }).reasons,
    ).toEqual(["unfamiliar_login"]);
    expect(
      evaluateAccount("login", { ...quiet, account_new_isp: true }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", { ...away, account_known_device: true }).verdict,
    ).toBe("allow");
  });

  test("a password login from a new browser on an account with trusted browsers asks for a code", () => {
    const fresh = { ...quiet, account_new_device: true };
    expect(evaluateAccount("login", fresh).reasons).toEqual([
      "new_device_login",
    ]);
    expect(evaluateAccount("login", fresh, { method: "passkey" }).verdict).toBe(
      "allow",
    );
    expect(evaluateAccount("password_reset", fresh).verdict).toBe("allow");
  });

  test("a busy shared IP only counts as an attack when its logins fail", () => {
    const busy = { ...quiet, ip_accounts_1h: 300 };
    expect(evaluateAccount("login", busy).verdict).toBe("allow");
    expect(
      evaluateAccount("login", {
        ...busy,
        ip_failures_1h: 40,
        ip_fail_ratio_1h: 0.1,
      }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", {
        ...busy,
        ip_failures_1h: 200,
        ip_fail_ratio_1h: 0.8,
      }).reasons,
    ).toEqual(["ip_many_accounts"]);
    expect(
      evaluateAccount("login", {
        ...busy,
        ip_failures_1h: 200,
        ip_fail_ratio_1h: 0.8,
        account_known_device: true,
      }).verdict,
    ).toBe("allow");
  });

  test("a known browser gets a code after many failures since it was last proven", () => {
    const known = { ...quiet, account_known_device: true };
    expect(evaluateAccount("login", known).verdict).toBe("allow");
    expect(
      evaluateAccount("login", { ...known, account_failures_24h: 30 }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("login", { ...known, account_device_failures: 10 })
        .reasons,
    ).toEqual(["account_many_failures"]);
  });
});

describe("account rules", () => {
  const rule = (action, conditions) =>
    validateRules([{ name: "r", action, conditions }]);

  test("challenge needs an account field", () => {
    expect(
      rule("challenge", [{ field: "country", op: "eq", value: "US" }]).error,
    ).toContain("account field");
    expect(
      rule("challenge", [
        { field: "account_failures_24h", op: "gte", value: 5 },
      ]).rules,
    ).toHaveLength(1);
  });

  test("account and email domain list entries normalize", () => {
    expect(normalizeEntry("account", "0AC2E576A0439C38")).toBe(
      "account:0ac2e576a0439c38",
    );
    expect(normalizeEntry("account", "jane@example.com")).toBeNull();
    expect(normalizeEntry("email_domain", "@Mailinator.com.")).toBe(
      "email_domain:mailinator.com",
    );
    expect(normalizeEntry("email_domain", "jane@yopmail.fr")).toBe(
      "email_domain:yopmail.fr",
    );
    expect(normalizeEntry("email_domain", "not a domain")).toBeNull();
    expect(
      rule("allow", [{ field: "account_list", op: "in_list", value: "l_x" }])
        .rules,
    ).toHaveLength(1);
  });

  test("a flag only account events carry makes an account rule", () => {
    const on = (value) => [{ field: "flag", op: "has", value }];
    expect(
      rule("challenge", on("account:sensitive_unproven")).rules,
    ).toHaveLength(1);
    expect(isAccountRule({ conditions: on("signal:tor_ip") })).toBe(true);
    expect(isAccountRule({ conditions: on("headless") })).toBe(false);
    expect(rule("harder", on("account:password_spray")).error).toContain(
      "can't make the puzzle harder",
    );
  });

  test("harder can't use account fields", () => {
    expect(
      rule("harder", [{ field: "account_failures_24h", op: "gte", value: 5 }])
        .error,
    ).toContain("can't make the puzzle harder");
  });

  test("harder can use fields Cap only knows after the solve", () => {
    for (const condition of [
      { field: "score", op: "lt", value: 50 },
      { field: "flag", op: "has", value: "headless" },
      { field: "solve_ms", op: "lt", value: 100 },
    ])
      expect(rule("harder", [condition]).rules).toHaveLength(1);
    expect(
      rule("harder", [{ field: "country", op: "eq", value: "BR" }]).rules,
    ).toHaveLength(1);
  });
});

describe("login methods and factors", () => {
  test("phones normalize to E.164 and keep only the calling code", () => {
    expect(phoneOf("+351 912 345 678")).toEqual({
      e164: "+351912345678",
      callingCode: "351",
      type: "MOBILE",
    });
    expect(phoneOf("+1 (415) 555-0100").callingCode).toBe("1");
    expect(phoneOf("0044 20 7946 0958")).toEqual({
      e164: "+442079460958",
      callingCode: "44",
      type: "FIXED_LINE",
    });
    expect(paidNumber(phoneOf("+1 900 555 1234").type)).toBe(true);
    expect(paidNumber(phoneOf("+44 70 1234 5678").type)).toBe(true);
    expect(paidNumber(phoneOf("+49 170 1234567").type)).toBe(false);
    expect(phoneOf("+7 912 345 6789").callingCode).toBe("7");
    expect(phoneOf("912345678")).toBeNull();
    expect(phoneOf("+12")).toBeNull();
    expect(phoneOf("jane@example.com")).toBeNull();
  });

  test("account input validates method, provider, event and factors", () => {
    const base = { identifier: "jane@example.com" };
    expect(parseAccountInput(base).method).toBe("password");
    expect(parseAccountInput({ ...base, event: "signup" }).method).toBeNull();
    expect(
      parseAccountInput({ ...base, method: "oauth", provider: "GitHub" }),
    ).toMatchObject({ method: "oauth", provider: "github" });
    expect(
      parseAccountInput({ ...base, method: "carrier_pigeon" }).error,
    ).toContain("method must be one of");
    expect(
      parseAccountInput({ ...base, method: "password", provider: "google" })
        .error,
    ).toContain("provider needs method oauth or sso");
    expect(parseAccountInput({ ...base, event: "logn" }).error).toContain(
      "event must be one of",
    );
    expect(parseAccountInput({ ...base, event: "otp_request" }).method).toBe(
      "email_otp",
    );
    expect(
      parseAccountInput({
        ...base,
        event: "otp_request",
        method: "password",
      }).error,
    ).toContain("otp_request takes method");
    expect(
      parseAccountInput({ ...base, event: "magic_link_request" }).method,
    ).toBe("magic_link");
    expect(
      parseAccountInput({ ...base, factors: ["totp", "fax"] }).error,
    ).toContain("factors must be");
    expect(parseAccountInput({ ...base, phone: "912345678" }).error).toContain(
      "phone needs",
    );
    const synced = parseAccountInput({
      ...base,
      factors: ["sms", "totp"],
      phone: "+44 7700 900123",
    });
    expect(synced.profile).toMatchObject({
      factors: ["totp", "sms"],
      mfa: true,
    });
    expect(synced.phone.callingCode).toBe("44");
    expect(parseAccountInput({ ...base, factors: ["email"] }).profile.mfa).toBe(
      false,
    );
  });

  test("amr counts as proof only with a second factor", () => {
    expect(parseAmr(["PWD", "mfa", "made_up"])).toEqual(["pwd", "mfa"]);
    expect(parseAmr("mfa")).toBe(false);
    expect(amrProof(["pwd"])).toBe(false);
    expect(amrProof(["pin"])).toBe(false);
    expect(amrProof(["pwd", "mfa"])).toBe(true);
    expect(amrProof(["hwk", "pin"])).toBe(true);
    expect(amrProof(["swk"])).toBe(true);
    expect(amrProof(null)).toBe(false);
    expect(amrFactor(["pwd", "otp"])).toBe("totp");
    expect(amrFactor(["hwk", "pin"])).toBe("security_key");
  });

  test("step-up methods follow the account's factors, strongest first", () => {
    const s = { account_factors: ["sms", "email", "totp", "passkey"] };
    expect(stepupMethods("login", "challenge", s)).toEqual([
      "passkey",
      "totp",
      "email_link",
      "email_code",
      "sms_code",
    ]);
    expect(suggestion("login", "challenge", s)).toBe("passkey");
    const phoneOnly = { account_factors: ["sms"] };
    expect(stepupMethods("login", "challenge", phoneOnly)).toEqual([
      "sms_code",
    ]);
    expect(suggestion("login", "challenge", phoneOnly)).toBe("sms_code");
    expect(stepupMethods("login", "challenge", { account_mfa: true })).toEqual([
      "mfa",
      "email_link",
      "email_code",
    ]);
    expect(suggestion("login", "challenge", {})).toBe("email_code");
    expect(stepupMethods("signup", "challenge", s)).toEqual(["verify_email"]);
    expect(stepupMethods("magic_link_request", "challenge", s)).toEqual([
      "passkey",
      "totp",
    ]);
    expect(suggestion("otp_request", "challenge", phoneOnly)).toBe("wait");
    expect(stepupMethods("login", "allow", s)).toEqual([]);
  });

  test("sensitive changes need a proven browser", () => {
    expect(
      evaluateAccount("email_change", { ...quiet, account_proven: false })
        .reasons,
    ).toEqual(["sensitive_unproven"]);
    expect(
      evaluateAccount("email_change", { ...quiet, account_proven: true })
        .verdict,
    ).toBe("allow");
    expect(
      evaluateAccount(
        "login",
        { ...quiet, account_failures_24h: 50 },
        { proof: true, leaked: "pair" },
      ),
    ).toEqual({ verdict: "allow", reasons: [] });
  });

  test("strangers flooding sends or texts can't block the owner's usual ISP or browser", () => {
    const flooded = {
      ...quiet,
      account_known: true,
      account_sends_1h: 40,
      account_sends_24h: 40,
      account_last_send_min: 2,
      ip_sends_1h: 0,
      ip_send_accounts_1h: 0,
      ip_sms_accounts_1h: 0,
      ip_sms_countries_1h: 0,
      asn_sms_accounts_1h: 0,
      asn_sms_countries_1h: 0,
      phone_sms_1h: 9,
    };
    const reasons = (s) =>
      evaluateAccount("otp_request", s, { method: "sms_otp" }).reasons;
    expect(reasons({ ...flooded, account_new_isp: true })).toEqual([
      "account_many_sends",
      "phone_many_sms",
    ]);
    expect(reasons({ ...flooded, account_new_isp: false })).toEqual([]);
    expect(
      reasons({ ...flooded, account_known: false, account_new_isp: false }),
    ).toEqual(["account_many_sends", "phone_many_sms"]);
    expect(
      reasons({
        ...flooded,
        account_new_isp: true,
        account_known_device: true,
      }),
    ).toEqual([]);
  });

  test("send requests count per account and per IP, and SMS checks toll fraud", () => {
    const sends = {
      ...quiet,
      account_sends_1h: 0,
      account_sends_24h: 0,
      ip_sends_1h: 0,
      ip_send_accounts_1h: 0,
      ip_sms_accounts_1h: 0,
      ip_sms_countries_1h: 0,
      asn_sms_accounts_1h: 0,
      asn_sms_countries_1h: 0,
    };
    expect(evaluateAccount("magic_link_request", sends).verdict).toBe("allow");
    expect(
      evaluateAccount("magic_link_request", {
        ...sends,
        account_network_sends_1h: 5,
      }).reasons,
    ).toEqual(["account_many_sends"]);
    expect(
      evaluateAccount("magic_link_request", { ...sends, account_sends_1h: 5 })
        .verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("magic_link_request", {
        ...sends,
        account_sends_1h: 20,
        account_last_send_min: 3,
      }).reasons,
    ).toEqual(["account_many_sends"]);
    expect(
      evaluateAccount("magic_link_request", {
        ...sends,
        account_sends_1h: 20,
        account_last_send_min: 16,
      }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("magic_link_request", {
        ...sends,
        account_sends_1h: 40,
        account_known_network: true,
      }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("magic_link_request", {
        ...sends,
        account_sends_24h: 12,
        account_known_device: true,
      }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("otp_request", { ...sends, ip_send_accounts_1h: 25 })
        .reasons,
    ).toEqual(["ip_many_send_accounts"]);
    const pumped = { ...sends, ip_sms_countries_1h: 4 };
    expect(
      evaluateAccount("otp_request", pumped, { method: "email_otp" }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("otp_request", pumped, { method: "sms_otp" }).reasons,
    ).toEqual(["sms_toll_fraud"]);
  });

  test("account protection is off unless a project turns it on", () => {
    expect(accountDefaults.enabled).toBe(false);
    expect(accountConfig({}).enabled).toBe(false);
    expect(accountConfig({ account: { mode: "enforce" } }).enabled).toBe(false);
    expect(accountConfig({ account: { enabled: "true" } }).enabled).toBe(false);
    expect(accountConfig({ account: { enabled: true } }).enabled).toBe(true);
  });

  test("account settings default to today's values and stay in bounds", () => {
    const d = accountConfig({});
    expect(d).toMatchObject({
      smsPerHour: 5,
      smsPerIpHour: 30,
      tollIpAccounts: 10,
      tollIpCountries: 3,
      tollAsnAccounts: 50,
      tollAsnCountries: 10,
      sendsPerHour: 5,
      sendsPerDay: 10,
      ipSendsPerHour: 100,
      ipSendAccounts: 25,
      sensitiveEvents: SENSITIVE_EVENTS,
      networkProof: false,
      mailProof: false,
      challengeWhenSlow: false,
    });
    expect(
      accountConfig({ account: { challengeWhenSlow: true } }).challengeWhenSlow,
    ).toBe(true);
    expect(
      accountConfig({ account: { challengeWhenSlow: "yes" } })
        .challengeWhenSlow,
    ).toBe(false);
    expect(slowVerdict("login", d)).toBe("allow");
    expect(slowVerdict("password_change", d)).toBe("challenge");
    expect(
      slowVerdict(
        "login",
        accountConfig({ account: { challengeWhenSlow: true } }),
      ),
    ).toBe("challenge");
    expect(accountConfig({ account: accountDefaults })).toEqual(d);
    const wild = accountConfig({
      account: {
        smsPerHour: 99,
        sendsPerHour: 0,
        sendsPerDay: -4,
        tollAsnAccounts: "12",
        ipSendAccounts: 1,
        sensitiveEvents: ["email_change", "login", "recovery"],
        networkProof: "yes",
        mailProof: true,
      },
    });
    expect(wild).toMatchObject({
      smsPerHour: 5,
      sendsPerHour: 2,
      sendsPerDay: 3,
      tollAsnAccounts: 12,
      ipSendAccounts: 2,
      sensitiveEvents: ["email_change", "recovery"],
      networkProof: false,
      mailProof: true,
    });
    expect(
      accountConfig({ account: { sensitiveEvents: [] } }).sensitiveEvents,
    ).toEqual([]);
  });

  test("send, toll fraud and sensitive settings change the checks", () => {
    const sends = {
      ...quiet,
      account_sends_1h: 3,
      account_sends_24h: 3,
      account_network_sends_1h: 3,
      account_network_sends_24h: 3,
      ip_sends_1h: 8,
      ip_send_accounts_1h: 3,
      ip_sms_accounts_1h: 3,
      ip_sms_countries_1h: 1,
      asn_sms_accounts_1h: 3,
      asn_sms_countries_1h: 1,
    };
    expect(evaluateAccount("otp_request", sends).verdict).toBe("allow");
    const strict = accountConfig({
      account: {
        sendsPerHour: 3,
        ipSendsPerHour: 8,
        ipSendAccounts: 3,
        tollIpAccounts: 3,
      },
    });
    expect(
      evaluateAccount("otp_request", sends, {
        method: "sms_otp",
        config: strict,
      }).reasons,
    ).toEqual([
      "account_many_sends",
      "ip_many_sends",
      "ip_many_send_accounts",
      "sms_toll_fraud",
    ]);
    expect(
      evaluateAccount(
        "otp_request",
        { ...sends, account_known_device: true },
        { config: strict },
      ).reasons,
    ).not.toContain("account_many_sends");
    expect(tollFraud(sends)).toBe(false);
    expect(refusedNumber({ ...sends, phone_paid: true })).toBe(false);
    const refuse = accountConfig({ account: { refusePaidNumbers: true } });
    expect(tollFraud({ ...sends, phone_paid: true }, refuse)).toBe(false);
    expect(refusedNumber({ ...sends, phone_paid: true }, refuse)).toBe(true);
    const paid = evaluateAccount(
      "otp_request",
      { ...sends, phone_paid: true },
      { method: "sms_otp", config: refuse },
    ).reasons;
    expect(paid).toContain("phone_paid_number");
    expect(paid).not.toContain("sms_toll_fraud");
    expect(tollFraud(sends, strict)).toBe(true);
    const loose = accountConfig({ account: { tollIpCountries: 10 } });
    expect(tollFraud({ ...sends, ip_sms_countries_1h: 4 })).toBe(true);
    expect(tollFraud({ ...sends, ip_sms_countries_1h: 4 }, loose)).toBe(false);
    const some = accountConfig({
      account: { sensitiveEvents: ["mfa_change"] },
    });
    const unproven = { ...quiet, account_proven: false };
    expect(
      evaluateAccount("email_change", unproven, { config: some }).verdict,
    ).toBe("allow");
    expect(
      evaluateAccount("mfa_change", unproven, { config: some }).reasons,
    ).toEqual(["sensitive_unproven"]);
    expect(
      evaluateAccount("email_change", unproven, {
        config: some,
        leaked: "pair",
      }).reasons,
    ).toEqual(["leaked_credentials"]);
  });

  test("method, factor and send fields work in rules", () => {
    const r = validateRules([
      {
        name: "sms pumping",
        action: "challenge",
        match: "any",
        conditions: [
          { field: "account_method", op: "eq", value: "sms_otp" },
          { field: "ip_sms_countries_1h", op: "gte", value: 2 },
          { field: "account_sensitive", op: "is_true" },
          { field: "account_strong_factor_count", op: "eq", value: 0 },
        ],
      },
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rules).toHaveLength(1);
  });
});

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";
let redisAvailable = false;
try {
  const probe = new RedisClient(REDIS_URL);
  await probe.send("PING", []);
  redisAvailable = true;
} catch {}

if (!redisAvailable) {
  test.skip("account integration skipped (no redis)", () => {});
} else {
  process.env.REDIS_URL = REDIS_URL;
  const { Elysia } = await import("elysia");
  const { capServer, invalidateKeyCache } = await import("../src/cap.js");
  const { siteverifyServer } = await import("../src/siteverify.js");
  const { accountServer } = await import("../src/account/routes.js");
  const { clearSiteCache } = await import("../src/account/store.js");
  const { db } = await import("../src/db.js");
  const { hashSecret } = await import("../src/secret-hash.js");
  const { setHeaders } = await import("../src/settings-cache.js");
  const { saveRules } = await import("../src/policy/rules.js");
  const { saveConnector, validateConnector } = await import(
    "../src/account/connectors.js"
  );
  process.env.ADMIN_KEY ||= "test-admin-key-1234567890";

  const app = new Elysia()
    .use(capServer)
    .use(siteverifyServer)
    .use(accountServer);
  const SK = `acct${Math.random().toString(16).slice(2, 10)}`;
  const SECRET = "account-test-secret-0123456789abcdef";
  const JWT = "account-test-jwt-secret-32-bytes-pad!";

  const prng = (seed, length) => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
    }
    let state = h >>> 0;
    let out = "";
    while (out.length < length) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      out += state.toString(16).padStart(8, "0");
    }
    return out.slice(0, length);
  };
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const solve = (token, { c, s, d }) =>
    Array.from({ length: c }, (_, i) => {
      const salt = prng(`${token}${i + 1}`, s);
      const target = prng(`${token}${i + 1}d`, d);
      let n = 0;
      while (!sha(salt + n).startsWith(target)) n++;
      return n;
    });

  const post = (path, body, headers = {}) =>
    app.handle(
      new Request(`http://localhost/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body ?? {}),
      }),
    );

  const asn = 64500;
  const visitor = (ip, country = "PT", net = asn) => ({
    "x-forwarded-for": ip,
    "x-country": country,
    "x-asn": String(net),
  });

  const devices = new Map();

  async function token(headers, _account, device) {
    const ch = await (await post(`${SK}/challenge`, {}, headers)).json();
    const res = await (
      await post(
        `${SK}/redeem`,
        { token: ch.token, solutions: solve(ch.token, ch.challenge) },
        headers,
      )
    ).json();
    expect(res).toMatchObject({ success: true, token: expect.any(String) });
    if (device) devices.set(res.token, device);
    const factor = ch.challenge.c / 2;
    return { ...res, ...(factor > 1 && { factor }) };
  }

  const calmSite = async () => {
    const keys = await db.send("KEYS", [`acs:${SK}:*`]);
    if (keys?.length) await db.send("DEL", keys);
    clearSiteCache(SK);
  };

  const verify = async (response, account) =>
    (
      await post("siteverify", {
        secret: SECRET,
        response,
        account:
          account && devices.has(response) && account.device === undefined
            ? { ...account, device: devices.get(response) }
            : account,
      })
    ).json();

  beforeAll(async () => {
    setHeaders({
      ipHeader: "X-Forwarded-For",
      countryHeader: "X-Country",
      asnHeader: "X-Asn",
    });
    const limits = await db.send("KEYS", ["rl:*"]);
    if (limits?.length) await db.send("DEL", limits);
    await db.send("HSET", [
      `key:${SK}`,
      "config",
      JSON.stringify({
        challengeCount: 2,
        saltSize: 8,
        difficulty: 1,
        instrumentation: false,
        account: { enabled: true, maxFactor: 3, mode: "enforce" },
      }),
      "jwtSecret",
      JWT,
      "secretHash",
      hashSecret(SECRET),
    ]);
    invalidateKeyCache(SK);
  });

  afterAll(async () => {
    const keys = await db.send("KEYS", [`*${SK}*`]);
    if (keys?.length) await db.send("DEL", keys);
    setHeaders({ ipHeader: "", countryHeader: "", asnHeader: "" });
  });

  describe("account flow", () => {
    beforeEach(calmSite);

    test("siteverify without account is unchanged", async () => {
      const t = await token(visitor("198.51.100.1"));
      const v = await verify(t.token);
      expect(v.success).toBe(true);
      expect(v.account).toBeUndefined();
    });

    test("a correct password never trusts the network, the site's second factor does", async () => {
      const t = await token(visitor("198.51.100.2"), "quiet@example.com");
      const v = await verify(t.token, {
        event: "login",
        identifier: "Quiet@Example.com",
      });
      expect(v.success).toBe(true);
      expect(v.account.metrics.account_failures_24h).toBe(0);
      const report = await (
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "succeeded",
        })
      ).json();
      expect(report.account.verdict).toBe("allow");
      const t2 = await token(visitor("198.51.100.3"), "quiet@example.com");
      const v2 = await verify(t2.token, { identifier: "quiet@example.com" });
      expect(v2.account.metrics.account_known_network).toBe(false);
      const trusted = await (
        await post(`${SK}/trust`, {
          secret: SECRET,
          response: t2.token,
          factor: "totp",
        })
      ).json();
      expect(trusted.success).toBe(true);
      const t3 = await token(visitor("198.51.100.4"), "quiet@example.com");
      const v3 = await verify(t3.token, { identifier: "quiet@example.com" });
      expect(v3.account.metrics.account_known_network).toBe(true);
    });

    test("failures from many networks ask for a code and never lock the account", async () => {
      const victim = "victim@example.com";
      for (let i = 0; i < 14; i++) {
        const t = await token(visitor(`203.0.113.${i + 1}`, "PT", 64600 + i));
        await verify(t.token, { identifier: victim });
        const r = await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
        expect(r.status).toBe(200);
      }
      const t = await token(visitor("203.0.113.200", "PT", 64999), victim);
      expect(t.success).toBe(true);
      expect(t.factor).toBeUndefined();
      const v = await verify(t.token, { identifier: victim });
      expect(v.success).toBe(true);
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.metrics.account_failures_24h).toBe(14);
      const ids = v.account.reasons.map((r) => r.id);
      expect(ids).toContain("account_many_failures");
      expect(ids).toContain("account_many_networks");
    });

    test("a challenged success gets a one-time code that trusts the network", async () => {
      const victim = "victim@example.com";
      const headers = visitor("203.0.113.202", "ES", 65001);
      const t = await token(headers, victim);
      await verify(t.token, { identifier: victim });
      const report = await (
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "succeeded",
        })
      ).json();
      expect(report.account.verdict).toBe("challenge");
      const { id, code } = report.account.stepup;
      expect(code).toMatch(/^\d{6}$/);
      const wrong = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id,
          code: code === "000000" ? "111111" : "000000",
        })
      ).json();
      expect(wrong).toEqual({
        success: false,
        error: "wrong_code",
        attemptsLeft: 4,
      });
      const ok = await (
        await post(`${SK}/stepup/verify`, { secret: SECRET, id, code })
      ).json();
      expect(ok.success).toBe(true);
      const again = await (
        await post(`${SK}/stepup/verify`, { secret: SECRET, id, code })
      ).json();
      expect(again.error).toBe("not_found");
      const t2 = await token(headers, victim);
      const v2 = await verify(t2.token, { identifier: victim });
      expect(v2.account.metrics.account_known_network).toBe(true);
    });

    test("an email link trusts the browser so its owner skips codes from new networks", async () => {
      const owner = "traveler@example.com";
      const laptop = "a".repeat(32);
      for (let i = 0; i < 12; i++) {
        const t = await token(visitor(`198.18.0.${i + 1}`, "RU", 64800 + i));
        await verify(t.token, { identifier: owner });
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
      }
      const first = await token(
        visitor("198.18.1.1", "PT", 3243),
        owner,
        laptop,
      );
      await verify(first.token, { identifier: owner });
      const report = await (
        await post(`${SK}/report`, {
          secret: SECRET,
          response: first.token,
          status: "succeeded",
        })
      ).json();
      expect(report.account.methods).toEqual(["email_link", "email_code"]);
      const { link, id } = report.account.stepup;
      expect(link).toMatch(/^[\w-]{32}$/);
      const elsewhere = await (
        await post(`${SK}/stepup/verify`, { secret: SECRET, link })
      ).json();
      expect(elsewhere).toEqual({ success: false, error: "other_browser" });
      const forged = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          link,
          id: "0".repeat(24),
        })
      ).json();
      expect(forged.error).toBe("other_browser");
      const ok = await (
        await post(`${SK}/stepup/verify`, { secret: SECRET, link, id })
      ).json();
      expect(ok.success).toBe(true);
      expect(ok.id).toBe(id);
      const reused = await (
        await post(`${SK}/stepup/verify`, { secret: SECRET, link, id })
      ).json();
      expect(reused.error).toBe("not_found");
      const away = await token(
        visitor("198.18.2.1", "JP", 2516),
        owner,
        laptop,
      );
      expect(away.factor).toBeUndefined();
      const v = await verify(away.token, { identifier: owner });
      expect(v.account.metrics.account_known_device).toBe(true);
      expect(v.account.verdict).toBe("allow");
      const other = await token(
        visitor("198.18.2.2", "JP", 2516),
        owner,
        "b".repeat(32),
      );
      const v2 = await verify(other.token, { identifier: owner });
      expect(v2.account.metrics.account_new_device).toBe(true);
      expect(v2.account.verdict).toBe("challenge");
    });

    test("codes lock after five wrong tries", async () => {
      const issued = await (
        await post(`${SK}/stepup`, {
          secret: SECRET,
          account: { identifier: "tries@example.com" },
        })
      ).json();
      for (let i = 0; i < 5; i++)
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: issued.stepup.id,
          code: "abcdef",
        });
      const last = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: issued.stepup.id,
          code: issued.stepup.code,
        })
      ).json();
      expect(last.error).toBe("too_many_attempts");
    });

    test("signups catch gmail alias reuse", async () => {
      const a = await token(visitor("192.0.2.10"));
      const first = await verify(a.token, {
        event: "signup",
        identifier: "farm.er+1@gmail.com",
      });
      expect(first.account.verdict).toBe("allow");
      const b = await token(visitor("192.0.2.11"));
      const second = await verify(b.token, {
        event: "signup",
        identifier: "farmer+2@googlemail.com",
      });
      expect(second.account.reasons.map((r) => r.id)).toContain(
        "email_alias_reuse",
      );
      expect(second.account.suggest).toBe("verify_email");
      expect(second.account.metrics.email_domain).toBe("googlemail.com");
    });

    test("site-wide failures make every new puzzle harder", async () => {
      for (let i = 0; i < 60; i++) {
        await post(`${SK}/report`, {
          secret: SECRET,
          status: "failed",
          reason: "unknown_account",
          account: { identifier: `stuffed${i}@example.org` },
        });
      }
      const sk = await db.send("KEYS", [`acs:${SK}:att:m:*`]);
      expect(sk).toBeDefined();
      for (let i = 0; i < 60; i++) {
        const t = await token(
          visitor(`192.0.2.${100 + (i % 50)}`, "US", 65100),
        );
        await verify(t.token, { identifier: `stuffed${i}@example.org` });
      }
      clearSiteCache(SK);
      const ch = await (
        await post(`${SK}/challenge`, {}, visitor("192.0.2.250"))
      ).json();
      expect(ch.challenge.c).toBe(4);
    }, 30_000);

    test("lastActive from the site makes a new-country login ask for a code", async () => {
      const email = "sleeper@example.com";
      const home = visitor("198.51.100.60", "PT", 3243);
      const first = await token(home, email);
      await verify(first.token, { identifier: email });
      await post(`${SK}/report`, {
        secret: SECRET,
        response: first.token,
        status: "succeeded",
      });
      await post(`${SK}/trust`, {
        secret: SECRET,
        response: first.token,
        factor: "totp",
      });
      const keys = await db.send("KEYS", [`acct:${SK}:*`]);
      const away = await token(visitor("203.0.113.90", "BR", 28573), email);
      const year = Date.now() - 200 * 86_400_000;
      const v = await verify(away.token, {
        identifier: email,
        lastActive: new Date(year).toISOString(),
        mfa: true,
      });
      for (const k of keys) await db.send("HSET", [k, "ok", String(year)]);
      const again = await verify(
        (await token(visitor("203.0.113.91", "BR", 28573), email)).token,
        { identifier: email, lastActive: year, mfa: true },
      );
      expect(v.account.metrics.account_new_country).toBe(true);
      expect(again.account.reasons.map((r) => r.id)).toContain(
        "dormant_new_country",
      );
      expect(again.account.suggest).toBe("mfa");
    });

    test("a report keeps the signup event from siteverify", async () => {
      const t = await token(visitor("192.0.2.41"));
      await verify(t.token, {
        identifier: "fresh@example.net",
        event: "signup",
      });
      const r = await (
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "succeeded",
        })
      ).json();
      expect(r.account.metrics.email_domain).toBe("example.net");
      const status = await integrationStatus(SK, {});
      expect(status.counts.ev_signup).toBeGreaterThan(0);
      expect(status.checks.find((c) => c.id === "report").status).toBe("ok");
    });

    test("report coverage only counts logins and signups", async () => {
      const sk = "coverage_scope";
      for (let i = 0; i < 4; i++)
        await noteIntegration(sk, ["sv", "ev_login", "rep_ok"]);
      for (let i = 0; i < 6; i++)
        await noteIntegration(sk, ["sv", "ev_password_change"]);
      const status = await integrationStatus(sk, {});
      const coverage = status.checks.find((c) => c.id === "report_coverage");
      expect(coverage.status).toBe("ok");
      expect(coverage.title).toBe("100% of logins and signups were reported");
    });

    test("the integration check names the fields siteverify refused", async () => {
      const t = await token(visitor("192.0.2.43"));
      const r = await verify(t.token, {
        identifier: "typo@example.net",
        event: "sign-in",
      });
      expect(r.account.verdict).toBe("challenge");
      const status = await integrationStatus(SK, {});
      const refused = status.checks.find((c) => c.id === "refused");
      expect(refused.status).toBe("warning");
      expect(refused.fix).toContain("Event must be one of login");
      expect(Object.keys(status.counts).some((k) => k.includes(" "))).toBe(
        false,
      );
    });

    test("email codes back off when they go unused", async () => {
      const account = { identifier: "spammed@example.com" };
      const codes = [];
      for (let i = 0; i < 3; i++)
        codes.push(
          await (
            await post(`${SK}/stepup`, { secret: SECRET, account })
          ).json(),
        );
      expect(codes[0].success).toBe(true);
      expect(codes[1].success).toBe(true);
      expect(codes[2]).toMatchObject({
        success: false,
        error: "too_many_codes",
      });
      expect(codes[2].retryAfter).toBeGreaterThan(0);
    });

    test("an IP failing many logins pays more, a busy office with typos doesn't", async () => {
      const login = async (headers, i, failed) => {
        const t = await token(headers);
        await verify(t.token, { identifier: `crowd${i}@example.net` });
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: failed ? "failed" : "succeeded",
          ...(failed && { reason: "bad_password" }),
        });
      };
      const attacker = visitor("73.15.10.7", "US", 7922);
      for (let i = 0; i < 12; i++) await login(attacker, `a${i}`, true);
      const office = visitor("81.2.69.160", "GB", 3352);
      for (let i = 0; i < 4; i++) await login(office, `o${i}`, i === 0);
      for (let i = 0; i < 400; i++)
        await noteNetworkOutcome(
          SK,
          { ip: "81.2.69.160", asn: 3352 },
          i % 5 === 0,
        );

      const hit = await token(attacker);
      expect(hit.factor).toBe(3);
      const record = JSON.parse(await db.get(`token:${hit.token}`));
      expect(record.f).toContain("harder_x3");
      expect((await token(office)).factor).toBeUndefined();
      const neighbor = { ip: "73.15.10.99", asn: 7922 };
      expect(await networkPressure(SK, neighbor, [], 3)).toEqual({
        factor: 1,
        reasons: [],
      });
      for (let i = 20; i < 24; i++)
        await login(visitor(`73.15.10.${i}`, "US", 7922), `r${i}`, true);
      expect(await networkPressure(SK, neighbor, [], 3)).toEqual({
        factor: 1.2,
        reasons: ["range_failures"],
      });
      expect(
        (await token(visitor("73.15.200.1", "US", 7922))).factor,
      ).toBeUndefined();
      expect((await token(visitor("45.33.200.1", "US", 63949))).factor).toBe(
        1.5,
      );
    }, 30_000);

    test("a made-up browser ID never inherits trust", async () => {
      const email = "owner.device@example.com";
      const headers = visitor("81.2.69.10", "GB", 3352);
      const guess = await token(headers, email, "0".repeat(32));
      const v = await verify(guess.token, {
        identifier: email,
        event: "password_change",
      });
      expect(v.account.metrics.account_known_device).toBe(false);
      expect(v.account.verdict).toBe("challenge");
      const junk = await token(headers, email, "not-a-device");
      expect(
        JSON.parse(await db.get(`token:${junk.token}`)).dv,
      ).toBeUndefined();
    });

    test("observe mode answers allow, records the verdict and keeps the normal puzzle", async () => {
      const raw = await db.hget(`key:${SK}`, "config");
      const config = JSON.parse(raw);
      await db.send("HSET", [
        `key:${SK}`,
        "config",
        JSON.stringify({
          ...config,
          account: { enabled: true, maxFactor: 3, mode: "observe" },
        }),
      ]);
      invalidateKeyCache(SK);
      const victim = "observed@example.com";
      for (let i = 0; i < 12; i++)
        await post(`${SK}/report`, {
          secret: SECRET,
          status: "failed",
          reason: "bad_password",
          account: { identifier: victim },
        });
      const t = await token(
        visitor("73.15.10.8", "US", 7922),
        victim,
        "7".repeat(32),
      );
      expect(t.factor).toBeUndefined();
      const challenge = await (
        await post(`${SK}/challenge`, {}, visitor("73.15.10.8", "US", 7922))
      ).json();
      expect(challenge.challenge.c).toBe(2);
      const v = await verify(t.token, { identifier: victim });
      expect(v.account.verdict).toBe("allow");
      expect(v.account.wouldBe).toBe("challenge");
      expect(v.account.wouldSuggest).toBe("email_code");
      const recovery = await verify(
        (await token(visitor("73.15.10.10", "US", 7922))).token,
        { identifier: victim, event: "recovery" },
      );
      expect(recovery.account.verdict).toBe("challenge");
      expect(recovery.account.reasons.map((r) => r.id)).toContain(
        "sensitive_unproven",
      );
      await post(`${SK}/report`, {
        secret: SECRET,
        response: t.token,
        status: "succeeded",
      });
      await db.send("HSET", [`key:${SK}`, "config", raw]);
      invalidateKeyCache(SK);
      const back = await token(
        visitor("73.15.10.9", "US", 7922),
        victim,
        "7".repeat(32),
      );
      const v2 = await verify(back.token, { identifier: victim });
      expect(v2.account.metrics.account_last_success_days).toBeNull();
      expect(v2.account.reasons.map((r) => r.id)).not.toContain(
        "new_device_login",
      );
    });

    test("synced profiles map usernames and emails to one account", async () => {
      const sync = await (
        await post(`${SK}/accounts/sync`, {
          secret: SECRET,
          accounts: [
            {
              id: "u_77",
              emails: ["Mapped@Example.com"],
              usernames: ["mappy"],
              label: "mapped@example.com",
              lastActive: Date.now() - 3 * 86_400_000,
              mfa: true,
            },
          ],
        })
      ).json();
      expect(sync).toMatchObject({ success: true, synced: 1 });
      const t = await token(visitor("192.0.2.70"), "mappy");
      const v = await verify(t.token, { identifier: "mapped@example.com" });
      expect(v.account.metrics.account_mfa).toBe(true);
      expect(v.account.metrics.account_inactive_days).toBe(3);
      const byName = await verify((await token(visitor("192.0.2.71"))).token, {
        identifier: "MAPPY",
      });
      expect(byName.account.metrics.account_mfa).toBe(true);
      const removed = await (
        await post(`${SK}/accounts/sync`, {
          secret: SECRET,
          accounts: [{ id: "u_77", deleted: true }],
        })
      ).json();
      expect(removed.deleted).toBe(1);
      const after = await verify((await token(visitor("192.0.2.72"))).token, {
        identifier: "mappy",
      });
      expect(after.account.metrics.account_mfa).toBeNull();
    });

    test("failures add up across a synced account's email and username", async () => {
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [
          {
            id: "u_88",
            emails: ["split@example.com"],
            usernames: ["splitter"],
          },
        ],
      });
      for (let i = 0; i < 8; i++) {
        const t = await token(visitor(`198.51.100.${i + 10}`, "US", 64700 + i));
        const verified = await verify(t.token, {
          identifier: i % 2 ? "splitter" : "split@example.com",
        });
        expect(verified.success).toBe(true);
        expect(verified.account.error).toBeUndefined();
        const report = await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
        expect(await report.json()).toMatchObject({ success: true });
      }
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_88", lastActive: Date.now() }],
      });
      const t = await token(visitor("198.51.100.99", "US", 64799), "SPLITTER");
      const v = await verify(t.token, { identifier: "split@example.com" });
      expect(v.account.metrics.account_failures_24h).toBe(8);
    });

    test("sync stores name and avatar and returns them with labels", async () => {
      const { people, labels } = await import("../src/account/profiles.js");
      const { resolveIdentity } = await import("../src/account/identity.js");
      const { scopeOf } = await import("../src/account/scope.js");
      const sk = await scopeOf(SK);
      const sync = await (
        await post(`${SK}/accounts/sync`, {
          secret: SECRET,
          accounts: [
            {
              id: "u_pic",
              emails: ["Pic@Example.com"],
              name: "  Ana Pires ",
              avatar: "https://avatars.example.com/ana.png",
            },
          ],
        })
      ).json();
      expect(sync).toMatchObject({ success: true, synced: 1 });
      const { account } = await resolveIdentity(sk, { id: "u_pic" });
      const short = account.slice(0, 16);
      expect((await people(sk, [short]))[short]).toEqual({
        label: "pic@example.com",
        name: "Ana Pires",
        avatar: "https://avatars.example.com/ana.png",
      });
      expect((await labels(sk, [short]))[short]).toBe("pic@example.com");
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_pic", avatar: null }],
      });
      expect((await people(sk, [short]))[short].avatar).toBeNull();
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_pic", deleted: true }],
      });
      expect(await people(sk, [short])).toEqual({});
    });

    test("sync rejects an avatar that isn't https", async () => {
      const r = await (
        await post(`${SK}/accounts/sync`, {
          secret: SECRET,
          accounts: [
            { id: "u_badpic", avatar: "http://avatars.example.com/a.png" },
            { id: "u_badpic2", avatar: "javascript:alert(1)" },
          ],
        })
      ).json();
      expect(r.success).toBe(false);
      expect(r.failed).toEqual([
        { index: 0, error: "invalid_avatar" },
        { index: 1, error: "invalid_avatar" },
      ]);
      const v = await verify((await token(visitor("192.0.2.140"))).token, {
        identifier: "badpic@example.com",
        user: { avatar: "http://avatars.example.com/a.png" },
      });
      expect(v.account.error).toContain("https");
    });

    test("siteverify labels an unknown account with a masked identifier", async () => {
      const { people } = await import("../src/account/profiles.js");
      const { resolveIdentity } = await import("../src/account/identity.js");
      const { scopeOf } = await import("../src/account/scope.js");
      const sk = await scopeOf(SK);
      const t = await token(visitor("198.18.42.1", "PT", 64842));
      await verify(t.token, {
        event: "signup",
        identifier: " Fresh.Signup@Example.COM ",
      });
      const { account } = await resolveIdentity(sk, {
        identifier: "fresh.signup@example.com",
      });
      const short = account.slice(0, 16);
      expect((await people(sk, [short]))[short]?.label).toBe(
        "f•••@example.com",
      );
      const t2 = await token(visitor("198.18.42.1", "PT", 64842));
      const verified = await verify(t2.token, {
        identifier: "fresh.signup@example.com",
      });
      expect(verified.success).toBe(true);
      expect(verified.account.error).toBeUndefined();
      const report = await post(`${SK}/report`, {
        secret: SECRET,
        response: t2.token,
        status: "succeeded",
      });
      expect(await report.json()).toMatchObject({ success: true });
      const t3 = await token(visitor("198.18.42.1", "PT", 64842));
      await verify(t3.token, { identifier: "fresh.signup@example.com" });
      expect((await people(sk, [short]))[short]?.label).toBe(
        "fresh.signup@example.com",
      );
      await db.send("DEL", [`acl:${sk}:${short}`, `acct:${sk}:${account}`]);
    });

    test("a successful login report names an account siteverify never saw", async () => {
      const { people } = await import("../src/account/profiles.js");
      const { resolveIdentity } = await import("../src/account/identity.js");
      const { scopeOf } = await import("../src/account/scope.js");
      const sk = await scopeOf(SK);
      const nameAfter = async (identifier, status) => {
        await post(`${SK}/report`, {
          secret: SECRET,
          status,
          account: { event: "login", identifier },
        });
        const { account } = await resolveIdentity(sk, { identifier });
        const short = account.slice(0, 16);
        return (await people(sk, [short]))[short]?.label ?? null;
      };
      expect(await nameAfter("reported@example.com", "failed")).toBeNull();
      expect(await nameAfter("reported@example.com", "succeeded")).toBe(
        "reported@example.com",
      );
    });

    test("masked labels keep only the first character and the domain or calling code", async () => {
      const { maskLabel } = await import("../src/account/profiles.js");
      expect(maskLabel("jane@example.com")).toBe("j•••@example.com");
      expect(maskLabel("+351912345678")).toBe("+351•••78");
      expect(maskLabel("hunter2")).toBe("h•••");
    });

    test("a synced label beats the typed identifier fallback", async () => {
      const { people } = await import("../src/account/profiles.js");
      const { resolveIdentity } = await import("../src/account/identity.js");
      const { scopeOf } = await import("../src/account/scope.js");
      const sk = await scopeOf(SK);
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [
          {
            id: "u_lbl",
            emails: ["labelled@example.com"],
            usernames: ["labelled"],
            label: "Labelled Person",
          },
        ],
      });
      const { account } = await resolveIdentity(sk, { id: "u_lbl" });
      const short = account.slice(0, 16);
      const t = await token(visitor("192.0.2.142"));
      await verify(t.token, { identifier: "labelled", id: "u_lbl" });
      const t2 = await token(visitor("192.0.2.143"));
      await verify(t2.token, { identifier: "LABELLED" });
      expect((await people(sk, [short]))[short].label).toBe("Labelled Person");
      expect(await db.send("HGET", [`acct:${sk}:${account}`, "lb"])).toBe(
        "Labelled Person",
      );
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_lbl", deleted: true }],
      });
    });

    test("sync rejects a wrong secret", async () => {
      const r = await post(`${SK}/accounts/sync`, {
        secret: "nope",
        accounts: [{ id: "x" }],
      });
      expect(r.status).toBe(403);
    });

    test("operator rules can deny and add flags at the account stage", async () => {
      await saveRules(SK, [
        {
          id: "deny-example-org",
          name: "Deny example.org",
          enabled: true,
          match: "all",
          conditions: [
            { field: "email_domain", op: "eq", value: "blocked.test" },
          ],
          action: "block",
        },
      ]);
      const t = await token(visitor("192.0.2.30"));
      const v = await verify(t.token, { identifier: "x@blocked.test" });
      expect(v.account.verdict).toBe("deny");
      expect(v.account.rules).toEqual(["deny-example-org"]);
      await saveRules(SK, []);
    });

    test("flag rules see the reasons and method of the account event", async () => {
      const on = (id, value) => ({
        id,
        name: id,
        enabled: true,
        match: "all",
        conditions: [{ field: "flag", op: "has", value }],
        action: "flag",
      });
      await saveRules(SK, [
        on("unproven", "account:sensitive_unproven"),
        on("password", "method:password"),
        on("spray", "account:password_spray"),
      ]);
      const t = await token(visitor("192.0.2.31"));
      const v = await verify(t.token, {
        identifier: "flagged@example.com",
        event: "password_change",
        method: "password",
      });
      expect(v.account.reasons.map((r) => r.id)).toContain(
        "sensitive_unproven",
      );
      expect(v.account.rules.toSorted()).toEqual(["password", "unproven"]);
      await saveRules(SK, []);
    });
  });

  describe("connectors", () => {
    const realFetch = globalThis.fetch;
    const calls = [];
    const reply = (url) => {
      if (url.includes("ipqualityscore.com/api/json/ip/"))
        return {
          success: true,
          fraud_score: 91,
          proxy: true,
          vpn: false,
          tor: false,
        };
      if (url.includes("api.abuseipdb.com")) throw new Error("down");
      if (url.includes("telemetry.stytch.com"))
        return {
          verdict: {
            action: "BLOCK",
            is_authentic_device: false,
            reasons: ["HEADLESS_BROWSER_AUTOMATION"],
          },
        };
      return null;
    };

    beforeAll(() => {
      globalThis.fetch = async (input, init) => {
        const url = String(input?.url ?? input);
        if (!/ipqualityscore|abuseipdb|stytch/.test(url))
          return realFetch(input, init);
        calls.push(init?.body ? `${url} ${init.body}` : url);
        const body = reply(url);
        return new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      };
    });

    afterAll(async () => {
      globalThis.fetch = realFetch;
      await saveConnector(SK, "ipqs", null);
      await saveConnector(SK, "abuseipdb", null);
      await saveConnector(SK, "stytch", null);
    });

    test("an IP connector adds its signals, values and scores and fails open", async () => {
      for (const id of ["ipqs", "abuseipdb"]) {
        const { connector, error } = validateConnector(SK, id, {
          enabled: true,
          secret: "k3y-for-tests",
          options: { threshold: 90 },
        });
        expect(error).toBeUndefined();
        expect(connector.secret).not.toContain("k3y");
        await saveConnector(SK, id, connector);
      }
      const { rules, error: ruleError } = validateRules([
        {
          name: "High fraud score",
          action: "challenge",
          conditions: [
            {
              field: "connector_value",
              header: "ipqs.fraud_score",
              op: "gte",
              value: 90,
            },
          ],
        },
      ]);
      expect(ruleError).toBeUndefined();
      await saveRules(SK, rules);
      const t = await token(visitor("198.51.100.90"), "conn@example.com");
      const v = await verify(t.token, {
        event: "signup",
        identifier: "conn@example.com",
      });
      expect(v.success).toBe(true);
      expect(v.account.signals.ip_high_fraud_score).toBeDefined();
      expect(v.account.signals.proxy_ip).toBeDefined();
      expect(v.account.connectors.ran).toEqual(["ipqs"]);
      expect(v.account.connectors.values["ipqs.fraud_score"]).toBe(91);
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.scores.account_abuse).toBeGreaterThan(0.3);
      const cached = calls.length;
      const t2 = await token(visitor("198.51.100.90"), "conn2@example.com");
      await verify(t2.token, {
        event: "signup",
        identifier: "conn2@example.com",
      });
      expect(calls.filter((u) => u.includes("ipqualityscore")).length).toBe(1);
      expect(calls.length).toBe(cached + 1);
      await saveRules(SK, []);
    });

    test("device tokens on siteverify reach the device connector", async () => {
      await saveConnector(SK, "ipqs", null);
      await saveConnector(SK, "abuseipdb", null);
      const { connector, error } = validateConnector(SK, "stytch", {
        enabled: true,
        secret: "st-secret",
        options: { account: "project-test-1" },
      });
      expect(error).toBeUndefined();
      await saveConnector(SK, "stytch", connector);
      const t = await token(visitor("198.51.100.91"), "dev@example.com");
      const v = await verify(t.token, {
        event: "login",
        identifier: "dev@example.com",
        device_tokens: { stytch: "tel-e2e", unknown: "ignored" },
      });
      expect(v.account.connectors.ran).toEqual(["stytch"]);
      expect(v.account.connectors.values["stytch.verdict"]).toBe("block");
      expect(v.account.signals.device_flagged).toBeDefined();
      expect(v.account.signals.headless_browser).toBeDefined();
      expect(calls.at(-1)).toContain('"telemetry_id":"tel-e2e"');
      const again = await token(visitor("198.51.100.91"), "dev@example.com");
      const replay = await verify(again.token, {
        event: "login",
        identifier: "dev@example.com",
        device_tokens: { stytch: "tel-e2e" },
      });
      expect(replay.account.signals.replayed_device_data).toBeDefined();
    });

    test("a connector that hangs is dropped before siteverify runs out of time", async () => {
      await saveConnector(SK, "stytch", null);
      const { connector } = validateConnector(SK, "spur", {
        enabled: true,
        secret: "slow-token",
        options: { timeout: 5_000 },
      });
      await saveConnector(SK, "spur", connector);
      const before = globalThis.fetch;
      globalThis.fetch = (input, init) =>
        String(input?.url ?? input).includes("api.spur.us")
          ? new Promise((_, reject) =>
              init.signal.addEventListener("abort", () =>
                reject(init.signal.reason),
              ),
            )
          : before(input, init);
      try {
        const t = await token(visitor("198.51.100.92"), "slow@example.com");
        const v = await verify(t.token, {
          event: "login",
          identifier: "slow@example.com",
        });
        expect(v.account.error).toBeUndefined();
        expect(v.account.scores).toBeDefined();
        expect(v.account.connectors).toBeUndefined();
      } finally {
        globalThis.fetch = before;
        await saveConnector(SK, "spur", null);
      }
    });
  });

  describe("login methods, factors and sends", () => {
    beforeEach(calmSite);

    const report = async (body) =>
      (await post(`${SK}/report`, { secret: SECRET, ...body })).json();
    const stepup = (body) => post(`${SK}/stepup`, { secret: SECRET, ...body });
    const device = (c) => c.repeat(32);

    test("a passkey success proves the owner, so a password change from that browser is allowed", async () => {
      const email = "passkey@example.com";
      const headers = visitor("100.64.0.1", "PT", 3243);
      const t = await token(headers, email, device("c"));
      await verify(t.token, { identifier: email, method: "passkey" });
      const r = await report({ response: t.token, status: "succeeded" });
      expect(r.trusted).toBe(true);
      expect(r.account.verdict).toBe("allow");
      const change = await token(
        visitor("100.64.0.2", "PT", 3243),
        email,
        device("c"),
      );
      const v = await verify(change.token, {
        identifier: email,
        event: "password_change",
      });
      expect(v.account.metrics.account_proven).toBe(true);
      expect(v.account.verdict).toBe("allow");
    });

    test("a trusted browser ID copied into another browser isn't trusted", async () => {
      const email = "copied.device@example.com";
      const mac = {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      };
      const win = {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
      };
      const t = await token(
        { ...visitor("81.2.69.20", "GB", 3352), ...mac },
        email,
        device("e"),
      );
      await verify(t.token, { identifier: email, method: "passkey" });
      await report({ response: t.token, status: "succeeded" });
      const same = await token(
        { ...visitor("81.2.69.21", "GB", 3352), ...mac },
        email,
        device("e"),
      );
      const v1 = await verify(same.token, { identifier: email });
      expect(v1.account.metrics.account_known_device).toBe(true);
      const copied = await token(
        { ...visitor("81.2.69.22", "GB", 3352), ...win },
        email,
        device("e"),
      );
      const v2 = await verify(copied.token, { identifier: email });
      expect(v2.account.metrics.account_known_device).toBe(false);
      const bare = await token(
        { ...visitor("81.2.69.23", "GB", 3352), ...mac },
        email,
      );
      const v3 = await verify(bare.token, { identifier: email });
      expect(v3.account.metrics.account_new_device).toBe(true);
      expect(v3.account.reasons.map((r) => r.id)).toContain("new_device_login");
    });

    test("a browser that logged in before is seen, a new one on a password-only account asks for a code", async () => {
      const email = "password.only@example.com";
      const home = visitor("81.2.76.1", "PT", 64540);
      const first = await token(home, email, device("1"));
      await verify(first.token, { identifier: email });
      await report({ response: first.token, status: "succeeded" });
      const back = await token(home, email, device("1"));
      const v1 = await verify(back.token, { identifier: email });
      expect(v1.account.verdict).toBe("allow");
      const stranger = await token(
        visitor("81.2.77.1", "PT", 64540),
        email,
        device("2"),
      );
      const v2 = await verify(stranger.token, { identifier: email });
      expect(v2.account.reasons.map((r) => r.id)).toContain("new_device_login");
      await report({ response: stranger.token, status: "succeeded" });
      const again = await token(
        visitor("81.2.77.2", "PT", 64540),
        email,
        device("2"),
      );
      const v3 = await verify(again.token, { identifier: email });
      expect(v3.account.reasons.map((r) => r.id)).toContain("new_device_login");
    });

    test("failed logins from other browsers don't put a trusted browser on a code", async () => {
      const email = "trusted.failures@example.com";
      const home = visitor("81.2.80.1", "PT", 64541);
      const t = await token(home, email, device("a"));
      await verify(t.token, { identifier: email, method: "passkey" });
      await report({ response: t.token, status: "succeeded" });
      for (let i = 0; i < 12; i++) {
        const other = await token(
          visitor(`81.2.${81 + i}.1`, "PT", 64541),
          email,
          i % 2 ? device("b") : undefined,
        );
        await verify(other.token, { identifier: email });
        await report({ response: other.token, status: "failed" });
      }
      const owner = await token(home, email, device("a"));
      const v1 = await verify(owner.token, { identifier: email });
      expect(v1.account.metrics.account_known_device).toBe(true);
      expect(v1.account.metrics.account_device_failures).toBe(0);
      expect(v1.account.verdict).toBe("allow");
      for (let i = 0; i < 10; i++) {
        const stolen = await token(home, email, device("a"));
        await verify(stolen.token, { identifier: email });
        await report({ response: stolen.token, status: "failed" });
      }
      const after = await token(home, email, device("a"));
      const v2 = await verify(after.token, { identifier: email });
      expect(v2.account.reasons.map((r) => r.id)).toContain(
        "account_many_failures",
      );
    });

    test("an account that logged in before treats an unknown browser as new", async () => {
      const email = "no.device.history@example.com";
      const home = visitor("81.2.95.1", "PT", 64542);
      const first = await token(home, email);
      await verify(first.token, { identifier: email });
      await report({ response: first.token, status: "succeeded" });
      const later = await token(
        visitor("81.2.95.2", "PT", 64542),
        email,
        device("3"),
      );
      const v = await verify(later.token, { identifier: email });
      expect(v.account.metrics.account_new_device).toBe(true);
      expect(v.account.reasons.map((r) => r.id)).toContain("new_device_login");
    });

    test("a device id from the site outlives the widget's", async () => {
      const email = "site.device@example.com";
      const home = visitor("81.2.96.1", "PT", 64543);
      const cookie = "sess-device-4f1c2a9e";
      const first = await token(home, email, device("4"));
      await verify(first.token, { identifier: email, device: cookie });
      await report({ response: first.token, status: "succeeded" });
      const wiped = await token(home, email, device("5"));
      const v1 = await verify(wiped.token, {
        identifier: email,
        device: cookie,
      });
      expect(v1.account.metrics.account_new_device).toBe(false);
      expect(v1.account.verdict).toBe("allow");
      const other = await token(home, email, device("4"));
      const v2 = await verify(other.token, {
        identifier: email,
        device: "another-browser-01",
      });
      expect(v2.account.metrics.account_new_device).toBe(true);
      const bad = await verify((await token(home, email)).token, {
        identifier: email,
        device: "x",
      });
      expect(bad.account.error).toBeUndefined();
      expect(bad.account.metrics.account_new_device).toBe(true);
      const typo = await verify((await token(home, email)).token, {
        identifier: email,
        event: "change_password",
      });
      expect(typo.account.error).toContain("event must be one of");
      expect(typo.account.verdict).toBe("challenge");
    });

    test("a send request that succeeded doesn't make the browser seen", async () => {
      const email = "send.seen@example.com";
      const home = visitor("81.2.97.1", "PT", 64544);
      const t = await token(home, email, device("6"));
      await verify(t.token, { identifier: email, method: "passkey" });
      await report({ response: t.token, status: "succeeded" });
      const ask = await token(
        visitor("81.2.98.1", "PT", 64544),
        email,
        device("8"),
      );
      await verify(ask.token, {
        identifier: email,
        event: "magic_link_request",
        method: "magic_link",
      });
      await report({ response: ask.token, status: "succeeded" });
      const login = await token(
        visitor("81.2.98.2", "PT", 64544),
        email,
        device("8"),
      );
      const v = await verify(login.token, { identifier: email });
      expect(v.account.reasons.map((r) => r.id)).toContain("new_device_login");
      const ghost = await token(home, "ghost.reset@example.com", device("9"));
      await verify(ghost.token, {
        identifier: "ghost.reset@example.com",
        event: "password_reset_request",
        method: "email_otp",
      });
      await report({ response: ghost.token, status: "succeeded" });
      const later = await verify((await token(home)).token, {
        identifier: "ghost.reset@example.com",
      });
      expect(later.account.metrics.account_last_success_days).toBeNull();
    });

    test("a forgot-password request or a repeat signup doesn't make the browser seen", async () => {
      const email = "reset.seen@example.com";
      const home = visitor("81.2.101.1", "PT", 64546);
      const t = await token(home, email, device("a"));
      await verify(t.token, { identifier: email, method: "passkey" });
      await report({ response: t.token, status: "succeeded" });
      for (const event of ["password_reset", "signup"]) {
        const ask = await token(home, email, device("c"));
        await verify(ask.token, { identifier: email, event });
        await report({ response: ask.token, status: "succeeded" });
      }
      const login = await token(home, email, device("c"));
      const v = await verify(login.token, { identifier: email });
      expect(v.account.reasons.map((r) => r.id)).toContain("new_device_login");
    });

    test("a fingerprint counts as seen but never proves a sensitive change", async () => {
      const email = "fingerprint.only@example.com";
      const fingerprinted = async (ip) => {
        const t = await token(visitor(ip, "US", 21928), email);
        const key = `token:${t.token}`;
        const record = JSON.parse(await db.get(key));
        await db.send("SET", [
          key,
          JSON.stringify({ ...record, fr: "f00dfacecafebeef" }),
          "EX",
          "300",
        ]);
        return t;
      };
      const owner = await fingerprinted("172.58.1.1");
      await verify(owner.token, { identifier: email, method: "passkey" });
      await report({ response: owner.token, status: "succeeded" });
      const twin = await fingerprinted("172.58.200.9");
      const login = await verify(twin.token, { identifier: email });
      expect(login.account.metrics.account_new_device).toBe(false);
      expect(login.account.metrics.account_known_device).toBe(false);
      const twin2 = await fingerprinted("172.58.200.10");
      const recovery = await verify(twin2.token, {
        identifier: email,
        event: "recovery",
      });
      expect(recovery.account.verdict).toBe("challenge");
      const moved = await fingerprinted("172.58.200.11");
      const split = await (
        await post("siteverify", {
          secret: SECRET,
          response: moved.token,
          remoteip: "203.0.113.77",
          account: { identifier: email },
        })
      ).json();
      expect(split.account.metrics.login_ip_mismatch).toBe(true);
      expect(split.account.metrics.account_new_device).toBe(true);
    });

    test("a visit where the pawprint drops out isn't a new browser", async () => {
      const email = "probe.gap@example.com";
      const owner = await token(visitor("172.59.1.1", "US", 21928), email);
      const key = `token:${owner.token}`;
      const record = JSON.parse(await db.get(key));
      await db.send("SET", [
        key,
        JSON.stringify({ ...record, fr: "0123456789abcdef" }),
        "EX",
        "300",
      ]);
      await verify(owner.token, { identifier: email });
      await report({ response: owner.token, status: "succeeded" });
      const gap = await token(visitor("172.59.1.2", "US", 21928), email);
      const v = await verify(gap.token, { identifier: email });
      expect(v.account.metrics.account_new_device).toBe(false);
    });

    test("proven only comes from a trusted browser, and a code only verifies for its own account", async () => {
      const email = "proven.flag@example.com";
      const home = visitor("81.2.102.1", "PT", 64547);
      const first = await token(home, email, device("d"));
      const v1 = await verify(first.token, {
        identifier: email,
        event: "recovery",
      });
      expect(v1.account.proven).toBeUndefined();
      expect(v1.account.verdict).toBe("challenge");
      const ok = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: v1.account.stepup.id,
          code: v1.account.stepup.code,
          account: { identifier: email },
        })
      ).json();
      expect(ok.success).toBe(true);
      expect(ok.account).toMatch(/^[0-9a-f]{16}$/);
      const back = await token(home, email, device("d"));
      const v2 = await verify(back.token, {
        identifier: email,
        event: "recovery",
      });
      expect(v2.account.proven).toBe(true);
      const other = await token(
        visitor("81.2.103.1", "PT", 64547),
        "someone.else@example.com",
      );
      const v3 = await verify(other.token, {
        identifier: "someone.else@example.com",
        event: "recovery",
      });
      const wrong = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: v3.account.stepup.id,
          code: v3.account.stepup.code,
          account: { identifier: email },
        })
      ).json();
      expect(wrong).toMatchObject({ success: false, error: "wrong_account" });
      const right = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: v3.account.stepup.id,
          code: v3.account.stepup.code,
          account: { identifier: "someone.else@example.com" },
        })
      ).json();
      expect(right.success).toBe(true);
      const bad = await post(`${SK}/stepup/verify`, {
        secret: SECRET,
        id: v3.account.stepup.id,
        code: "000000",
        account: { identifier: email, event: "nope" },
      });
      expect(bad.status).toBe(400);
      expect((await bad.json()).error).toContain("event must be one of");
    });

    test("a fingerprint from the site counts as seen and never as trusted", async () => {
      const email = "site.fingerprint@example.com";
      const fingerprint = "fpjs-visitor-8c1f";
      const owner = await token(visitor("81.2.104.1", "PT", 64548), email);
      await verify(owner.token, {
        identifier: email,
        method: "passkey",
        fingerprint,
      });
      await report({ response: owner.token, status: "succeeded" });
      const again = await token(visitor("81.2.105.1", "PT", 64549), email);
      const v1 = await verify(again.token, { identifier: email, fingerprint });
      expect(v1.account.metrics.account_new_device).toBe(false);
      expect(v1.account.metrics.account_known_device).toBe(false);
      const recover = await token(visitor("81.2.105.2", "PT", 64549), email);
      const v2 = await verify(recover.token, {
        identifier: email,
        event: "recovery",
        fingerprint,
      });
      expect(v2.account.proven).toBeUndefined();
      expect(v2.account.verdict).toBe("challenge");
      const abroad = await token(visitor("81.2.106.1", "ES", 64549), email);
      const v3 = await verify(abroad.token, { identifier: email, fingerprint });
      expect(v3.account.metrics.account_new_device).toBe(true);
    });

    test("a browser without an ID is seen on its network range and browser", async () => {
      const email = "no.id@example.com";
      const first = await token(visitor("81.2.99.1", "PT", 64545), email);
      await verify(first.token, { identifier: email });
      await report({ response: first.token, status: "succeeded" });
      for (let i = 2; i < 5; i++) {
        const again = await token(visitor(`81.2.99.${i}`, "PT", 64545), email);
        const v = await verify(again.token, { identifier: email });
        expect(v.account.metrics.account_new_device).toBe(false);
        expect(v.account.verdict).toBe("allow");
      }
      const elsewhere = await token(visitor("81.2.100.1", "PT", 64545), email);
      const v2 = await verify(elsewhere.token, { identifier: email });
      expect(v2.account.metrics.account_new_device).toBe(true);
    });

    test("an identifier that's only spaces gets a 400, not a crash", async () => {
      const r1 = await post(`${SK}/report`, {
        secret: SECRET,
        status: "failed",
        account: { identifier: "   " },
      });
      expect(r1.status).toBe(400);
      const r2 = await stepup({ account: { identifier: "   " } });
      expect(r2.status).toBe(400);
    });

    test("a login IP keeps its network number, and the same network isn't a mismatch", async () => {
      const { loadIPDB } = await import("../src/ipdb.js");
      const realFetch = globalThis.fetch;
      globalThis.fetch = async (input, init) =>
        String(input?.url ?? input).startsWith("https://ipinfo.io/")
          ? Response.json({ country: "GB", org: "AS3352 Example Networks" })
          : realFetch(input, init);
      await db.set(
        "settings:ipdb",
        JSON.stringify({ mode: "ipinfo", ipinfoToken: "test" }),
      );
      try {
        await loadIPDB();
        const login = async (asn) => {
          const t = await token(visitor("81.2.69.42", "GB", asn));
          const v = await (
            await post("siteverify", {
              secret: SECRET,
              response: t.token,
              remoteip: "203.0.113.90",
              account: { identifier: "network.number@example.com" },
            })
          ).json();
          const saved = JSON.parse(
            await db.get(`acctx:${SK}:${t.token.split(":")[1]}`),
          );
          return [v.account.metrics.login_ip_mismatch, saved.c.asn];
        };
        expect(await login(3352)).toEqual([false, 3352]);
        expect(await login(64999)).toEqual([true, 3352]);
      } finally {
        globalThis.fetch = realFetch;
        await db.del("settings:ipdb");
        await loadIPDB();
      }
    });

    test("a login sent from another network than the solve scores the login IP", async () => {
      const email = "split.login@example.com";
      const t = await token(visitor("81.2.69.40", "GB", 3352), email);
      const v = await (
        await post("siteverify", {
          secret: SECRET,
          response: t.token,
          remoteip: "203.0.113.50",
          account: { identifier: email },
        })
      ).json();
      expect(v.account.metrics.login_ip_mismatch).toBe(true);
      const near = await token(visitor("81.2.69.41", "GB", 3352), email);
      const same = await (
        await post("siteverify", {
          secret: SECRET,
          response: near.token,
          remoteip: "81.2.69.99",
          account: { identifier: email },
        })
      ).json();
      expect(same.account.metrics.login_ip_mismatch).toBe(false);
      await report({ response: t.token, status: "failed" });
      const hour = Math.floor(Date.now() / 3_600_000);
      expect(
        Number(await db.hget(`rep:${SK}:ip:203.0.113.50:${hour}`, "f")),
      ).toBe(1);
    });

    test("an identifier that never logged in gets no account record", async () => {
      const email = "never.existed@example.com";
      const { account } = await resolveIdentity(SK, { identifier: email });
      const key = `acct:${SK}:${account}`;
      const t = await token(visitor("81.2.69.70", "GB", 3352), email);
      await verify(t.token, { identifier: email });
      await report({
        response: t.token,
        status: "failed",
        reason: "unknown_account",
      });
      expect(Number(await db.send("EXISTS", [key]))).toBe(0);
      const ok = await token(visitor("81.2.69.71", "GB", 3352), email);
      await verify(ok.token, { identifier: email });
      await report({ response: ok.token, status: "succeeded" });
      expect(Number(await db.send("TTL", [key]))).toBeGreaterThan(100 * 86_400);
    });

    test("reporting the same token twice counts once toward the network", async () => {
      const email = "retry.report@example.com";
      const t = await token(visitor("81.2.69.30", "GB", 3352), email);
      await verify(t.token, { identifier: email });
      for (let i = 0; i < 4; i++)
        await report({
          response: t.token,
          status: "failed",
          reason: "wrong_password",
        });
      const hour = Math.floor(Date.now() / 3_600_000);
      const counts = await db.send("HMGET", [
        `rep:${SK}:ip:81.2.69.30:${hour}`,
        "a",
        "f",
      ]);
      expect(counts.map(Number)).toEqual([1, 1]);
    });

    test("oauth without amr isn't proof, amr with mfa is", async () => {
      const email = "oauth@example.com";
      const browser = device("d");
      const t = await token(visitor("100.64.1.1", "PT", 3243), email, browser);
      await verify(t.token, {
        identifier: email,
        method: "oauth",
        provider: "google",
      });
      const plain = await report({ response: t.token, status: "succeeded" });
      expect(plain.trusted).toBeUndefined();
      const t2 = await token(visitor("100.64.1.2", "PT", 3243), email, browser);
      const v2 = await verify(t2.token, {
        identifier: email,
        method: "oauth",
        provider: "google",
      });
      expect(v2.account.metrics.account_known_device).toBe(false);
      const strong = await report({
        response: t2.token,
        status: "succeeded",
        amr: ["pwd", "mfa"],
      });
      expect(strong.trusted).toBe(true);
      const t3 = await token(visitor("100.64.1.3", "PT", 3243), email, browser);
      const v3 = await verify(t3.token, { identifier: email, method: "oauth" });
      expect(v3.account.metrics.account_known_device).toBe(true);
    });

    test("/trust refuses an amr without a second factor and takes a factor", async () => {
      const email = "trust-factor@example.com";
      const t = await token(visitor("100.64.2.1"), email, device("e"));
      await verify(t.token, { identifier: email });
      const weak = await post(`${SK}/trust`, {
        secret: SECRET,
        response: t.token,
        amr: ["pwd"],
      });
      expect(weak.status).toBe(400);
      expect((await weak.json()).error).toBe("amr_not_proof");
      const bare = await post(`${SK}/trust`, {
        secret: SECRET,
        response: t.token,
      });
      expect(bare.status).toBe(400);
      expect((await bare.json()).error).toBe("factor_required");
      const bad = await post(`${SK}/trust`, {
        secret: SECRET,
        response: t.token,
        factor: "fax",
      });
      expect(bad.status).toBe(400);
      const ok = await (
        await post(`${SK}/trust`, {
          secret: SECRET,
          response: t.token,
          factor: "totp",
        })
      ).json();
      expect(ok.success).toBe(true);
      const { account } = await resolveIdentity(SK, { identifier: email });
      const key = `acct:${SK}:${account}`;
      const first = await db.send("HGETALL", [key]);
      const firstField = Object.keys(first).find((f) => f.startsWith("nf:"));
      expect(firstField).toBeDefined();
      await new Promise((r) => setTimeout(r, 5));
      await post(`${SK}/trust`, {
        secret: SECRET,
        response: t.token,
        factor: "totp",
      });
      const after = await db.send("HGETALL", [key]);
      expect(after[firstField]).toBe(first[firstField]);
      expect(after[`n:${firstField.slice(3)}`]).not.toBe(first[firstField]);
    });

    test("synced factors order the methods and an sms-only account gets an sms code", async () => {
      const email = "phone-only@example.com";
      await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_sms", emails: [email], factors: ["sms"] }],
      });
      const t = await token(visitor("100.64.3.1", "PT", 3243), email);
      const v = await verify(t.token, {
        identifier: email,
        event: "email_change",
      });
      expect(v.account.metrics.account_mfa).toBe(true);
      expect(v.account.metrics.account_factors).toEqual(["sms"]);
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.reasons.map((r) => r.id)).toEqual([
        "sensitive_unproven",
      ]);
      expect(v.account.methods).toEqual(["sms_code"]);
      expect(v.account.stepup.method).toBe("sms_code");
      expect(v.account.stepup.link).toBeUndefined();
      const ok = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          id: v.account.stepup.id,
          code: v.account.stepup.code,
        })
      ).json();
      expect(ok.success).toBe(true);
      const bad = await post(`${SK}/accounts/sync`, {
        secret: SECRET,
        accounts: [{ id: "u_sms", factors: ["fax"] }],
      });
      expect((await bad.json()).failed[0].error).toBe("unknown_factor");
    });

    test("a sensitive change from a new browser gets an email code that proves it", async () => {
      const email = "settings@example.com";
      const browser = device("f");
      const headers = visitor("100.64.4.1", "PT", 3243);
      const t = await token(headers, email, browser);
      const v = await verify(t.token, {
        identifier: email,
        event: "password_change",
      });
      expect(v.account.verdict).toBe("challenge");
      expect(v.account.suggest).toBe("email_code");
      expect(await db.hget(`acst:${SK}:${v.account.stepup.id}`, "k")).toBe(
        t.token.split(":")[1],
      );
      const ok = await (
        await post(`${SK}/stepup/verify`, {
          secret: SECRET,
          link: v.account.stepup.link,
          id: v.account.stepup.id,
        })
      ).json();
      expect(ok.success).toBe(true);
      const again = await verify((await token(headers, email, browser)).token, {
        identifier: email,
        event: "password_change",
      });
      expect(again.account.verdict).toBe("allow");
      const unbound = await verify((await token(headers)).token, {
        identifier: email,
        event: "password_change",
      });
      expect(unbound.account.reasons.map((r) => r.id)).toContain(
        "sensitive_unproven",
      );
    });

    test("sms codes need a visitor, and strangers and known networks each stop at 5 per account per hour", async () => {
      const account = { identifier: "texted@example.com" };
      const blind = await stepup({ account, channel: "sms" });
      expect(blind.status).toBe(400);
      expect((await blind.json()).error).toBe("sms_needs_visitor");
      expect((await stepup({ account, channel: "fax" })).status).toBe(400);
      const results = [];
      for (let i = 0; i < 7; i++) {
        const t = await token(visitor(`100.64.5.${i + 1}`), account.identifier);
        await verify(t.token, account);
        const r = await (
          await stepup({
            response: t.token,
            channel: "sms",
            phone: "+351 912 000 111",
          })
        ).json();
        results.push(r);
        if (r.success)
          await post(`${SK}/stepup/verify`, {
            secret: SECRET,
            id: r.stepup.id,
            code: r.stepup.code,
          });
      }
      expect(results.slice(0, 6).every((r) => r.success)).toBe(true);
      expect(results[0].stepup).toMatchObject({
        method: "sms_code",
        channel: "sms",
      });
      expect(results[6].error).toBe("too_many_codes");
      expect(results[6].retryAfter).toBeGreaterThan(0);
      expect(results[6].retryAfter).toBeLessThanOrEqual(3600);
    });

    test("a code asked for without a visitor never spends the owner's budget", async () => {
      const email = "direct.code@example.com";
      const { account } = await resolveIdentity(SK, { identifier: email });
      const r = await (await stepup({ account: { identifier: email } })).json();
      expect(r.success).toBe(true);
      const hour = Math.floor(Date.now() / 3_600_000);
      expect(await db.get(`acq:${SK}:${account}:${hour}`)).toBeNull();
      expect(await db.get(`acq:${SK}:${account}:direct:${hour}`)).toBe("1");
    });

    test("past 10 stranger codes a day, strangers get one code an hour, and a familiar ISP still gets codes", async () => {
      const email = "code.cap@example.com";
      const { account } = await resolveIdentity(SK, { identifier: email });
      const day = Math.floor(Date.now() / 86_400_000);
      await db.send("SET", [`acqx:${SK}:${account}:${day}`, "10"]);
      const first = await token(visitor("81.2.72.1", "PT", 64530), email);
      await verify(first.token, { identifier: email });
      const one = await (await stepup({ response: first.token })).json();
      expect(one.success).toBe(true);
      expect(one.stepup.from).toMatchObject({ country: "PT" });
      const elsewhere = await token(visitor("81.2.73.1", "PT", 64531), email);
      await verify(elsewhere.token, { identifier: email });
      const two = await (await stepup({ response: elsewhere.token })).json();
      expect(two.error).toBe("too_many_codes");
      expect(two.retryAfter).toBeGreaterThan(3000);
      await db.send("HSET", [`acct:${SK}:${account}`, "ha:64532", "1"]);
      const home = await token(visitor("81.2.74.1", "PT", 64532), email);
      await verify(home.token, { identifier: email });
      expect(
        (await (await stepup({ response: home.token })).json()).success,
      ).toBe(true);
    });

    test("a password tag that fails on many accounts flags the next login with it", async () => {
      const tag = "9f3a";
      for (let i = 0; i < 34; i++)
        await report({
          status: "failed",
          reason: "bad_password",
          account: { identifier: `spray${i}@example.com`, password_tag: tag },
        });
      for (let i = 34; i < 36; i++) {
        const t = await token(visitor(`81.2.80.${i}`, "PT", 64540));
        await verify(t.token, {
          identifier: `spray${i}@example.com`,
          password_tag: tag,
        });
        await report({
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
      }
      const next = await token(visitor("81.2.81.1", "PT", 64541));
      const sprayed = await verify(next.token, {
        identifier: "spray-target@example.com",
        password_tag: tag,
      });
      expect(sprayed.account.reasons.map((r) => r.id)).toContain(
        "password_spray",
      );
      const other = await token(visitor("81.2.82.1", "PT", 64542));
      const clean = await verify(other.token, {
        identifier: "spray-other@example.com",
        password_tag: "0b1c",
      });
      expect(clean.account.reasons.map((r) => r.id)).not.toContain(
        "password_spray",
      );
    });

    test("a typed identifier can't name another user's id", async () => {
      const byId = await resolveIdentity(SK, { id: "42" });
      const typed = await resolveIdentity(SK, { identifier: "id:42" });
      expect(typed.account).not.toBe(byId.account);
      expect(typed.ident).not.toBe(byId.account);
    });

    test("one IP texting many phone countries is refused as toll fraud", async () => {
      const headers = visitor("81.2.69.60", "US", 64512);
      const phones = [
        "+351 912 000 001",
        "+44 7700 900001",
        "+1 415 555 0101",
        "+49 1512 0000001",
      ];
      const results = [];
      for (const [i, phone] of phones.entries()) {
        const email = `pump${i}@example.com`;
        const t = await token(headers, email);
        await verify(t.token, { identifier: email });
        results.push(
          await (
            await stepup({ response: t.token, channel: "sms", phone })
          ).json(),
        );
      }
      expect(results.slice(0, 3).every((r) => r.success)).toBe(true);
      expect(results[3].error).toBe("sms_toll_fraud");
      const t = await token(headers, "pump9@example.com");
      const v = await verify(t.token, {
        identifier: "pump9@example.com",
        event: "otp_request",
        method: "sms_otp",
        phone: "+33 6 12 34 56 78",
      });
      expect(v.account.metrics.ip_sms_countries_1h).toBe(3);
      expect(v.account.metrics.phone_calling_code).toBe("33");
      expect(v.account.reasons.map((r) => r.id)).toContain("sms_toll_fraud");
    });

    test("repeated magic link requests from one network are held, the owner elsewhere still gets one", async () => {
      const email = "bombed@example.com";
      const verdicts = [];
      for (let i = 0; i < 7; i++) {
        const t = await token(visitor(`81.2.70.${i + 1}`, "PT", 64520), email);
        const v = await verify(t.token, {
          identifier: email,
          event: "magic_link_request",
        });
        verdicts.push(v.account);
      }
      expect(verdicts[4].verdict).toBe("allow");
      expect(verdicts[5].verdict).toBe("challenge");
      expect(verdicts[5].reasons.map((r) => r.id)).toEqual([
        "account_many_sends",
      ]);
      expect(verdicts[5].suggest).toBe("wait");
      expect(verdicts[5].methods).toEqual([]);
      expect(verdicts[6].metrics.account_sends_1h).toBe(5);
      const owner = await token(visitor("81.2.71.1", "PT", 64521), email);
      const own = await verify(owner.token, {
        identifier: email,
        event: "magic_link_request",
      });
      expect(own.account.verdict).toBe("allow");
      const wrong = await verify((await token(visitor("100.64.7.99"))).token, {
        identifier: email,
        event: "magic_link_request",
        method: "password",
      });
      expect(wrong.account.error).toContain("magic_link_request takes method");
    });

    test("key settings change proof, sensitive events and the SMS limit", async () => {
      const setAccount = async (account) => {
        await db.send("HSET", [
          `key:${SK}`,
          "config",
          JSON.stringify({
            challengeCount: 2,
            saltSize: 8,
            difficulty: 1,
            instrumentation: false,
            account: {
              enabled: true,
              maxFactor: 3,
              mode: "enforce",
              ...account,
            },
          }),
        ]);
        invalidateKeyCache(SK);
      };
      const email = "settings@example.com";
      const home = visitor("100.64.9.1", "PT", 64540);
      try {
        await setAccount({});
        const plain = await token(home, email, device("e"));
        await verify(plain.token, { identifier: email, method: "magic_link" });
        const before = await report({
          response: plain.token,
          status: "succeeded",
        });
        expect(before.trusted).toBeUndefined();

        await setAccount({
          mailProof: true,
          networkProof: true,
          sensitiveEvents: ["email_change"],
          smsPerHour: 1,
        });
        const mailed = await token(home, email, device("f"));
        await verify(mailed.token, { identifier: email, method: "email_otp" });
        const proven = await report({
          response: mailed.token,
          status: "succeeded",
        });
        expect(proven.trusted).toBe(true);

        const sameNetwork = await token(
          visitor("100.64.9.2", "PT", 64540),
          email,
          device("g"),
        );
        const change = await verify(sameNetwork.token, {
          identifier: email,
          event: "email_change",
        });
        expect(change.account.verdict).toBe("allow");
        expect(change.account.metrics.account_proven).toBe(true);

        const away = (i) =>
          token(visitor(`100.64.10.${i}`, "DE", 64550), email, device("h"));
        const password = await verify((await away(1)).token, {
          identifier: email,
          event: "password_change",
        });
        expect(password.account.verdict).toBe("allow");
        const emailAway = await verify((await away(2)).token, {
          identifier: email,
          event: "email_change",
        });
        expect(emailAway.account.reasons.map((r) => r.id)).toEqual([
          "sensitive_unproven",
        ]);

        const texted = { identifier: "texted-once@example.com" };
        const codes = [];
        for (let i = 0; i < 2; i++) {
          const t = await token(
            visitor(`100.64.11.${i + 1}`),
            texted.identifier,
          );
          await verify(t.token, texted);
          codes.push(
            await (
              await stepup({
                response: t.token,
                channel: "sms",
                phone: "+351 912 000 222",
              })
            ).json(),
          );
        }
        expect(codes[0].success).toBe(true);
        expect(codes[1].error).toBe("too_many_codes");
      } finally {
        await setAccount({});
      }
    });

    test("a phone typed with spaces counts with the same phone typed plainly", async () => {
      const typed = "+351 913 222 333";
      const t = await token(
        visitor("100.64.8.1", "PT", 64530),
        "+351913222333",
      );
      const v = await verify(t.token, { identifier: typed, method: "sms_otp" });
      expect(v.account.metrics.phone_calling_code).toBe("351");
      await report({
        response: t.token,
        status: "failed",
        reason: "bad_password",
      });
      const plain = await token(
        visitor("100.64.8.2", "PT", 64531),
        "+351913222333",
      );
      const v2 = await verify(plain.token, { identifier: "+351913222333" });
      expect(v2.account.metrics.account_failures_24h).toBe(1);
      const keys = await db.send("KEYS", [`acct:${SK}:*`]);
      for (const k of keys) {
        const record = await db.send("HGETALL", [k]);
        expect(JSON.stringify(record)).not.toContain("913222333");
      }
    });
  });

  describe("account hardening", () => {
    beforeEach(calmSite);

    const report = async (body) =>
      (await post(`${SK}/report`, { secret: SECRET, ...body })).json();

    const withPawprint = async (headers, fr) => {
      const t = await token(headers);
      const key = `token:${t.token}`;
      await db.send("SET", [
        key,
        JSON.stringify({ ...JSON.parse(await db.get(key)), fr }),
        "EX",
        "300",
      ]);
      return t;
    };

    test("a dropped pawprint from another range is still a new browser", async () => {
      const email = "probe.thief@example.com";
      const owner = await withPawprint(
        visitor("172.61.1.1", "US", 21928),
        "0123456789abcdee",
      );
      await verify(owner.token, { identifier: email });
      await report({ response: owner.token, status: "succeeded" });
      const thief = await token(visitor("172.61.9.2", "US", 21928), email);
      const v = await verify(thief.token, { identifier: email });
      expect(v.account.metrics.account_known_network).toBe(false);
      expect(v.account.metrics.account_new_device).toBe(true);
    });

    test("failures follow the user id across spellings of the identifier", async () => {
      const id = "u-variants";
      const typed = [
        "variant@example.com",
        "vari­ant@example.com",
        "variant​@example.com",
      ];
      for (const [i, identifier] of typed.entries()) {
        const t = await token(visitor(`100.66.1.${i + 1}`, "PT", 64560));
        await verify(t.token, { id, identifier });
        await report({
          response: t.token,
          status: "failed",
          reason: "bad_password",
        });
      }
      const t = await token(visitor("100.66.1.9", "PT", 64560));
      const v = await verify(t.token, {
        id,
        identifier: "várïant@example.com",
      });
      expect(v.account.metrics.account_failures_24h).toBe(3);
      expect(v.account.metrics.account_attempts_1h).toBe(3);
    });

    test("a user id is hashed exactly", async () => {
      const upper = await resolveIdentity(SK, { id: "Bob" });
      const lower = await resolveIdentity(SK, { id: "bob" });
      expect(upper.account).not.toBe(lower.account);
      expect((await resolveIdentity(SK, { id: "Bob" })).account).toBe(
        upper.account,
      );
    });

    test("a national prefix after the calling code is the same phone", async () => {
      expect(phoneOf("+4407911123456").e164).toBe("+447911123456");
      const [padded, plain] = await Promise.all([
        resolveIdentity(SK, { identifier: "+4407911123456" }),
        resolveIdentity(SK, { identifier: "+447911123456" }),
      ]);
      expect(padded.ident).toBe(plain.ident);
      expect(padded.phone).toBe(plain.phone);
    });

    test("wrong guesses on an account shrink what a stranger's code allows, and the owner still gets in", async () => {
      const { issueStepup, verifyStepup } = await import(
        "../src/account/stepup.js"
      );
      const { trustNetwork, networkOf } = await import(
        "../src/account/store.js"
      );
      const sk = `${SK}guess`;
      const identity = await resolveIdentity(sk, {
        identifier: "guessed@example.com",
      });
      const from = (i) => ({ ip: `81.4.${i}.7`, asn: 64600, country: "PT" });
      const older = await issueStepup(sk, identity, { ctx: from(99) });
      expect(older.code).toMatch(/^\d{6}$/);
      for (let i = 0; i < 4; i++) {
        const issued = await issueStepup(sk, identity, { ctx: from(i) });
        expect(issued.code).toMatch(/^\d{6}$/);
        for (let g = 0; g < 5; g++) {
          const wrong = await verifyStepup(
            sk,
            issued.id,
            issued.code === "000000" ? "000001" : "000000",
          );
          expect(wrong).toMatchObject({
            reason: "wrong_code",
            attemptsLeft: 4 - g,
          });
        }
      }
      const pressed = await issueStepup(sk, identity, { ctx: from(50) });
      expect(pressed.code).toMatch(/^\d{8}$/);
      expect(await verifyStepup(sk, pressed.id, "00000000x")).toMatchObject({
        reason: "wrong_code",
        attemptsLeft: 0,
      });
      expect((await verifyStepup(sk, pressed.id, pressed.code)).reason).toBe(
        "too_many_attempts",
      );
      expect(await verifyStepup(sk, older.id, "abc")).toMatchObject({
        reason: "wrong_code",
        attemptsLeft: 0,
      });
      expect((await verifyStepup(sk, older.id, older.code)).reason).toBe(
        "too_many_attempts",
      );
      const home = { ...from(70), asn: 64699 };
      await trustNetwork(sk, identity.account, networkOf(home));
      const owner = await issueStepup(sk, identity, { ctx: home });
      expect(owner.code).toMatch(/^\d{6}$/);
      expect((await verifyStepup(sk, owner.id, "111")).attemptsLeft).toBe(4);
      expect((await verifyStepup(sk, owner.id, owner.code)).success).toBe(true);
      const stranger = await issueStepup(sk, identity, { ctx: from(51) });
      expect(stranger.code).toMatch(/^\d{8}$/);
      expect((await verifyStepup(sk, stranger.id, stranger.code)).success).toBe(
        true,
      );
    });

    test("a texted number counts toward its block even when it isn't the account's phone", async () => {
      const { issueStepup } = await import("../src/account/stepup.js");
      const sk = `${SK}blk`;
      const identity = await resolveIdentity(sk, {
        identifier: "block@example.com",
      });
      const config = accountConfig({ account: { phoneBlockNumbers: 3 } });
      const text = (i) =>
        issueStepup(sk, identity, {
          ctx: { ip: `81.3.${i}.7`, asn: 64700, country: "PT" },
          channel: "sms",
          number: phoneOf(`+35191200030${i}`),
          config,
        });
      for (let i = 1; i <= 3; i++)
        expect((await text(i)).error).toBeUndefined();
      expect((await text(4)).error).toBe("sms_toll_fraud");
    });

    test("siteverify keeps the phone block and type for a later text", async () => {
      const t = await token(visitor("100.66.2.1", "PT", 64561));
      await verify(t.token, {
        identifier: "kept.block@example.com",
        phone: "+351 912 000 399",
      });
      const saved = JSON.parse(
        await db.get(`acctx:${SK}:${t.token.split(":")[1]}`),
      );
      expect(saved.idn.phoneBlock).toMatch(/^[0-9a-f]{16}$/);
      expect(saved.idn.phoneType).toBe("MOBILE");
    });

    test("repeat successes by one account count once per network hour", async () => {
      const { networkStats } = await import("../src/account/reputation.js");
      const sk = `${SK}dilute`;
      const ctx = { ip: "203.0.113.50", asn: 64777 };
      for (let i = 0; i < 10; i++)
        await noteNetworkOutcome(sk, ctx, true, Date.now(), {
          account: `victim${i}`,
        });
      for (let i = 0; i < 40; i++)
        await noteNetworkOutcome(sk, ctx, false, Date.now(), {
          account: "attacker-own",
        });
      const hour = Math.floor(Date.now() / 3_600_000);
      for (const [kind, value] of [
        ["ip", "203.0.113.50"],
        ["range", "203.0.113"],
        ["asn", "64777"],
      ])
        expect(
          await db.send("HMGET", [
            `rep:${sk}:${kind}:${value}:${hour}`,
            "a",
            "f",
          ]),
        ).toEqual(["11", "10"]);
      const stats = await networkStats(sk, ctx);
      expect(stats.ip.failures / stats.ip.attempts).toBeGreaterThan(0.9);
    });

    test("a fresh site device id per attempt doesn't reset the pawprint's account count", async () => {
      const home = visitor("100.66.3.1", "PT", 64562);
      const seen = [];
      for (let i = 0; i < 3; i++) {
        const t = await withPawprint(home, "fedcba9876543210");
        const v = await verify(t.token, {
          identifier: `jar${i}@example.com`,
          device: `cookie-jar-${i}`.padEnd(32, "0"),
        });
        seen.push(v.account.metrics.device_accounts_24h);
      }
      expect(seen).toEqual([1, 2, 3]);
    });

    test("the calling-code baseline learns once per account and never from paid numbers", async () => {
      const { learnCallingCode } = await import("../src/account/store.js");
      const sk = `${SK}codes`;
      const day = Math.floor(Date.now() / 86_400_000);
      for (let i = 0; i < 12; i++)
        await learnCallingCode(sk, "882", { account: "one-account" });
      expect(await db.hget(`acsb:${sk}:${day}`, "882")).toBe("1");
      for (let i = 0; i < 12; i++)
        await learnCallingCode(sk, "979", {
          account: `paid${i}`,
          type: "PREMIUM_RATE",
        });
      expect(await db.hget(`acsb:${sk}:${day}`, "979")).toBeNull();
      await learnCallingCode(sk, "882", { account: "second-account" });
      expect(await db.hget(`acsb:${sk}:${day}`, "882")).toBe("2");
    });

    test("a full metric bucket evicts its lowest member for a new one", async () => {
      const { trackMetrics } = await import("../src/account/metrics.js");
      const sk = `${SK}cap`;
      const action = "password_reset_request:attempt";
      await trackMetrics(sk, action, { account: "seed" });
      const [top] = await db.send("KEYS", [
        `mt:${sk}:password_resets_per_user_1h:*`,
      ]);
      await db.send("ZADD", [
        top,
        ...Array.from({ length: 5000 }, (_, i) => ["5", `filler${i}`]).flat(),
      ]);
      await trackMetrics(sk, action, { account: "fresh" });
      expect(await db.send("ZSCORE", [top, "fresh"])).not.toBeNull();
      expect(await db.send("ZSCORE", [top, "seed"])).toBeNull();
      expect(Number(await db.send("ZCARD", [top]))).toBe(5000);
    });

    test("an identifier with no account keeps its label for 2 days", async () => {
      const email = "nobody.home@example.com";
      const t = await token(visitor("100.66.4.1", "PT", 64563));
      await verify(t.token, { identifier: email });
      const { account } = await resolveIdentity(SK, { identifier: email });
      const ttl = Number(
        await db.send("TTL", [`acl:${SK}:${account.slice(0, 16)}`]),
      );
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(2 * 86_400);
    });

    test("an unverified email can't take an alias another account holds", async () => {
      const { syncProfile } = await import("../src/account/profiles.js");
      const sk = `${SK}alias`;
      const email = "shared@example.com";
      await syncProfile(sk, { id: "victim", emails: [email] });
      const victim = (await resolveIdentity(sk, { id: "victim" })).account;
      expect(
        await syncProfile(sk, { id: "squatter", emails: [email] }),
      ).toEqual({ aliases: 0 });
      expect((await resolveIdentity(sk, { identifier: email })).account).toBe(
        victim,
      );
      await syncProfile(sk, {
        id: "squatter",
        emails: [email],
        emailVerified: true,
      });
      expect(
        (await resolveIdentity(sk, { identifier: email })).account,
      ).not.toBe(victim);
    });

    test("an old owner's sync or deletion leaves a taken over email alone", async () => {
      const { syncProfile } = await import("../src/account/profiles.js");
      const sk = `${SK}moved`;
      const emails = ["one@example.com", "two@example.com"];
      await syncProfile(sk, { id: "old", emails });
      await syncProfile(sk, { id: "new", emails, emailVerified: true });
      const { account } = await resolveIdentity(sk, { id: "new" });
      const { bindingOf, accountHash } = await import(
        "../src/account/identity.js"
      );
      const held = await accountHash(sk, bindingOf(emails[1]));
      const failures = `acf:${sk}:${held}:${Math.floor(Date.now() / 3_600_000)}`;
      await db.send("SET", [failures, "3"]);
      await syncProfile(sk, { id: "old", emails: [emails[1]] });
      await syncProfile(sk, { id: "old", deleted: true });
      expect(await db.get(failures)).toBe("3");
      for (const identifier of emails)
        expect((await resolveIdentity(sk, { identifier })).account).toBe(
          account,
        );
    });

    test("an active account keeps its emails and label", async () => {
      const { syncProfile } = await import("../src/account/profiles.js");
      const { bindingOf, accountHash } = await import(
        "../src/account/identity.js"
      );
      const { trustNetwork } = await import("../src/account/store.js");
      const sk = `${SK}active`;
      const email = "active@example.com";
      await syncProfile(sk, { id: "active", emails: [email] });
      const { account } = await resolveIdentity(sk, { id: "active" });
      const keys = [
        `acl:${sk}:${account.slice(0, 16)}`,
        `acmap:${sk}:${await accountHash(sk, bindingOf(email))}`,
      ];
      for (const renew of [
        () => trustNetwork(sk, account, "1:PT"),
        () => syncProfile(sk, { id: "active", lastActive: Date.now() }),
      ]) {
        for (const key of keys) await db.send("EXPIRE", [key, "100"]);
        await renew();
        for (const key of keys)
          expect(Number(await db.send("TTL", [key]))).toBeGreaterThan(100);
      }
    });

    test("account.user names the account in a report and a step-up", async () => {
      const user = { id: "user-only", email: "user.only@example.com" };
      const direct = await post(`${SK}/report`, {
        secret: SECRET,
        status: "succeeded",
        account: { event: "login", user },
      });
      expect(direct.status).toBe(200);
      const code = await post(`${SK}/stepup`, {
        secret: SECRET,
        account: { user },
      });
      expect(code.status).toBe(200);
      const t = await token(visitor("100.66.9.1", "PT", 64570));
      await verify(t.token, { id: "someone-else" });
      const foreign = await (
        await post(`${SK}/report`, {
          secret: SECRET,
          response: t.token,
          status: "succeeded",
          factor: "totp",
          account: { user },
        })
      ).json();
      expect(foreign.trusted).toBe(false);
    });
  });
}
