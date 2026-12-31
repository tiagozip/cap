import { isIP } from "node:net";
import { Elysia, t } from "elysia";
import { db } from "#db";
import { runtime } from "#platform";
import { reportError } from "../error-reports.js";
import { ipContext, networkBrowser } from "../events/context.js";
import { recordEvent } from "../events/index.js";
import { OLD_SECRET_ERROR } from "../hash-migration.js";
import { isPrivateAddress, unmapIpv4 } from "../policy/address.js";
import { evaluateRules, getRules } from "../policy/rules.js";
import valkeyRateLimit from "../ratelimit.js";
import { isCurrentHash, verifySecret } from "../secret-hash.js";
import { deviceTokensOf, runConnectors } from "./connectors.js";
import { customSignalHits } from "./custom-signals.js";
import { noteDomainOutcome } from "./email.js";
import {
  identifierKey,
  normalizeIdentifier,
  phoneOf,
  resolveIdentity,
  siteDevice,
  siteFingerprint,
} from "./identity.js";
import { metricFields, metricFlags, trackMetrics } from "./metrics.js";
import { keepUserId } from "./panels.js";
import {
  ACCOUNT_EVENTS,
  ACCOUNTS_OFF,
  ACTION_STEPS,
  AMR_VALUES,
  AUTH_TYPES,
  accountConfig,
  amrFactor,
  amrProof,
  CHALLENGE_STATUSES,
  EVENT_ALIASES,
  emailChecks,
  evaluateAccount,
  FACTORS,
  METHODS,
  REASONS,
  SECOND_FACTORS,
  SENSITIVE_EVENTS,
  stepupMethods,
  suggestion,
} from "./policy.js";
import { eraseAccount, exportAccount } from "./privacy.js";
import {
  avatarOf,
  labelOf,
  saveFallbackLabel,
  saveLabel,
  syncProfile,
} from "./profiles.js";
import { networksOf, noteNetworkOutcome } from "./reputation.js";
import { botScore, castleSignals, riskScores } from "./risk.js";
import { projectConfig, scopeOf } from "./scope.js";
import { getSignalWeights, scoreTable } from "./signal-weights.js";
import {
  CHANNELS,
  issueStepup,
  verifyStepup,
  verifyStepupLink,
} from "./stepup.js";
import {
  accountSignals,
  browserPrint,
  deviceFamily,
  learnCallingCode,
  networkOf,
  noteIntegration,
  noteSpray,
  parseFactors,
  parseProfile,
  profileFields,
  REFUSED,
  recordAttempt,
  recordOutcome,
  recordProfile,
  seeBrowser,
  seenField,
  sprayCount,
  trustDevice,
  trustNetwork,
} from "./store.js";

const CTX_TTL = 900;
const REPORT_REASONS = [
  "bad_password",
  "unknown_account",
  "locked",
  "mfa_failed",
  "other",
];
const LEAKED = ["pair", "username", "password"];
const PHONE_ALIAS_TTL = 30 * 86_400;
const DEFAULT_METHODS = {
  login: "password",
  magic_link_request: "magic_link",
  otp_request: "email_otp",
};
const SEND_METHODS = {
  magic_link_request: ["magic_link"],
  otp_request: ["email_otp", "sms_otp"],
};
const PROVIDER_METHODS = ["oauth", "sso"];

export function parseAmr(raw) {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length > 16) return false;
  if (raw.some((v) => typeof v !== "string")) return false;
  return [...new Set(raw.map((v) => v.toLowerCase()))].filter((v) =>
    AMR_VALUES.includes(v),
  );
}

export const parseFactor = (raw) =>
  raw == null ? null : FACTORS.includes(raw) ? raw : false;

export const accountsSupported = runtime !== "cloudflare-workers";

export const visitorOf = (record) => {
  const c = record?.c;
  if (!c) return null;
  return {
    ip: c.ip ?? "",
    country: c.country ?? "",
    asn: Number(c.asn) || 0,
    asn_org: c.asn_org ?? "",
    city: c.city ?? "",
    lat: c.lat ?? null,
    lon: c.lon ?? null,
    ...(c.lm && { login_ip_mismatch: true }),
    fp: record?.fr ?? "",
    fpc: record?.fr ? (record.fc ?? "") : "",
    nb: networkBrowser(c.ip ?? "", c.ua ?? "", c.lang ?? ""),
    ua: c.ua ?? "",
    browser: c.browser ?? null,
    os: c.os ?? null,
    platform: c.platform ?? null,
    lang: c.lang ?? "",
    device: record?.dv ?? null,
    fpr: record?.fr ?? null,
    ip_kinds: Array.isArray(c.ik) ? c.ik : [],
  };
};

const bare = (v) =>
  typeof v === "string" ? v.trim().replace(/^\$/, "").toLowerCase() : null;

const NAME = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const TRIGGER_STATUSES = {
  attempted: "attempt",
  attempt: "attempt",
  succeeded: "succeeded",
  failed: "failed",
  requested: "requested",
};

function parseAuthMethod(raw) {
  if (raw == null) return null;
  const type = bare(raw?.type);
  const spec = AUTH_TYPES[type];
  if (!spec)
    return {
      error: `authentication_method.type must be one of ${Object.keys(
        AUTH_TYPES,
      )
        .map((t) => `$${t}`)
        .join(", ")}`,
    };
  const variant = bare(raw.variant);
  return {
    type,
    method:
      type === "email" && variant?.includes("link")
        ? "magic_link"
        : (spec.method ?? null),
    factor: spec.factor ?? null,
    provider: spec.provider ? variant : null,
  };
}

function parseTrigger(raw) {
  if (raw == null) return null;
  const type = bare(raw?.type);
  const event = EVENT_ALIASES[type] ?? type;
  const status = TRIGGER_STATUSES[bare(raw?.status)];
  if (!ACCOUNT_EVENTS.includes(event) || !status)
    return {
      error:
        "trigger_event needs a type such as $login and a status of $attempted, $succeeded or $failed",
    };
  return `${event}:${status}`;
}

export function parseProperties(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw)
    .filter(
      ([k, v]) =>
        /^[\w.-]{1,64}$/.test(k) &&
        ["string", "number", "boolean"].includes(typeof v),
    )
    .slice(0, 32)
    .map(([k, v]) => [k.toLowerCase(), String(v).slice(0, 200)]);
  return entries.length ? Object.fromEntries(entries) : null;
}

const text = (...values) => values.find((v) => typeof v === "string") ?? null;

export function parseAccountInput(input, known = false) {
  if (!input || typeof input !== "object") return null;
  const raw = bare(input.event ?? input.type) ?? "login";
  const event = EVENT_ALIASES[raw] ?? raw;
  if (!ACCOUNT_EVENTS.includes(event))
    return { error: `event must be one of ${ACCOUNT_EVENTS.join(", ")}` };
  const name = input.name == null ? null : bare(String(input.name));
  if (
    name != null &&
    (event !== "custom" || !NAME.test(name) || ACTION_STEPS.includes(name))
  )
    return {
      error:
        "name goes with event custom and is up to 40 letters, digits, dots, dashes or underscores",
    };
  const auth = parseAuthMethod(input.authentication_method);
  if (auth?.error) return { error: auth.error };
  const trigger = parseTrigger(
    input.trigger_event ?? input.challenge?.trigger_event,
  );
  if (trigger?.error) return { error: trigger.error };
  const user =
    input.user && typeof input.user === "object" && !Array.isArray(input.user)
      ? input.user
      : null;
  const method = input.method ?? auth?.method ?? DEFAULT_METHODS[event] ?? null;
  if (method != null && !METHODS.includes(method))
    return { error: `method must be one of ${METHODS.join(", ")}` };
  if (SEND_METHODS[event] && !SEND_METHODS[event].includes(method))
    return {
      error: `${event} takes method ${SEND_METHODS[event].join(" or ")}`,
    };
  const rawProvider = input.provider ?? auth?.provider;
  const provider =
    typeof rawProvider === "string" ? rawProvider.toLowerCase() : null;
  if (
    rawProvider != null &&
    (!/^[a-z0-9][a-z0-9_.-]{0,31}$/.test(provider ?? "") ||
      !PROVIDER_METHODS.includes(method))
  )
    return {
      error:
        "provider needs method oauth or sso and a short name such as google",
    };
  if (parseFactors(input.factors) === false)
    return { error: `factors must be a list of ${FACTORS.join(", ")}` };
  const rawPhone = input.phone ?? user?.phone;
  const phone = rawPhone == null ? null : phoneOf(String(rawPhone));
  if (rawPhone != null && !phone)
    return { error: "phone needs a + and the country calling code" };
  const rawAvatar = user?.avatar ?? input.avatar;
  const avatar = rawAvatar == null ? null : avatarOf(rawAvatar);
  if (rawAvatar != null && !avatar)
    return { error: "avatar must be an https URL of up to 512 characters" };
  if (
    user?.name != null &&
    (typeof user.name !== "string" || user.name.trim().length > 120)
  )
    return { error: "user.name must be a string of up to 120 characters" };
  const params =
    input.params && typeof input.params === "object" ? input.params : {};
  const identifier = text(
    input.identifier,
    input.email,
    params.email,
    params.username,
    params.phone,
    user?.email,
  );
  const rawId = input.id ?? user?.id;
  const id =
    typeof rawId === "string" || typeof rawId === "number"
      ? String(rawId)
      : null;
  if (!identifier && !id && !known) return null;
  const clean = (v) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, 512) : null;
  return {
    device: clean(input.device),
    fingerprint: clean(input.fingerprint),
    deviceTokens: deviceTokensOf(input.device_tokens),
    passwordTag:
      typeof input.password_tag === "string" &&
      /^[0-9a-f]{4}$/i.test(input.password_tag)
        ? input.password_tag.toLowerCase()
        : null,
    event,
    name,
    action: name ? `custom:${name}` : event,
    method,
    provider,
    factor: auth?.factor ?? null,
    auth: auth?.type ?? null,
    trigger,
    identifier,
    id,
    phone,
    label: labelOf(input.label) ?? labelOf(user?.email) ?? labelOf(user?.name),
    displayName: labelOf(user?.name),
    avatar,
    profile: parseProfile({
      ...input,
      createdAt: input.createdAt ?? input.created_at ?? user?.registered_at,
      traits: user?.traits ?? input.traits,
    }),
    properties: parseProperties(input.properties),
    user:
      user && id && (text(user.email) || phone)
        ? { email: text(user.email), phone }
        : null,
  };
}

async function syncUser(sk, input) {
  if (!input.user) return;
  await syncProfile(
    sk,
    {
      id: input.id,
      ...(input.user.email && { emails: [input.user.email] }),
      ...(input.user.phone && { phones: [input.user.phone.e164] }),
    },
    { merge: true },
  );
}

const MAIL_METHODS = ["magic_link", "email_otp"];

const eventFlags = (input, factor) => [
  ...(input.method ? [`method:${input.method}`] : []),
  ...(factor ? [`factor:${factor}`] : []),
  ...(input.auth ? [`auth:${input.auth}`] : []),
  ...(input.trigger ? [`trigger:${input.trigger}`] : []),
];

async function trustVisitor(sk, identity, ctx) {
  const net = networkOf(ctx);
  await Promise.all(
    [...new Set([identity.account, identity.ident].filter(Boolean))].flatMap(
      (owner) => [
        net && trustNetwork(sk, owner, net),
        ctx?.device
          ? trustDevice(sk, owner, ctx.device, deviceFamily(ctx))
          : ctx &&
            seeBrowser(
              sk,
              owner,
              seenField(ctx),
              deviceFamily(ctx),
              Date.now(),
              browserPrint(ctx),
            ),
      ],
    ),
  );
}

function accountEvent(sk, ctx, identity, fields) {
  recordEvent({
    site_key: sk,
    type: "account",
    ip: ctx?.ip,
    country: ctx?.country,
    asn: ctx?.asn,
    asn_org: ctx?.asn_org,
    city: ctx?.city,
    lat: ctx?.lat,
    lon: ctx?.lon,
    fp: ctx?.fp,
    ua: ctx?.ua,
    browser: ctx?.browser,
    os: ctx?.os,
    platform: ctx?.platform,
    lang: ctx?.lang,
    account: identity.account.slice(0, 16),
    ...fields,
  });
}

const outcomeOf = (verdict) =>
  verdict === "deny" ? "block" : verdict === "challenge" ? "challenge" : "pass";

async function measure(sk, action, identity, ctx) {
  try {
    const rules = await getRules(sk);
    return await trackMetrics(
      sk,
      action,
      metricFields(identity, ctx),
      rules.metricIds,
    );
  } catch (e) {
    console.error("[cap] account metrics failed:", e);
    reportError(e, "account metrics");
    return {};
  }
}

async function decide(sk, keyConfig, input, identity, ctx, extra) {
  const config = accountConfig(keyConfig);
  const tagged = input.event === "login" && input.passwordTag;
  const [raw, sprayed, tuned, metrics] = await Promise.all([
    extra.signals ??
      accountSignals(
        sk,
        identity,
        ctx,
        input.profile,
        undefined,
        config.email.aliasWindow,
      ),
    tagged && sprayCount(sk, input.passwordTag).catch(() => 0),
    getSignalWeights(sk).catch(() => ({})),
    extra.metrics,
  ]);
  const signals = {
    ...raw,
    account_proven: config.networkProof
      ? raw.account_proven || raw.account_known_network
      : SENSITIVE_EVENTS.includes(input.event)
        ? raw.account_known_device
        : raw.account_proven,
  };
  if (tagged) signals.password_tag_accounts_1h = sprayed;
  const builtin = evaluateAccount(input.event, signals, {
    ...extra,
    method: input.method,
    config,
  });
  const result = extra.result ?? {};
  const overrides = scoreTable(tuned);
  const mail = emailChecks(input.event, signals, config.email);
  signals.signup_surge =
    input.event === "signup" &&
    (signals.site_signups_5m ?? 0) >=
      Math.max(config.signupSurge, (signals.site_signups_5m_avg ?? 0) * 5);
  const named = [
    ...new Set([
      ...castleSignals(
        signals,
        builtin.reasons,
        {
          flags: Array.isArray(result.flags) ? result.flags : [],
          verdict: result.verdict,
          browser: ctx?.browser,
          ipKinds: ctx?.ip_kinds,
        },
        config,
      ).filter((n) => !mail.off.includes(n)),
      ...mail.signals,
    ]),
  ].filter((n) => !tuned[n]?.off);
  const linked = extra.connectors ?? null;
  for (const n of linked?.signals ?? [])
    if (!tuned[n]?.off && !named.includes(n)) named.push(n);
  const base = riskScores([...builtin.reasons, ...named], {
    proof: !!extra.proof,
    overrides,
    weights: linked?.weights,
  });
  const observe =
    config.mode !== "enforce" && !config.sensitiveEvents.includes(input.event);
  const flagsNow = () => [
    ...(Array.isArray(result.flags) ? result.flags : []),
    ...(extra.leaked ? [`leaked:${extra.leaked}`] : []),
    ...builtin.reasons.map((r) => `account:${r}`),
    ...(observe && builtin.verdict !== "allow"
      ? [`account_observe:${builtin.verdict}`]
      : []),
    ...eventFlags(input, extra.factor),
    ...(extra.proof ? ["account:proof"] : []),
    ...named.map((n) => `signal:${n}`),
    ...mail.hits.map((c) => `email:${c}`),
  ];
  const custom = await customSignalHits(sk, {
    ...ctx,
    ...result,
    ...signals,
    flags: flagsNow(),
    account: identity.account,
    account_event: input.event,
    account_method: input.method,
    account_provider: input.provider,
    account_sensitive: config.sensitiveEvents.includes(input.event),
    account_signal: named,
    account_properties: input.properties ?? {},
    connector_values: linked?.values ?? {},
    risk_ato: base.ato,
    risk_abuse: base.abuse,
  }).catch((e) => {
    console.error("[cap] custom signal evaluation failed:", e);
    reportError(e, "custom signals");
    return { names: [], weights: {} };
  });
  named.push(...custom.names);
  const scores = custom.names.length
    ? riskScores([...builtin.reasons, ...named], {
        proof: !!extra.proof,
        weights: { ...linked?.weights, ...custom.weights },
        overrides,
      })
    : base;
  if (
    builtin.verdict === "allow" &&
    input.event === "login" &&
    !signals.account_known_device &&
    scores.ato >= config.takeoverScore
  ) {
    builtin.verdict = "challenge";
    builtin.reasons.push("high_takeover_risk");
  }
  if (
    builtin.verdict === "allow" &&
    input.event === "signup" &&
    scores.abuse >= config.abuseScore
  ) {
    builtin.verdict = "challenge";
    builtin.reasons.push("high_abuse_risk");
  }
  let verdict = observe ? "allow" : builtin.verdict;
  const flags = [];
  let ruleIds = [];
  let policy = null;
  try {
    const rules = await getRules(sk);
    if (rules.hasAccountRules) {
      const decision = await evaluateRules(
        rules,
        {
          ...ctx,
          ...result,
          ...signals,
          flags: flagsNow(),
          account: identity.account,
          account_event: input.event,
          account_method: input.method,
          account_provider: input.provider,
          account_sensitive: config.sensitiveEvents.includes(input.event),
          account_signal: named,
          account_properties: input.properties ?? {},
          connector_values: linked?.values ?? {},
          risk_ato: scores.ato,
          risk_abuse: scores.abuse,
          ...Object.fromEntries(
            Object.entries(metrics).map(([id, v]) => [`metric:${id}`, v]),
          ),
        },
        "account",
      );
      flags.push(...decision.flags);
      ruleIds = decision.matched;
      if (decision.action === "block") verdict = "deny";
      else if (decision.action === "allow") verdict = "allow";
      else if (decision.challenge && verdict === "allow") verdict = "challenge";
      const matched = ruleIds
        .map((id) => rules.find((r) => r.id === id))
        .filter(Boolean);
      flags.push(
        ...metricFlags(
          metrics,
          matched
            .flatMap((r) => r.conditions)
            .filter((c) => c.field.startsWith("metric:"))
            .map((c) => c.field.slice(7)),
        ),
      );
      const rule =
        decision.rule ??
        matched.find((r) => r.action === "challenge") ??
        matched[0];
      if (rule)
        policy = {
          id: rule.id,
          name: rule.name,
          action: POLICY_ACTIONS[rule.action] ?? verdict,
          revision_id: rules.revision || null,
        };
    }
  } catch (e) {
    console.error("[cap] account rule evaluation failed:", e);
    reportError(e, "account rules");
  }
  return {
    config,
    signals,
    verdict,
    observed: observe && builtin.verdict !== "allow" ? builtin.verdict : null,
    email: mail.hits,
    reasons: builtin.reasons,
    flags,
    rules: ruleIds,
    policy,
    named,
    scores,
    connectors: linked,
    bot: botScore(named, {
      ...extra.bot,
      score: result.score,
      overrides: tuned,
      config,
    }),
    device: ctx?.fp || null,
  };
}

const POLICY_ACTIONS = {
  block: "deny",
  allow: "allow",
  challenge: "challenge",
};

const riskFields = (d) => ({
  risk_ato: d?.scores.ato ?? null,
  risk_abuse: d?.scores.abuse ?? null,
  score: d?.bot ?? null,
});

const savedRisk = (saved) =>
  saved?.ra == null
    ? null
    : {
        scores: { ato: saved.ra, abuse: saved.rb },
        bot: saved.bs ?? null,
        named: saved.sg ?? [],
      };

const signalFlags = (d) => (d?.named ?? []).map((n) => `signal:${n}`);

const present = (event, d, stepup) => ({
  verdict: d.verdict,
  ...(d.signals?.account_known_device && { proven: true }),
  ...(d.verdict === "challenge" && {
    suggest: suggestion(event, d.verdict, d.signals),
    methods: stepupMethods(event, d.verdict, d.signals),
  }),
  ...(d.observed && {
    mode: "observe",
    wouldBe: d.observed,
    wouldSuggest: suggestion(event, d.observed, d.signals),
  }),
  reasons: d.reasons.map((id) => ({ id, description: REASONS[id] })),
  ...(d.rules.length && { rules: d.rules }),
  ...(d.flags.length && { flags: d.flags }),
  ...(d.policy && { policy: d.policy }),
  scores: {
    account_takeover: d.scores.ato / 100,
    account_abuse: d.scores.abuse / 100,
    bot: d.bot,
  },
  signals: Object.fromEntries(d.named.map((n) => [n, {}])),
  ...(d.device && { device: { pawprint: d.device } }),
  ...(d.connectors?.ran?.length && {
    connectors: { ran: d.connectors.ran, values: d.connectors.values },
  }),
  metrics: d.signals,
  ...(stepup && { stepup }),
});

const CODE_CHANNELS = { email_code: "email", sms_code: "sms" };

async function codeFor(sk, input, identity, ctx, d, tokenId) {
  const channel = CODE_CHANNELS[suggestion(input.event, d.verdict, d.signals)];
  if (!channel) return null;
  const stepup = await issueStepup(sk, identity, {
    ctx,
    event: input.event,
    channel,
    tokenId,
    config: d.config,
  });
  if (!stepup.error)
    await noteIntegration(sk, ["stepup_issued", `stepup_${channel}`]);
  return stepup;
}

const withCode = (event, d, stepup) => ({
  ...present(event, d, stepup?.error ? null : stepup),
  ...(stepup?.error && {
    stepupError: stepup.error,
    ...(stepup.retryAfter && { retryAfter: stepup.retryAfter }),
  }),
});

const rangeOf = (c) => networksOf(c).find(([kind]) => kind === "range")?.[1];

async function loginVisitor(ctx, remoteip) {
  const ip = typeof remoteip === "string" ? unmapIpv4(remoteip.trim()) : "";
  if (!ctx || !isIP(ip) || isPrivateAddress(ip)) return ctx;
  if (rangeOf({ ip }) === rangeOf(ctx)) return ctx;
  const { country, asn, asn_org, nb } = await ipContext(
    ip,
    ctx.ua ?? "",
    ctx.lang ?? "",
  );
  if (asn > 0 && asn === ctx.asn) return ctx;
  return {
    ...ctx,
    ip,
    country,
    asn,
    asn_org,
    city: "",
    lat: null,
    lon: null,
    fp: "",
    fpc: "",
    fpr: null,
    nb,
    login_ip_mismatch: true,
  };
}

export async function assessSiteverify(
  siteKey,
  siteConfig,
  rawInput,
  record,
  tokenId,
  remoteip,
) {
  if (!accountsSupported) return { verdict: "allow", available: false };
  const sk = await scopeOf(siteKey);
  const keyConfig = await projectConfig(siteKey, siteConfig);
  const config = accountConfig(keyConfig);
  if (!config.enabled) return { verdict: "allow", disabled: true };
  const refuse = async (error) => {
    await noteIntegration(sk, ["sv_refused", `${REFUSED}${error}`]).catch(
      () => {},
    );
    return { error };
  };
  const input = parseAccountInput(rawInput);
  if (!input) return refuse("account needs an identifier or an id");
  if (input.error) return refuse(input.error);
  const identity = await resolveIdentity(sk, input);
  if (!identity) return refuse("account needs an identifier or an id");
  const visitor = await loginVisitor(visitorOf(record), remoteip);
  const ctx = visitor && {
    ...visitor,
    ...(input.device && { device: await siteDevice(sk, input.device) }),
  };
  if (ctx && input.fingerprint && !visitor.login_ip_mismatch) {
    ctx.fpr = await siteFingerprint(sk, input.fingerprint, visitor.country);
    ctx.fp = ctx.fpr;
    ctx.fpc = "";
  }
  const existing =
    input.id != null ||
    db
      .send("EXISTS", [`acct:${sk}:${identity.account}`])
      .then((n) => Number(n) > 0)
      .catch(() => false);
  const connectors = await runConnectors(sk, {
    event: input.event,
    method: input.method,
    account: identity.account,
    ip: ctx?.ip,
    country: ctx?.country,
    asn: ctx?.asn,
    email:
      identity.email?.domain && input.identifier
        ? normalizeIdentifier(input.identifier)
        : null,
    fingerprint: input.fingerprint,
    deviceTokens: input.deviceTokens,
    properties: input.properties,
  }).catch(() => null);
  const d = await decide(sk, keyConfig, input, identity, ctx, {
    metrics: measure(sk, `${input.action}:attempt`, identity, ctx),
    connectors,
    result: {
      flags: Array.isArray(record?.f) ? record.f : [],
      score: record?.s,
      verdict: record?.v,
    },
    bot: { token: !!record, agent: record?.a, solveMs: record?.t },
  });
  if (
    input.event === "signup" &&
    !d.signals.email_fraudulent &&
    !d.signals.email_disposable
  )
    noteDomainOutcome(
      sk,
      d.signals.email_domain,
      d.verdict === "deny" || d.bot >= 0.8 || d.scores.abuse >= 70,
      Date.now(),
      {
        mailbox: (identity.canonical ?? identity.ident)?.slice(0, 16),
        range: ctx ? rangeOf(ctx) : null,
      },
    ).catch(() => {});
  const exists = await existing;
  try {
    await Promise.all([
      recordAttempt(sk, identity, ctx, {
        ...input,
        sent: d.verdict !== "challenge",
        signals: d.signals,
        known: input.id == null ? exists : null,
      }),
      exists &&
        identity.typed &&
        db.send("SET", [
          `acmap:${sk}:${identity.typed}`,
          identity.ident,
          "EX",
          String(PHONE_ALIAS_TTL),
        ]),
      exists && recordProfile(sk, identity, input.profile),
      input.id != null && keepUserId(sk, identity.account, input.id),
      exists &&
        saveLabel(sk, identity.account, input.label, {
          name: input.displayName ?? undefined,
          avatar: input.avatar ?? undefined,
        }),
      !(exists && input.label) &&
        saveFallbackLabel(
          sk,
          identity.account,
          input.label ??
            identifierKey(
              normalizeIdentifier(input.identifier ?? input.phone?.e164),
            ),
          exists,
        ),
      syncUser(sk, input),
      noteIntegration(sk, [
        "sv",
        input.label && "sv_label",
        identity.mapped && "sv_mapped",
        `ev_${input.event}`,
        input.method && `sv_method_${input.method}`,
        input.provider && "sv_provider",
        input.profile.factors && "sv_factors",
        input.identifier && "sv_ident",
        input.id && "sv_id",
        input.profile.lastActive && "sv_last_active",
        input.profile.createdAt && "sv_created",
        input.profile.mfa != null && "sv_mfa",
        ctx?.device ? "sv_device" : "sv_no_device",
        input.device && "sv_site_device",
        input.fingerprint && "sv_fingerprint",
        ctx?.asn ? "sv_network" : "sv_no_network",
      ]),
      tokenId &&
        db.send("SET", [
          `acctx:${siteKey}:${tokenId}`,
          JSON.stringify({
            c:
              record?.c && ctx?.login_ip_mismatch
                ? {
                    ...record.c,
                    ip: ctx.ip,
                    country: ctx.country,
                    asn: ctx.asn,
                    asn_org: ctx.asn_org,
                    city: "",
                    lat: null,
                    lon: null,
                    lm: 1,
                    si: record.c.ip,
                    sa: record.c.asn,
                  }
                : (record?.c ?? null),
            dv: ctx?.device ?? record?.dv ?? null,
            fr: ctx?.fpr ?? null,
            idn: {
              ident: identity.ident,
              account: identity.account,
              mapped: identity.mapped,
              canonical: identity.canonical,
              email: identity.email,
              callingCode: identity.callingCode,
              phoneType: identity.phoneType,
              phone: identity.phone,
              phoneBlock: identity.phoneBlock,
            },
            ev: input.event,
            n: input.name,
            m: input.method,
            pv: input.provider,
            fa: input.factor,
            au: input.auth,
            pr: input.properties,
            pt: input.passwordTag,
            cc: identity.callingCode,
            v: d.verdict,
            o: d.observed,
            ra: d.scores.ato,
            rb: d.scores.abuse,
            sg: d.named,
            sig: d.signals,
            cn: d.connectors,
            bs: d.bot,
            a: record?.a ?? null,
            t: record?.t ?? null,
            s: record?.s ?? null,
            vd: record?.v ?? null,
            f: Array.isArray(record?.f) ? record.f.slice(0, 64) : [],
          }),
          "EX",
          String(CTX_TTL),
        ]),
    ]);
  } catch (e) {
    console.error("[cap] couldn't record the account attempt:", e);
    reportError(e, "account attempt");
  }
  accountEvent(siteKey, ctx, identity, {
    action: `${input.action}:attempt`,
    outcome: outcomeOf(d.verdict),
    reason: d.reasons[0] ?? "",
    flags: [
      ...d.reasons.map((r) => `account:${r}`),
      ...(d.observed ? [`account_observe:${d.observed}`] : []),
      ...eventFlags(input),
      ...d.flags,
      ...signalFlags(d),
      ...d.email.map((c) => `email:${c}`),
    ],
    rule: d.policy?.id ?? "",
    token_id: tokenId ?? "",
    ...riskFields(d),
  });
  if (!SENSITIVE_EVENTS.includes(input.event)) return present(input.event, d);
  return withCode(
    input.event,
    d,
    await codeFor(sk, input, identity, ctx, d, tokenId),
  );
}

export async function checkSecret(siteKey, secret) {
  if (typeof secret !== "string" || !secret)
    return [400, "Missing required parameters"];
  const [secretHash, config] = await db.hmget(`key:${siteKey}`, [
    "secretHash",
    "config",
  ]);
  if (!secretHash) return [404, "Invalid site key or secret"];
  if (!isCurrentHash(secretHash)) return [403, OLD_SECRET_ERROR];
  if (!verifySecret(secret, secretHash))
    return [403, "Invalid site key or secret"];
  let keyConfig = {};
  try {
    keyConfig = JSON.parse(config || "{}");
  } catch {}
  return [0, await projectConfig(siteKey, keyConfig)];
}

const tokenIdOf = (siteKey, response) => {
  if (typeof response !== "string") return null;
  const parts = response.split(":");
  return parts.length === 3 && parts[0] === siteKey ? parts[1] : null;
};

const firstReport = async (sk, tokenId) =>
  (await db.send("SET", [`acrp:${sk}:${tokenId}`, "1", "NX", "EX", "3600"])) ===
  "OK";

async function loadContext(siteKey, response) {
  const tokenId = tokenIdOf(siteKey, response);
  if (!tokenId) return { tokenId: null, saved: null };
  const raw = await db.get(`acctx:${siteKey}:${tokenId}`);
  let saved = null;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {}
  return { tokenId, saved };
}

async function contextIdentity(sk, saved, account) {
  const parsed = parseAccountInput(
    {
      event: saved?.ev,
      name: saved?.n ?? undefined,
      method: saved?.m ?? undefined,
      provider: saved?.pv ?? undefined,
      password_tag: saved?.pt ?? undefined,
      ...account,
    },
    !!saved?.idn,
  );
  if (!parsed || parsed.error) return { input: parsed };
  const input = {
    ...parsed,
    factor: parsed.factor ?? saved?.fa ?? null,
    auth: parsed.auth ?? saved?.au ?? null,
    properties: parsed.properties ?? saved?.pr ?? null,
  };
  const identity =
    input.identifier != null || input.id != null
      ? await resolveIdentity(sk, input)
      : saved.idn;
  if (!identity)
    return { input: { error: "account needs an identifier or an id" } };
  return {
    input,
    identity,
    foreign:
      !!saved?.idn?.account &&
      !!identity?.account &&
      identity.account !== saved.idn.account,
  };
}

const amrBody = t.Optional(t.Array(t.String({ maxLength: 32 })));

const accountBody = t.Optional(
  t.Object(
    {
      event: t.Optional(t.String({ maxLength: 32 })),
      method: t.Optional(t.String({ maxLength: 32 })),
      provider: t.Optional(t.String({ maxLength: 64 })),
      phone: t.Optional(t.String({ maxLength: 32 })),
      factors: t.Optional(t.Array(t.String({ maxLength: 32 }))),
      identifier: t.Optional(t.String({ maxLength: 320 })),
      email: t.Optional(t.String({ maxLength: 320 })),
      id: t.Optional(t.Union([t.String({ maxLength: 256 }), t.Number()])),
    },
    { additionalProperties: true },
  ),
);

export const accountServer = new Elysia({
  detail: { tags: ["Accounts"] },
})
  .use(valkeyRateLimit({ duration: 10_000, max: 1_000 }))
  .post(
    "/:siteKey/report",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: true, available: false };
      const config = accountConfig(keyConfig);
      if (!config.enabled) return { success: true, disabled: true };
      const reported = bare(body.status);
      if (!CHALLENGE_STATUSES.includes(reported)) {
        set.status = 400;
        return {
          success: false,
          error:
            "status must be succeeded or failed, or requested for a challenge",
        };
      }
      const amr = parseAmr(body.amr);
      if (amr === false || parseFactor(body.factor) === false) {
        set.status = 400;
        return {
          success: false,
          error: `amr must be a list of RFC 8176 values and factor one of ${FACTORS.join(", ")}`,
        };
      }
      const { tokenId, saved } = await loadContext(site, body.response);
      const { input, identity, foreign } = await contextIdentity(
        sk,
        saved,
        body.account,
      );
      if (input?.error) {
        set.status = 400;
        return { success: false, error: input.error };
      }
      if (!input) {
        set.status = 400;
        return {
          success: false,
          error: tokenId
            ? "This token's siteverify context expired after 15 minutes or siteverify had no account, so send account too"
            : "Send account with an identifier or id, or the response token you verified",
        };
      }
      if (reported === "requested" && input.event !== "challenge") {
        set.status = 400;
        return {
          success: false,
          error: "status requested only goes with event challenge",
        };
      }
      const ctx = saved?.c && !foreign ? visitorOf(saved) : null;
      const reason = REPORT_REASONS.includes(body.reason) ? body.reason : "";
      const leaked = LEAKED.includes(body.leaked) ? body.leaked : null;
      const succeeded = reported === "succeeded";
      const given = parseFactor(body.factor) ?? input.factor;
      const mailed =
        config.mailProof &&
        input.event === "login" &&
        MAIL_METHODS.includes(input.method);
      const factor =
        given ??
        (input.method === "passkey" ? "passkey" : null) ??
        amrFactor(amr) ??
        (mailed ? "email" : null);
      const proof =
        succeeded &&
        (input.method === "passkey" ||
          amrProof(amr) ||
          SECOND_FACTORS.includes(given) ||
          mailed);
      if (proof && ctx) await trustVisitor(sk, identity, ctx);
      if (
        succeeded &&
        identity.callingCode &&
        (input.method === "sms_otp" || given === "sms" || amr?.includes("sms"))
      )
        await learnCallingCode(sk, identity.callingCode, {
          account: identity.account,
          type: identity.phoneType,
        });
      const metrics = measure(
        sk,
        [input.action, reported, reason].filter(Boolean).join(":"),
        identity,
        ctx,
      );
      const d = succeeded
        ? await decide(sk, keyConfig, input, identity, ctx, {
            metrics,
            signals: foreign ? undefined : saved?.sig,
            connectors: foreign ? undefined : saved?.cn,
            leaked,
            proof,
            factor,
            result: {
              flags: saved?.f ?? [],
              score: saved?.s,
              verdict: saved?.vd,
            },
            bot: { token: !!saved, agent: saved?.a, solveMs: saved?.t },
          })
        : null;
      const risk = d ?? savedRisk(saved);
      const unknownTag =
        reason === "unknown_account" ? identity.ident?.slice(0, 16) : null;
      if (
        reported === "failed" &&
        input.event === "login" &&
        input.passwordTag &&
        identity.ident
      )
        await noteSpray(sk, input.passwordTag, identity.ident).catch(() => {});
      await Promise.all([
        ctx &&
          tokenId &&
          input.event === "login" &&
          reported !== "requested" &&
          firstReport(sk, tokenId).then(
            (first) =>
              first &&
              Promise.all([
                noteNetworkOutcome(sk, ctx, reported === "failed", Date.now(), {
                  unknown: unknownTag,
                  account: identity.account,
                }),
                saved.c.si &&
                  noteNetworkOutcome(
                    sk,
                    { ip: saved.c.si, asn: saved.c.sa },
                    reported === "failed",
                    Date.now(),
                    { unknown: unknownTag, account: identity.account },
                  ),
              ]),
          ),
        recordOutcome(sk, identity, ctx, {
          status: reported,
          reason,
          leaked,
          event: input.event,
          seen: d?.verdict === "allow" && !d?.observed,
        }).then(
          async () =>
            profileFields(input.profile).length &&
            (input.id != null ||
              Number(
                await db.send("EXISTS", [`acct:${sk}:${identity.account}`]),
              )) &&
            recordProfile(sk, identity, input.profile),
        ),
        metrics,
        reported === "succeeded" &&
          body.account &&
          saveFallbackLabel(
            sk,
            identity.account,
            input.label ??
              identifierKey(
                normalizeIdentifier(input.identifier ?? input.phone?.e164),
              ),
            true,
          ),
        input.id != null && keepUserId(sk, identity.account, input.id),
        syncUser(sk, input),
        noteIntegration(sk, [
          reported === "succeeded"
            ? "rep_ok"
            : reported === "failed"
              ? "rep_fail"
              : "rep_requested",
          reported === "failed" && `rep_fail_${reason || "none"}`,
          leaked && "rep_leaked",
          amr && "rep_amr",
          proof && "rep_proof",
          tokenId && !saved && "rep_no_context",
          !tokenId && "rep_no_token",
        ]),
      ]);
      accountEvent(site, ctx, identity, {
        action: [input.action, reported, reason].filter(Boolean).join(":"),
        outcome: outcomeOf(d?.verdict ?? saved?.v),
        reason: reported === "failed" ? reason : (d?.reasons[0] ?? ""),
        flags: [
          ...(leaked ? [`leaked:${leaked}`] : []),
          ...(d?.reasons ?? []).map((r) => `account:${r}`),
          ...eventFlags(input, factor),
          ...(proof ? ["account:proof"] : []),
          ...(d?.flags ?? []),
          ...signalFlags(risk),
        ],
        rule: d?.policy?.id ?? "",
        token_id: tokenId ?? "",
        ...riskFields(risk),
      });
      if (!d) return { success: true };
      return {
        success: true,
        ...(proof && { trusted: !!ctx }),
        account: withCode(
          input.event,
          d,
          await codeFor(sk, input, identity, ctx, d, tokenId),
        ),
      };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        response: t.Optional(t.String({ maxLength: 512 })),
        status: t.String({ maxLength: 16 }),
        reason: t.Optional(t.String({ maxLength: 32 })),
        leaked: t.Optional(t.String({ maxLength: 16 })),
        factor: t.Optional(t.String({ maxLength: 32 })),
        amr: amrBody,
        account: accountBody,
      }),
      detail: {
        summary: "Report a login or signup outcome",
        description:
          "Tell Cap whether a login or signup succeeded, with status succeeded or failed, and on failures a reason of bad_password, unknown_account, locked, mfa_failed or other. Pass the same response token you sent to siteverify, within 15 minutes, so Cap can link the visitor's network, or send account instead. A succeeded passkey login, a factor, or an amr claim with a second factor proves the owner and trusts the browser and network. A succeeded report returns the account verdict, with a one-time code in stepup when it suggests email_code or sms_code. A failed report returns only success.",
      },
    },
  )
  .post(
    "/:siteKey/trust",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: true, available: false };
      if (!accountConfig(keyConfig).enabled)
        return { success: true, disabled: true };
      const amr = parseAmr(body.amr);
      const given = parseFactor(body.factor);
      if (amr === false || given === false) {
        set.status = 400;
        return {
          success: false,
          error: `amr must be a list of RFC 8176 values and factor one of ${FACTORS.join(", ")}`,
        };
      }
      if (!amr && !given) {
        set.status = 400;
        return { success: false, error: "factor_required" };
      }
      if (amr && !given && !amrProof(amr)) {
        set.status = 400;
        return { success: false, error: "amr_not_proof" };
      }
      const factor = given ?? amrFactor(amr);
      const { saved } = await loadContext(site, body.response);
      if (!saved) {
        set.status = 404;
        return { success: false, error: "context_expired" };
      }
      const identity = saved.idn;
      if (!identity?.account) {
        set.status = 404;
        return { success: false, error: "context_expired" };
      }
      const ctx = visitorOf(saved);
      await Promise.all([
        trustVisitor(sk, identity, ctx),
        noteIntegration(sk, [
          "trust",
          factor && `trust_factor_${factor}`,
          amr && "trust_amr",
        ]),
      ]);
      accountEvent(site, ctx, identity, {
        action: `${saved.n ? `custom:${saved.n}` : (saved.ev ?? "login")}:trusted`,
        outcome: "pass",
        reason: "second_factor",
        flags: eventFlags({ method: saved.m }, factor),
        rule: "",
        token_id: tokenIdOf(site, body.response) ?? "",
        ...riskFields(savedRisk(saved)),
      });
      return { success: true };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        response: t.String({ maxLength: 512 }),
        factor: t.Optional(t.String({ maxLength: 32 })),
        amr: amrBody,
      }),
      detail: {
        summary: "Trust the visitor after your own second factor",
        description:
          "Call this with the token from siteverify after the person passed your own two-factor check, such as TOTP, a passkey or SMS. Send factor to say which one, or the amr claim from your identity provider. Cap then trusts their network and browser for the account. A correct password alone never does this, so a call without factor or amr answers factor_required, and an amr without a second factor answers amr_not_proof.",
      },
    },
  )
  .post(
    "/:siteKey/accounts/sync",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: false, available: false };
      if (!accountConfig(keyConfig).enabled) {
        set.status = 403;
        return { success: false, error: ACCOUNTS_OFF };
      }
      const results = await Promise.all(
        body.accounts.map((a) => syncProfile(sk, a)),
      );
      const failed = results
        .map((r, i) => (r.error ? { index: i, error: r.error } : null))
        .filter(Boolean);
      await noteIntegration(sk, [
        results.length > failed.length && "sync",
        body.accounts.some((a) => Array.isArray(a.factors)) && "sync_factors",
      ]);
      return {
        success: !failed.length,
        synced: results.length - failed.length,
        deleted: results.filter((r) => r.deleted).length,
        ...(failed.length && { failed }),
      };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        accounts: t.Array(
          t.Object(
            {
              id: t.Union([t.String({ maxLength: 256 }), t.Number()]),
              emails: t.Optional(
                t.Array(t.String({ maxLength: 320 }), { maxItems: 16 }),
              ),
              usernames: t.Optional(
                t.Array(t.String({ maxLength: 320 }), { maxItems: 16 }),
              ),
              label: t.Optional(t.String({ maxLength: 320 })),
              name: t.Optional(
                t.Union([t.String({ maxLength: 120 }), t.Null()]),
              ),
              avatar: t.Optional(
                t.Union([t.String({ maxLength: 512 }), t.Null()]),
              ),
              lastActive: t.Optional(t.Union([t.String(), t.Number()])),
              createdAt: t.Optional(t.Union([t.String(), t.Number()])),
              phones: t.Optional(
                t.Array(t.String({ maxLength: 32 }), { maxItems: 16 }),
              ),
              factors: t.Optional(
                t.Array(t.String({ maxLength: 32 }), { maxItems: 8 }),
              ),
              mfa: t.Optional(t.Boolean()),
              emailVerified: t.Optional(t.Boolean()),
              deleted: t.Optional(t.Boolean()),
            },
            { additionalProperties: true },
          ),
          { maxItems: 1000 },
        ),
      }),
      detail: {
        summary: "Sync account profiles",
        description:
          "Tell Cap which emails and usernames belong to each of your user IDs, with a label, name, avatar and profile fields for the dashboard. siteverify then only needs what the person typed, and a username and an email of the same user count as one account. name is the person's display name, up to 120 characters. avatar is an https URL to their profile picture, up to 512 characters, and the dashboard loads it straight from that URL. Send null to clear either one. Without a label, Cap uses the first email, username or phone. Send up to 1,000 accounts per call, and deleted: true to remove one.",
      },
    },
  )
  .post(
    "/:siteKey/privacy/:action",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      if (params.action !== "export" && params.action !== "delete") {
        set.status = 404;
        return { success: false, error: "Not found" };
      }
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: false, available: false };
      const input = parseAccountInput(body.account);
      if (!input || input.error) {
        set.status = 400;
        return {
          success: false,
          error: input?.error ?? "Send account with an identifier or id",
        };
      }
      const identity = await resolveIdentity(sk, input);
      if (!identity) {
        set.status = 400;
        return {
          success: false,
          error: "account needs an identifier or an id",
        };
      }
      if (params.action === "delete")
        return { success: true, ...(await eraseAccount(sk, identity)) };
      return { success: true, ...(await exportAccount(sk, identity)) };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        account: accountBody,
      }),
      detail: {
        summary: "Export or delete a user's data",
        description:
          "POST /<site key>/privacy/export returns everything Cap holds about the account, and POST /<site key>/privacy/delete erases it, events included. Send the account the same way as to siteverify, with an identifier, an id or a user object.",
      },
    },
  )
  .post(
    "/:siteKey/stepup",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: false, available: false };
      if (!accountConfig(keyConfig).enabled) {
        set.status = 403;
        return { success: false, error: ACCOUNTS_OFF };
      }
      const channel = body.channel ?? "email";
      const phone = body.phone == null ? null : phoneOf(body.phone);
      if (!CHANNELS.includes(channel) || (body.phone != null && !phone)) {
        set.status = 400;
        return {
          success: false,
          error:
            "channel must be email or sms, and phone needs a + and the country calling code",
        };
      }
      const { tokenId, saved } = await loadContext(site, body.response);
      const { input, identity, foreign } = await contextIdentity(
        sk,
        saved,
        body.account,
      );
      if (!input || input.error) {
        set.status = 400;
        return {
          success: false,
          error: input?.error ?? "Send account or the response token",
        };
      }
      const ctx = saved?.c && !foreign ? visitorOf(saved) : null;
      const stepup = await issueStepup(sk, identity, {
        ctx,
        event: input.event,
        channel,
        config: accountConfig(keyConfig),
        tokenId: saved ? tokenId : null,
        callingCode: input.phone?.callingCode ?? saved?.cc,
        number: phone ?? input.phone,
      });
      if (stepup.error) {
        if (stepup.error === "sms_toll_fraud")
          accountEvent(site, ctx, identity, {
            action: `${input.event}:stepup_refused`,
            outcome: "block",
            reason: "sms_toll_fraud",
            flags: ["account:sms_toll_fraud", "factor:sms"],
            rule: "",
            token_id: tokenId ?? "",
          });
        await noteIntegration(sk, [`stepup_${stepup.error}`]);
        set.status = stepup.error === "sms_needs_visitor" ? 400 : 429;
        return {
          success: false,
          error: stepup.error,
          ...(stepup.retryAfter && { retryAfter: stepup.retryAfter }),
        };
      }
      await noteIntegration(sk, ["stepup_issued", `stepup_${channel}`]);
      return { success: true, stepup };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        response: t.Optional(t.String({ maxLength: 512 })),
        channel: t.Optional(t.String({ maxLength: 16 })),
        phone: t.Optional(t.String({ maxLength: 32 })),
        account: accountBody,
      }),
      detail: {
        summary: "Create a one-time code",
        description:
          "Creates a 6-digit code valid for 10 minutes, or an 8-digit one when the account took 20 wrong guesses today and the request comes from a browser and network it has never proven. With channel email, the default, it also makes a one-click link token: email the code, a link to your site carrying the link token, or both. With channel sms, text the code yourself. SMS needs the response token so Cap can check for toll fraud. Cap reads the country calling code from phone and counts texts per number by a hash, and the code record doesn't keep the number. Without response, send account, which only works for email. Refusals answer 429 with too_many_codes and retryAfter, or sms_toll_fraud. Check either with /stepup/verify.",
      },
    },
  )
  .post(
    "/:siteKey/stepup/verify",
    async ({ body, params, set }) => {
      const site = params.siteKey;
      const sk = await scopeOf(site);
      const [status, keyConfig] = await checkSecret(site, body.secret);
      if (status) {
        set.status = status;
        return { success: false, error: keyConfig };
      }
      if (!accountsSupported) return { success: false, available: false };
      if (!accountConfig(keyConfig).enabled) {
        set.status = 403;
        return { success: false, error: ACCOUNTS_OFF };
      }
      const parsed =
        body.account != null ? parseAccountInput(body.account) : null;
      const expected =
        parsed && !parsed.error ? await resolveIdentity(sk, parsed) : null;
      if (body.account != null && !expected) {
        set.status = 400;
        return {
          success: false,
          error: parsed?.error ?? "account needs an identifier or an id",
        };
      }
      const owners = expected
        ? [expected.account, expected.ident].filter(Boolean)
        : null;
      const result = body.link
        ? await verifyStepupLink(sk, body.link, owners, body.id)
        : await verifyStepup(sk, body.id, body.code, owners);
      await noteIntegration(sk, [
        result.success ? "stepup_ok" : `stepup_${result.reason}`,
      ]);
      if (result.success || result.reason === "too_many_attempts") {
        const [asn, country] = (result.network ?? "").split(":");
        recordEvent({
          asn: Number(asn) || null,
          country: country || null,
          site_key: site,
          type: "account",
          account: result.account?.slice(0, 16) ?? "",
          action: `${result.event ?? "login"}:stepup`,
          outcome: result.success ? "pass" : "fail",
          reason: result.success ? "stepup_passed" : result.reason,
          token_id: result.tokenId ?? "",
          flags: [`factor:${result.channel === "sms" ? "sms" : "email"}`],
        });
      }
      return result.success
        ? {
            success: true,
            id: result.id,
            account: result.account?.slice(0, 16) ?? null,
          }
        : {
            success: false,
            error: result.reason,
            ...(result.attemptsLeft != null && {
              attemptsLeft: result.attemptsLeft,
            }),
          };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 512 }),
        id: t.Optional(t.String({ maxLength: 64 })),
        code: t.Optional(t.String({ maxLength: 16 })),
        link: t.Optional(t.String({ maxLength: 64 })),
        account: t.Optional(t.Any()),
      }),
      detail: {
        summary: "Check a one-time code or link",
        description:
          "Checks a code from /stepup with id and code, or a link token with link and the id of the step-up the browser is waiting on. A link only passes in the browser that asked for the code, so a link sent without that id answers other_browser and stays usable: show the person the code from the email to type into their original tab. Send account too and a code made for another account answers wrong_account. A code allows 5 tries and a link works once. After 20 wrong guesses on an account in a day, codes asked for by an unproven browser and network allow 1 try. Other errors are wrong_code with attemptsLeft, too_many_attempts and not_found. Success returns the step-up id and the 16-character account hash, and trusts the network and browser that asked for the code.",
      },
    },
  );
