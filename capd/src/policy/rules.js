import { randomBytes } from "node:crypto";
import { RE2JS } from "re2js";
import { db, hgetall, swapValues } from "#db";
import { scopeOf, storeOf } from "../account/scope.js";
import { recordRuleChanges } from "../audit.js";
import { unmapIpv4 } from "./address.js";
import {
  canonicalCidr,
  canonicalIp,
  ipInCidr,
  parseCidr,
  parseIp,
} from "./ip.js";
import {
  addItems,
  ensureKeyBlocklist,
  keyBlocklistId,
  legacyEntry,
  matchList,
} from "./lists.js";
import { addRevision, currentRevision, diffRules } from "./revisions.js";
import {
  isAccountFlag,
  listOf,
  orderRules,
  ruleConditions,
} from "./rule-order.js";
import { withSplit } from "./split-signals.js";

export const RULE_FIELDS = {
  ip: { type: "string", stage: "request", label: "IP address" },
  country: { type: "string", stage: "request", label: "Country" },
  asn: { type: "number", stage: "request", label: "ASN" },
  asn_org: { type: "string", stage: "request", label: "Network name" },
  ua: { type: "string", stage: "request", label: "User agent" },
  browser: { type: "string", stage: "request", label: "Browser" },
  os: { type: "string", stage: "request", label: "Operating system" },
  platform: { type: "string", stage: "request", label: "Device type" },
  origin: { type: "string", stage: "request", label: "Origin host" },
  lang: { type: "string", stage: "request", label: "Language" },
  visitor: { type: "string", stage: "result", label: "Pawprint" },
  header: { type: "header", stage: "request", label: "Request header" },
  list: { type: "list", stage: "request", label: "List" },
  ip_velocity: {
    type: "number",
    stage: "request",
    label: "Challenges from this IP in the last minute",
  },
  visitor_velocity: {
    type: "number",
    stage: "request",
    label: "Challenges from this visitor in the last minute",
  },
  score: { type: "number", stage: "result", label: "Interaction score" },
  verdict: { type: "string", stage: "result", label: "Interaction verdict" },
  agent: { type: "string", stage: "result", label: "AI agent" },
  agent_confidence: {
    type: "string",
    stage: "result",
    label: "Agent confidence",
  },
  agent_verified: {
    type: "bool",
    stage: "result",
    label: "Agent signature verified",
  },
  flag: { type: "flag", stage: "result", label: "Risk flag" },
  solve_ms: { type: "number", stage: "result", label: "Solve time (ms)" },
  site_fail_ratio_5m: {
    type: "number",
    stage: "request",
    label: "Share of failed logins on this key in the last 5 minutes",
  },
  site_attempts_5m: {
    type: "number",
    stage: "request",
    label: "Logins on this key in the last 5 minutes",
  },
  account_event: { type: "string", stage: "account", label: "Account event" },
  account_list: {
    type: "list",
    stage: "account",
    label: "Account, email domain or network list",
  },
  account_failures_1h: {
    type: "number",
    stage: "account",
    label: "Failed logins on this account in the last hour",
  },
  account_failures_24h: {
    type: "number",
    stage: "account",
    label: "Failed logins on this account in the last day",
  },
  account_networks_1h: {
    type: "number",
    stage: "account",
    label: "Networks that tried this account in the last hour",
  },
  account_seen_days: {
    type: "number",
    stage: "account",
    label: "Days since Cap first saw this account",
  },
  account_known_network: {
    type: "bool",
    stage: "account",
    label: "The account succeeded from this network before",
  },
  account_known_device: {
    type: "bool",
    stage: "account",
    label: "The account logged in from this browser before",
  },
  account_new_device: {
    type: "bool",
    stage: "account",
    label: "A browser the account hasn't used, when it has used others",
  },
  account_new_network: {
    type: "bool",
    stage: "account",
    label: "The network is new for an account with known networks",
  },
  account_new_country: {
    type: "bool",
    stage: "account",
    label: "The country is new for an account with known networks",
  },
  account_inactive_days: {
    type: "number",
    stage: "account",
    label: "Days since the account was last active",
  },
  account_age_days: {
    type: "number",
    stage: "account",
    label: "Days since the account was created",
  },
  account_mfa: {
    type: "bool",
    stage: "account",
    label: "The account has two-factor authentication",
  },
  site_failures_1h: {
    type: "number",
    stage: "account",
    label: "Failed logins on the site in the last hour",
  },
  site_unknown_ratio_1h: {
    type: "number",
    stage: "account",
    label: "Share of failed logins for unknown accounts in the last hour",
  },
  account_success_networks_24h: {
    type: "number",
    stage: "account",
    label: "Networks with a successful login on this account today",
  },
  ip_accounts_1h: {
    type: "number",
    stage: "account",
    label: "Accounts tried from this IP in the last hour",
  },
  ip_accounts_24h: {
    type: "number",
    stage: "account",
    label: "Accounts tried from this IP in the last 24 hours",
  },
  ip_blocked_accounts_7d: {
    type: "number",
    stage: "account",
    label: "Blocked users who tried this IP in the last 7 days",
  },
  ip_unknown_accounts_1h: {
    type: "number",
    stage: "account",
    label: "Accounts that don't exist tried from this IP in the last hour",
  },
  range_unknown_accounts_1h: {
    type: "number",
    stage: "account",
    label:
      "Accounts that don't exist tried from this IP range in the last hour",
  },
  ip_signups_1h: {
    type: "number",
    stage: "account",
    label: "Signups from this IP in the last hour",
  },
  asn_accounts_1h: {
    type: "number",
    stage: "account",
    label: "Accounts tried from this network in the last hour",
  },
  asn_accounts_ratio: {
    type: "number",
    stage: "account",
    label: "Accounts from this network compared with its usual hourly count",
  },
  site_unknown_ratio_5m: {
    type: "number",
    stage: "account",
    label: "Share of failed logins for unknown accounts in the last 5 minutes",
  },
  email_domain: { type: "string", stage: "account", label: "Email domain" },
  email_domain_signups_1h: {
    type: "number",
    stage: "account",
    label: "Signups from this email domain in the last hour",
  },
  email_canonical_signups_24h: {
    type: "number",
    stage: "account",
    label: "Earlier signups today with the same mailbox",
  },
  account_method: {
    type: "string",
    stage: "account",
    label:
      "Login method (password, passkey, oauth, sso, magic_link, email_otp, sms_otp)",
  },
  account_provider: {
    type: "string",
    stage: "account",
    label: "OAuth or SSO provider",
  },
  account_sensitive: {
    type: "bool",
    stage: "account",
    label:
      "A sensitive change such as a new password, email, phone or second factor",
  },
  account_proven: {
    type: "bool",
    stage: "account",
    label:
      "The browser, or the network when there is no browser ID, passed a code or second factor before",
  },
  account_factor_count: {
    type: "number",
    stage: "account",
    label: "Sign-in factors the account has enrolled",
  },
  account_strong_factor_count: {
    type: "number",
    stage: "account",
    label: "Passkeys and security keys the account has enrolled",
  },
  account_sends_1h: {
    type: "number",
    stage: "account",
    label: "Sign-in links or codes requested for this account in the last hour",
  },
  account_sends_24h: {
    type: "number",
    stage: "account",
    label: "Sign-in links or codes requested for this account in the last day",
  },
  ip_sends_1h: {
    type: "number",
    stage: "account",
    label: "Sign-in links or codes requested from this IP in the last hour",
  },
  ip_send_accounts_1h: {
    type: "number",
    stage: "account",
    label:
      "Accounts this IP requested sign-in links or codes for in the last hour",
  },
  ip_sms_accounts_1h: {
    type: "number",
    stage: "account",
    label: "Accounts this IP requested texts for in the last hour",
  },
  ip_sms_countries_1h: {
    type: "number",
    stage: "account",
    label: "Phone country codes this IP requested texts for in the last hour",
  },
  asn_sms_accounts_1h: {
    type: "number",
    stage: "account",
    label: "Accounts this network requested texts for in the last hour",
  },
  asn_sms_countries_1h: {
    type: "number",
    stage: "account",
    label:
      "Phone country codes this network requested texts for in the last hour",
  },
  phone_calling_code: {
    type: "string",
    stage: "account",
    label: "Phone country calling code, such as 351",
  },
  phone_sms_1h: {
    type: "number",
    stage: "account",
    label: "Texts requested for this phone number in the last hour",
  },
  risk_ato: {
    type: "number",
    stage: "account",
    label: "Account takeover risk from 0 to 100",
  },
  risk_abuse: {
    type: "number",
    stage: "account",
    label: "Account abuse risk from 0 to 100",
  },
  account_signal: {
    type: "flag",
    stage: "account",
    label: "Account signal, such as new_device or impossible_travel",
  },
  account_property: {
    type: "header",
    stage: "account",
    label: "Event property your server sent",
  },
  connector_value: {
    type: "keyed",
    stage: "account",
    label: "Value from a connector, such as ipqs.fraud_score",
  },
  device_accounts_24h: {
    type: "number",
    stage: "account",
    label: "Accounts tried from this device in the last day",
  },
  device_attempts_1h: {
    type: "number",
    stage: "account",
    label: "Logins from this device in the last hour",
  },
  account_attempts_1h: {
    type: "number",
    stage: "account",
    label: "Logins on this account in the last hour",
  },
  account_travel_kmh: {
    type: "number",
    stage: "account",
    label:
      "Speed in km/h needed to reach this login from the last successful one",
  },
};

export const OPS = {
  string: [
    "eq",
    "neq",
    "in",
    "not_in",
    "contains",
    "not_contains",
    "starts_with",
    "matches",
  ],
  number: ["eq", "neq", "gt", "gte", "lt", "lte"],
  header: [
    "exists",
    "not_exists",
    "eq",
    "neq",
    "contains",
    "not_contains",
    "matches",
  ],
  keyed: [
    "exists",
    "not_exists",
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "contains",
    "matches",
  ],
  list: ["in_list", "not_in_list"],
  flag: ["has", "not_has"],
  bool: ["is_true", "is_false"],
  metric: ["gt", "gte", "lt"],
};

export const METRIC_FIELD = /^metric:[a-z0-9_]{1,48}$/;
const METRIC_SPEC = { type: "metric", stage: "account", label: "A metric" };

export const fieldSpec = (field) =>
  Object.hasOwn(RULE_FIELDS, field ?? "")
    ? RULE_FIELDS[field]
    : METRIC_FIELD.test(field ?? "")
      ? METRIC_SPEC
      : undefined;

const ACCOUNT_BLIND = [
  "origin",
  "header",
  "ip_velocity",
  "visitor_velocity",
  "agent",
  "agent_confidence",
  "agent_verified",
  "solve_ms",
];
const IP_SET_OPS = ["eq", "neq", "in", "not_in"];

export const ACTIONS = ["block", "allow", "flag", "harder", "challenge"];

export const MAX_RULES = 1000;
const MAX_EXCEPTIONS = 100;
const MAX_SAVE_TRIES = 50;
const MAX_CONDITIONS = 12;
const MAX_PATTERN_LENGTH = 200;
const MAX_REGEX_CONDITIONS = 100;
export const REGEX_INPUT_LIMIT = 512;
const MAX_PROGRAM_SIZE = 500;

const UNSUPPORTED =
  "Backreferences, lookaheads and lookbehinds aren't supported";

export function compileRegex(pattern) {
  if (pattern.length > MAX_PATTERN_LENGTH)
    return { error: `is longer than ${MAX_PATTERN_LENGTH} characters` };
  if (/(?:^|[^\\])(?:\\\\)*\\k</.test(pattern))
    return { error: `uses a backreference. ${UNSUPPORTED}` };
  let re;
  try {
    re = RE2JS.compile(RE2JS.translateRegExp(pattern), RE2JS.CASE_INSENSITIVE);
  } catch (e) {
    const reason = String(e?.message ?? "")
      .replace(/^error parsing regexp: /, "")
      .replaceAll("`(?i)", "`")
      .slice(0, 120);
    if (!reason) return { error: "isn't a valid regular expression" };
    return {
      error: /escape|Perl syntax|named capture/.test(reason)
        ? `can't be compiled, ${reason}. ${UNSUPPORTED}`
        : `can't be compiled, ${reason}`,
    };
  }
  const size = re.re2()?.prog?.inst?.length;
  if (!Number.isFinite(size) || size > MAX_PROGRAM_SIZE)
    return { error: "is too complex, use smaller repeat counts" };
  return { re };
}

export const unsafeRegex = (pattern) => compileRegex(pattern).error ?? null;

const RULE_ID = /^[a-z0-9_-]{1,48}$/;
const newRuleId = () => `r_${randomBytes(6).toString("hex")}`;

function cleanConditions(name, input, patterns) {
  const conditions = Array.isArray(input) ? input : [];
  if (!conditions.length)
    return { error: `Rule "${name}" needs at least one condition` };
  if (conditions.length > MAX_CONDITIONS)
    return { error: `Rule "${name}" has too many conditions` };
  const clean = [];
  for (const c of conditions) {
    const spec = fieldSpec(c?.field);
    if (!spec) return { error: `Rule "${name}" uses an unknown field` };
    if (!OPS[spec.type].includes(c.op))
      return {
        error: `Rule "${name}": "${c.op}" doesn't work with ${spec.label}`,
      };
    const cond = { field: c.field, op: c.op };
    if (spec.type === "header") {
      const header = String(c.header ?? "")
        .trim()
        .toLowerCase();
      const pattern =
        c.field === "account_property"
          ? /^[a-z0-9_.-]{1,64}$/
          : /^[a-z0-9-]{1,64}$/;
      if (!pattern.test(header))
        return {
          error:
            c.field === "account_property"
              ? `Rule "${name}" needs a property name`
              : `Rule "${name}" needs a header name`,
        };
      cond.header = header;
    }
    if (spec.type === "keyed") {
      const key = String(c.header ?? "")
        .trim()
        .toLowerCase();
      if (!/^[a-z0-9_]{1,32}\.[a-z0-9_]{1,32}$/.test(key))
        return {
          error: `Rule "${name}" needs a connector value, such as ipqs.fraud_score`,
        };
      cond.header = key;
    }
    if (!["exists", "not_exists", "is_true", "is_false"].includes(c.op)) {
      if (c.op === "in" || c.op === "not_in") {
        const values = (
          Array.isArray(c.value) ? c.value : String(c.value ?? "").split(",")
        )
          .map((v) => String(v).trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, 500);
        if (!values.length)
          return { error: `Rule "${name}" has an empty value list` };
        const bad =
          c.field === "ip" &&
          values.find((v) => !canonicalIp(unmapIpv4(v)) && !canonicalCidr(v));
        if (bad)
          return {
            error: `Rule "${name}": "${bad.slice(0, 64)}" isn't an IP address or a range such as 203.0.113.0/24`,
          };
        cond.value =
          c.field === "ip"
            ? values.map((v) => canonicalIp(unmapIpv4(v)) ?? canonicalCidr(v))
            : values;
      } else if (
        spec.type === "number" ||
        (spec.type === "keyed" && ["gt", "gte", "lt", "lte"].includes(c.op))
      ) {
        const n = Number(c.value);
        if (!Number.isFinite(n))
          return { error: `Rule "${name}": ${spec.label} needs a number` };
        cond.value = n;
      } else {
        const v = String(c.value ?? "");
        if (!v) return { error: `Rule "${name}" has an empty value` };
        if (v.length > 300)
          return { error: `Rule "${name}" has a value over 300 characters` };
        const ip =
          c.field === "ip" && IP_SET_OPS.includes(c.op)
            ? canonicalIp(unmapIpv4(v))
            : v;
        if (!ip)
          return {
            error: `Rule "${name}": "${v.slice(0, 64)}" isn't an IP address. Use "is one of" to match a range`,
          };
        if (c.op === "matches") {
          const { error: problem } = compileRegex(v);
          if (problem)
            return {
              error: `Rule "${name}": the regular expression ${problem}`,
            };
          patterns.add(v);
        }
        cond.value = ip;
      }
    }
    clean.push(cond);
  }
  return { clean };
}

const isExpired = (r) => !!r?.expires && r.expires <= Date.now();

export function validateRules(input, { taken = [], known = [] } = {}) {
  if (!Array.isArray(input)) return { error: "Rules must be an array" };
  if (input.length > MAX_RULES * 2)
    return {
      error: `At most ${MAX_RULES} rules per key and ${MAX_RULES} account rules per project`,
    };
  const ids = new Set(taken);
  const sent = new Set(input.map((r) => r?.id));
  const rules = [];
  const counts = {
    key: { rules: 0, patterns: new Set(), of: "rules per key" },
    project: {
      rules: 0,
      patterns: new Set(),
      of: "account rules per project",
    },
  };
  for (const [i, r] of input.entries()) {
    const name = String(r?.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: `Rule ${i + 1} needs a name` };
    if (!ACTIONS.includes(r.action))
      return { error: `Rule "${name}" has an unknown action` };
    if (r.expires != null && !(Number.isInteger(r.expires) && r.expires > 0))
      return {
        error: `Rule "${name}": expires needs a time in milliseconds since 1970`,
      };
    if (isExpired(r)) continue;
    const shared = Array.isArray(r.conditions) && isAccountRule(r);
    const same =
      !r.id &&
      known.find(
        (k) =>
          k.name === name &&
          isAccountRule(k) === shared &&
          !ids.has(k.id) &&
          !sent.has(k.id),
      );
    const id =
      RULE_ID.test(r.id ?? "") && !ids.has(r.id)
        ? r.id
        : same?.id || newRuleId();
    ids.add(id);
    const count = counts[shared ? "project" : "key"];
    const { patterns } = count;
    if (++count.rules > MAX_RULES)
      return { error: `At most ${MAX_RULES} ${count.of}` };
    const { clean, error } = cleanConditions(name, r.conditions, patterns);
    if (error) return { error };
    if (r.unless != null && !Array.isArray(r.unless))
      return { error: `Rule "${name}": unless must be a list` };
    if (r.unless?.length > MAX_EXCEPTIONS)
      return { error: `Rule "${name}" has too many exceptions` };
    const unless = [];
    for (const group of r.unless ?? []) {
      const exception = cleanConditions(name, group?.conditions, patterns);
      if (exception.error) return { error: exception.error };
      unless.push({
        match: group.match === "any" ? "any" : "all",
        conditions: exception.clean,
      });
    }
    if (patterns.size > MAX_REGEX_CONDITIONS)
      return {
        error: `At most ${MAX_REGEX_CONDITIONS} regular expressions ${count === counts.key ? "per key" : "in a project's account rules"}`,
      };
    const accountRule = clean.some(isAccountCondition);
    const checked = [...clean, ...unless.flatMap((group) => group.conditions)];
    const blind =
      accountRule && checked.find((c) => ACCOUNT_BLIND.includes(c.field));
    if (blind)
      return {
        error: `Rule "${name}" checks an account field, so it runs when your server reports the account, and Cap doesn't know ${fieldSpec(blind.field).label} then. Move that condition to its own rule`,
      };
    if (!accountRule && checked.some(isAccountCondition))
      return {
        error: `Rule "${name}" doesn't check an account field, so its exceptions can't either`,
      };
    if (r.action === "challenge" && !accountRule)
      return {
        error: `Rule "${name}" can only challenge when it checks an account field`,
      };
    if (r.action === "harder" && accountRule)
      return {
        error: `Rule "${name}" checks an account field, which Cap only knows after the puzzle is solved, so it can't make the puzzle harder`,
      };
    const factor = Math.min(10, Math.max(1.5, Number(r.factor) || 2));
    rules.push({
      id,
      name,
      enabled: r.enabled !== false,
      match: r.match === "any" ? "any" : "all",
      conditions: clean,
      ...(unless.length && { unless }),
      action: r.action,
      ...(r.action === "harder" && { factor }),
      ...(r.note && { note: String(r.note).slice(0, 300) }),
      ...(r.expires && { expires: r.expires }),
    });
  }
  return { rules: orderRules(rules, isAccountRule) };
}

const cache = new Map();
const CACHE_TTL = 5_000;

const isAccountCondition = (c) =>
  fieldSpec(c?.field)?.stage === "account" || isAccountFlag(c);

export const isAccountRule = (r) => !!r.conditions?.some(isAccountCondition);

const storedRules = (siteKey) => db.get(`rules:${siteKey}`);

const parseRules = (raw) => {
  try {
    const live = JSON.parse(raw || "[]").filter((r) => !isExpired(r));
    return orderRules(live, isAccountRule);
  } catch {
    return [];
  }
};

async function readRules(siteKey) {
  const raw = await storedRules(siteKey);
  return { raw, rules: parseRules(raw) };
}

export const rawRules = async (siteKey) => (await readRules(siteKey)).rules;

export const RULE_SCOPES = ["key", "project"];

export const rulesIn = (rules, scope) =>
  rules.filter((r) => isAccountRule(r) === (scope === "project"));

const sameRules = (rules) =>
  JSON.stringify(rules, [
    "id",
    "name",
    "enabled",
    "match",
    "conditions",
    "unless",
    "field",
    "op",
    "header",
    "value",
    "action",
    "factor",
    "note",
    "expires",
  ]);

const mergeRules = ([own, shared]) =>
  shared === undefined
    ? parseRules(own)
    : orderRules(
        [
          ...rulesIn(parseRules(own), "key"),
          ...rulesIn(parseRules(shared), "project"),
        ],
        isAccountRule,
      );

export async function keyRules(siteKey) {
  const store = await storeOf(await scopeOf(siteKey));
  return mergeRules(
    await Promise.all([...new Set([siteKey, store])].map(storedRules)),
  );
}

export const presentRules = (rules) =>
  rules
    .filter((r) => Array.isArray(r?.conditions))
    .map((r) => ({
      ...r,
      scope: isAccountRule(r) ? "project" : "key",
      stage: isAccountRule(r)
        ? "account"
        : r.conditions.every((c) => fieldSpec(c?.field)?.stage === "request")
          ? "challenge"
          : "redeem",
    }));

async function loadRules(siteKey, last) {
  const store = await storeOf(await scopeOf(siteKey));
  const [revision, ...raws] = await Promise.all([
    currentRevision(store),
    ...[...new Set([siteKey, store])].map(storedRules),
  ]);
  const same =
    last?.raws.length === raws.length &&
    raws.every((raw, i) => raw === last.raws[i]) &&
    !last.compiled.some(isExpired);
  const compiled = same ? last.compiled : compileRules(mergeRules(raws));
  compiled.revision = revision;
  return { compiled, raws };
}

export async function getRules(siteKey) {
  const hit = cache.get(siteKey);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.rules;
  const next = { ts: Date.now(), last: hit?.last };
  next.rules = loadRules(siteKey, hit?.last).then(
    (last) => {
      next.last = last;
      return last.compiled;
    },
    () => {
      if (cache.get(siteKey) === next) {
        if (hit?.last) cache.set(siteKey, hit);
        else cache.delete(siteKey);
      }
      return hit?.last?.compiled ?? compileRules([]);
    },
  );
  cache.set(siteKey, next);
  return next.rules;
}

export function compileRules(rules) {
  const usable = (Array.isArray(rules) ? rules : []).filter((r) =>
    Array.isArray(r?.conditions),
  );
  const requestOnly = (conditions) =>
    conditions.every((c) => fieldSpec(c?.field)?.stage === "request");
  const compiled = orderRules(usable, isAccountRule).map((r) => {
    const accountStage = isAccountRule(r);
    const compile = (conditions, strict) =>
      conditions.map((c) => {
        const values = [c?.value].flat().map((v) => String(v ?? ""));
        return {
          ...c,
          field: String(c?.field ?? ""),
          ...(strict && { strict: true }),
          ...(accountStage &&
            ACCOUNT_BLIND.includes(c?.field) && { blind: true }),
          ...(c?.op === "matches" && {
            re: compileRegex(String(c.value)).re ?? null,
          }),
          ...(c?.field === "ip" &&
            IP_SET_OPS.includes(c.op) && {
              ips: new Set(
                values.map((v) => canonicalIp(unmapIpv4(v)) ?? v.toLowerCase()),
              ),
              cidrs: values.map(parseCidr).filter(Boolean),
            }),
          ...(["in", "not_in"].includes(c?.op) && {
            values: new Set(values.map((v) => v.toLowerCase())),
          }),
        };
      });
    return {
      ...r,
      requestOnly: requestOnly(r.conditions),
      accountStage,
      conditions: compile(r.conditions, r.action === "allow"),
      ...(r.unless?.length && {
        unless: r.unless.map((group) => ({
          ...group,
          requestOnly: requestOnly(group.conditions),
          conditions: compile(group.conditions, r.action !== "allow"),
        })),
      }),
    };
  });
  compiled.needsVelocity = compiled.some(
    (r) =>
      r.enabled && ruleConditions(r).some((c) => c.field.endsWith("_velocity")),
  );
  compiled.needsSite = compiled.some(
    (r) =>
      r.enabled &&
      !r.accountStage &&
      ruleConditions(r).some((c) => c.field.startsWith("site_")),
  );
  compiled.hasAccountRules = compiled.some((r) => r.enabled && r.accountStage);
  compiled.metricIds = new Set(
    compiled
      .filter((r) => r.enabled)
      .flatMap(ruleConditions)
      .filter((c) => METRIC_FIELD.test(c.field))
      .map((c) => c.field.slice(7)),
  );
  return compiled;
}

async function commitRules(writes, by) {
  const changed = writes
    .map(({ siteKey, stored, input }) => {
      const rules = orderRules(input, isAccountRule);
      const edited = RULE_SCOPES.filter(
        (scope) =>
          JSON.stringify(rulesIn(stored.rules, scope)) !==
          JSON.stringify(rulesIn(rules, scope)),
      );
      return { siteKey, stored, rules, edited };
    })
    .filter(({ edited }) => edited.length);
  if (!changed.length) return [];
  const written = await swapValues(
    changed.map(({ siteKey, stored, rules }) => [
      `rules:${siteKey}`,
      stored.raw ?? null,
      JSON.stringify(rules),
    ]),
  );
  if (!written) return null;
  cache.clear();
  const saved = [];
  for (const { siteKey, stored, rules, edited } of changed) {
    const previous = stored.rules;
    for (const [i, scope] of edited.entries()) {
      const last = i === edited.length - 1;
      const from = i ? saved.at(-1).rules : previous;
      const to = last
        ? rules
        : [...rulesIn(rules, scope), ...rulesIn(previous, "project")];
      const changes = diffRules(rulesIn(from, scope), rulesIn(to, scope));
      const revision = await addRevision(siteKey, {
        previous: from,
        rules: to,
        by,
        scope,
        changes,
      }).catch(() => null);
      saved.push({ siteKey, scope, revision, changes, rules: to });
    }
  }
  if (!by)
    await recordRuleChanges(saved).catch((e) =>
      console.warn("[cap] audit:", e.message),
    );
  return saved.map(({ rules: after, ...change }) => change);
}

async function untilSaved(attempt) {
  for (let i = 0; i < MAX_SAVE_TRIES; i++) {
    const done = await attempt();
    if (done) return done;
  }
  throw new Error("The rules kept changing while Cap saved them. Try again.");
}

export const editRules = (siteKey, edit, by) =>
  untilSaved(async () => {
    const stored = await readRules(siteKey);
    return commitRules([{ siteKey, stored, input: edit(stored.rules) }], by);
  });

export const saveRules = (siteKey, rules, by) =>
  editRules(siteKey, () => rules, by);

export async function dropListRules(scopes, listId) {
  for (const scope of scopes)
    await editRules(scope, (rules) =>
      rules.filter((r) => listOf(r) !== listId),
    );
}

async function trySaveKeyRules(
  siteKey,
  rules,
  by,
  { base, clearAccountRules = false } = {},
) {
  const store = await storeOf(await scopeOf(siteKey));
  const shared = await readRules(store);
  const own = store === siteKey ? shared : await readRules(siteKey);
  const live = {
    key: rulesIn(own.rules, "key"),
    project: rulesIn(shared.rules, "project"),
  };
  const next = {};
  for (const scope of RULE_SCOPES) {
    const sent = rulesIn(rules, scope);
    const seen =
      base &&
      sameRules(
        rulesIn(
          base.filter((r) => Array.isArray(r?.conditions) && !isExpired(r)),
          scope,
        ),
      );
    const keep =
      (scope === "project" && !sent.length && !clearAccountRules) ||
      seen === sameRules(sent);
    if (
      !keep &&
      base &&
      ![seen, sameRules(sent)].includes(sameRules(live[scope]))
    )
      return { conflict: scope };
    next[scope] = keep ? live[scope] : sent;
  }
  const edited = RULE_SCOPES.filter(
    (scope) => sameRules(next[scope]) !== sameRules(live[scope]),
  );
  const writes = !edited.length
    ? []
    : store === siteKey
      ? [
          {
            siteKey: store,
            stored: shared,
            input: [...next.key, ...next.project],
          },
        ]
      : [
          edited.includes("key") && { siteKey, stored: own, input: next.key },
          edited.includes("project") && {
            siteKey: store,
            stored: shared,
            input: [...rulesIn(shared.rules, "key"), ...next.project],
          },
        ].filter(Boolean);
  const saved = await commitRules(writes, by);
  if (!saved) return null;
  return {
    rules: orderRules([...next.key, ...next.project], isAccountRule),
    saved,
    kept:
      rules.some(isAccountRule) || clearAccountRules ? 0 : live.project.length,
  };
}

export const saveKeyRules = (...args) =>
  untilSaved(() => trySaveKeyRules(...args));

export async function restoreRules(siteKey, scope, rules, by) {
  const target =
    scope === "project" ? await storeOf(await scopeOf(siteKey)) : siteKey;
  return editRules(
    target,
    (live) =>
      scope === "project"
        ? [...rulesIn(live, "key"), ...rules]
        : [...rules, ...rulesIn(live, "project")],
    by,
  );
}

export const isListField = (field) => RULE_FIELDS[field]?.type === "list";

export function invalidateRules() {
  cache.clear();
}

const fieldValue = (c, ctx) => {
  if (c.field === "header") return ctx.headers?.get?.(c.header) ?? null;
  if (c.field === "account_property")
    return ctx.account_properties?.[c.header] ?? null;
  if (c.field === "connector_value")
    return ctx.connector_values?.[c.header] ?? null;
  if (c.field === "visitor") return ctx.fp;
  if (c.field === "flag") return withSplit(ctx.flags ?? []);
  return ctx[c.field];
};

let lastAddress = {};

const addressOf = (raw) => {
  if (lastAddress.raw !== raw) {
    const ip = canonicalIp(unmapIpv4(raw)) ?? raw.toLowerCase();
    lastAddress = { raw, ip, parsed: parseIp(ip) };
  }
  return lastAddress;
};

export function testCondition(c, ctx) {
  if (c.blind) return false;
  const v = fieldValue(c, ctx);
  switch (c.op) {
    case "exists":
      return v != null && v !== "";
    case "not_exists":
      return v == null || v === "";
    case "is_true":
      return v === true;
    case "is_false":
      return c.strict ? v != null && v !== true : v !== true;
    case "in_list":
      return matchList(c.value, ctx).then(Boolean);
    case "not_in_list":
      return matchList(c.value, ctx).then((found) => !found);
    case "has":
    case "not_has": {
      const flags = v ?? [];
      const found = c.value.endsWith("*")
        ? flags.some((f) => f.startsWith(c.value.slice(0, -1)))
        : flags.includes(c.value);
      return c.op === "has" ? found : !found;
    }
  }
  if (v == null || v === "")
    return (
      !c.strict &&
      (c.op === "neq" || c.op === "not_in" || c.op === "not_contains")
    );
  if (
    ["number", "metric"].includes(fieldSpec(c.field)?.type) ||
    (c.field === "connector_value" && ["gt", "gte", "lt", "lte"].includes(c.op))
  ) {
    const n = Number(v);
    if (c.op === "eq") return n === c.value;
    if (c.op === "neq") return n !== c.value;
    if (c.op === "gt") return n > c.value;
    if (c.op === "gte") return n >= c.value;
    if (c.op === "lt") return n < c.value;
    if (c.op === "lte") return n <= c.value;
    return false;
  }
  const s = String(v);
  if (c.ips) {
    const { ip, parsed } = addressOf(s);
    const found =
      c.ips.has(ip) || (!!parsed && c.cidrs.some((p) => ipInCidr(parsed, p)));
    return c.op === "eq" || c.op === "in" ? found : !found;
  }
  if (c.op === "matches")
    return c.re?.test(s.slice(0, REGEX_INPUT_LIMIT)) ?? false;
  const lower = s.toLowerCase();
  if (c.op === "eq") return lower === String(c.value).toLowerCase();
  if (c.op === "neq") return lower !== String(c.value).toLowerCase();
  if (c.op === "contains") return lower.includes(String(c.value).toLowerCase());
  if (c.op === "not_contains")
    return !lower.includes(String(c.value).toLowerCase());
  if (c.op === "starts_with")
    return lower.startsWith(String(c.value).toLowerCase());
  if (c.op === "in") return c.values.has(lower);
  if (c.op === "not_in") return !c.values.has(lower);
  return false;
}

function groupHits(group, ctx, from = 0) {
  const { match, conditions } = group;
  for (let i = from; i < conditions.length; i++) {
    const ok = testCondition(conditions[i], ctx);
    if (typeof ok !== "boolean")
      return ok.then((found) => {
        if (match === "all" && !found) return false;
        if (match === "any" && found) return true;
        return groupHits(group, ctx, i + 1);
      });
    if (match === "all" && !ok) return false;
    if (match === "any" && ok) return true;
  }
  return match === "all";
}

async function unlessExcused(rule, ctx, stage, hit) {
  if (!(await hit)) return false;
  for (const group of rule.unless) {
    if (stage === "challenge" && !group.requestOnly) continue;
    if (await groupHits(group, ctx)) return false;
  }
  return true;
}

export function ruleHits(rule, ctx, stage) {
  const hit = groupHits(rule, ctx);
  return hit && rule.unless ? unlessExcused(rule, ctx, stage, hit) : hit;
}

export async function evaluateRules(rules, ctx, stage) {
  const out = {
    action: null,
    rule: null,
    flags: [],
    factor: 1,
    matched: [],
    challenge: false,
  };
  for (const rule of rules) {
    if (!rule.enabled || isExpired(rule)) continue;
    if (stage === "challenge" && !rule.requestOnly) continue;
    if ((stage === "account") !== !!rule.accountStage) continue;
    const hit = ruleHits(rule, ctx, stage);
    if (!(typeof hit === "boolean" ? hit : await hit)) continue;
    out.matched.push(rule.id);
    if (rule.action === "flag") {
      out.flags.push(`rule:${rule.id}`);
      continue;
    }
    if (rule.action === "harder") {
      out.factor = Math.max(out.factor, rule.factor || 2);
      continue;
    }
    if (rule.action === "challenge") {
      out.challenge = true;
      continue;
    }
    out.action = rule.action;
    out.rule = rule;
    break;
  }
  return out;
}

export async function migrateLegacyBlocks() {
  const siteKeys = await db.smembers("keys");
  for (const sk of siteKeys) {
    const raw = await hgetall(`blocked:${sk}`);
    const entries = Object.entries(raw);
    if (!entries.length) continue;
    const listId = await ensureKeyBlocklist(sk);
    const now = Date.now();
    const items = [];
    const expired = [];
    for (const [key, val] of entries) {
      const ttl = val === "0" ? 0 : Math.ceil((Number(val) - now) / 1000);
      if (val !== "0" && ttl <= 0) {
        expired.push(key);
        continue;
      }
      const i = key.indexOf(":");
      const [kind, value] =
        i > 0 && ["cidr", "asn", "country"].includes(key.slice(0, i))
          ? legacyEntry(key.slice(0, i), key.slice(i + 1))
          : legacyEntry("ip", key);
      items.push({ kind, value, ttl, key });
    }
    const res = items.length
      ? await addItems(listId, items)
      : { success: true, added: 0, rejected: [] };
    if (!res.success) {
      console.warn(
        `[cap] couldn't move the blocking rules for ${sk} into list ${listId}: ${res.error}. They stay in blocked:${sk}, so nothing was lost.`,
      );
      continue;
    }
    await ensureBlocklistRule(sk);
    const rejected = new Set(res.rejected);
    const kept = items.filter((item) => rejected.has(item.value));
    const moved = items.filter((item) => !rejected.has(item.value));
    const done = [...expired, ...moved.map((item) => item.key)];
    if (!kept.length) await db.del(`blocked:${sk}`);
    else if (done.length) await db.send("HDEL", [`blocked:${sk}`, ...done]);
    console.log(
      `[cap] moved ${moved.length} blocking rules for ${sk} into list ${listId}`,
    );
    if (kept.length)
      console.warn(
        `[cap] ${kept.length} blocking rules for ${sk} aren't valid list entries and stay in blocked:${sk}: ${kept
          .map((item) => item.key)
          .join(", ")}`,
      );
  }
}

export const ensureBlocklistRule = (
  siteKey,
  listId = keyBlocklistId(siteKey),
) =>
  editRules(siteKey, (rules) =>
    rules.some((r) =>
      r.conditions?.some((c) => c.field === "list" && c.value === listId),
    )
      ? rules
      : [
          {
            id: "blocklist",
            name: "Block visitors and IPs on the block list",
            enabled: true,
            match: "all",
            conditions: [{ field: "list", op: "in_list", value: listId }],
            action: "block",
          },
          ...rules,
        ],
  );

export const ensureAccountListRule = (siteKey, { id, name, listId, action }) =>
  editRules(siteKey, (rules) =>
    rules.some(
      (r) =>
        (r.action === action || r.id === id) &&
        r.conditions?.some(
          (c) => c.field === "account_list" && c.value === listId,
        ),
    )
      ? rules
      : [
          {
            id,
            name,
            enabled: true,
            match: "all",
            conditions: [
              { field: "account_list", op: "in_list", value: listId },
            ],
            action,
          },
          ...rules,
        ],
  );
