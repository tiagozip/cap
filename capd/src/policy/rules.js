import { RE2JS } from "re2js";
import { db, hgetall } from "#db";
import { scopeOf } from "../account/scope.js";
import { recordRuleChange } from "../audit.js";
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
import { addRevision, CAP_ACTOR, currentRevision } from "./revisions.js";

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
  visitor: { type: "string", stage: "request", label: "Visitor ID" },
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

const MAX_RULES = 100;
const MAX_CONDITIONS = 12;
const MAX_PATTERN_LENGTH = 200;
const MAX_REGEX_CONDITIONS = 10;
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

const slug = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "rule";

export function validateRules(input) {
  if (!Array.isArray(input)) return { error: "Rules must be an array" };
  if (input.length > MAX_RULES)
    return { error: `At most ${MAX_RULES} rules per key` };
  const ids = new Set();
  const rules = [];
  let regexConditions = 0;
  for (const [i, r] of input.entries()) {
    const name = String(r?.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: `Rule ${i + 1} needs a name` };
    if (!ACTIONS.includes(r.action))
      return { error: `Rule "${name}" has an unknown action` };
    let id = r.id && /^[a-z0-9-]{1,48}$/.test(r.id) ? r.id : slug(name);
    for (let n = 2; ids.has(id); n++) id = `${slug(name)}-${n}`;
    ids.add(id);
    const conditions = Array.isArray(r.conditions) ? r.conditions : [];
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
            regexConditions++;
            if (regexConditions > MAX_REGEX_CONDITIONS)
              return {
                error: `At most ${MAX_REGEX_CONDITIONS} regular expression conditions per key`,
              };
          }
          cond.value = ip;
        }
      }
      clean.push(cond);
    }
    const accountRule = clean.some(
      (c) => fieldSpec(c.field).stage === "account",
    );
    const blind =
      accountRule && clean.find((c) => ACCOUNT_BLIND.includes(c.field));
    if (blind)
      return {
        error: `Rule "${name}" checks an account field, so it runs when your server reports the account, and Cap doesn't know ${fieldSpec(blind.field).label} then. Move that condition to its own rule`,
      };
    if (r.action === "challenge" && !accountRule)
      return {
        error: `Rule "${name}" can only challenge when it checks an account field`,
      };
    if (r.action === "harder" && accountRule)
      return {
        error: `Rule "${name}" checks an account field, which Cap only knows after the puzzle is solved, so it can't make the puzzle harder`,
      };
    const late =
      r.action === "harder" &&
      clean.find((c) => fieldSpec(c.field).stage !== "request");
    if (late)
      return {
        error: `Rule "${name}" checks ${fieldSpec(late.field).label ?? late.field}, which Cap only knows after the puzzle is solved, so it can't make the puzzle harder`,
      };
    const factor = Math.min(10, Math.max(1.5, Number(r.factor) || 2));
    rules.push({
      id,
      name,
      enabled: r.enabled !== false,
      match: r.match === "any" ? "any" : "all",
      conditions: clean,
      action: r.action,
      ...(r.action === "harder" && { factor }),
      ...(r.note && { note: String(r.note).slice(0, 300) }),
    });
  }
  return { rules };
}

const cache = new Map();
const CACHE_TTL = 5_000;

export async function rawRules(siteKey) {
  try {
    return JSON.parse((await db.get(`rules:${siteKey}`)) || "[]");
  } catch {
    return [];
  }
}

export const isAccountRule = (r) =>
  !!r.conditions?.some((c) => fieldSpec(c.field)?.stage === "account");

export async function getRules(siteKey) {
  const hit = cache.get(siteKey);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.compiled;
  const pid = await scopeOf(siteKey);
  const rules =
    pid === siteKey
      ? await rawRules(siteKey)
      : [
          ...(await rawRules(siteKey)).filter((r) => !isAccountRule(r)),
          ...(await rawRules(pid)).filter(isAccountRule),
        ];
  const compiled = compileRules(rules);
  compiled.revision = await currentRevision(siteKey);
  cache.set(siteKey, { compiled, ts: Date.now() });
  return compiled;
}

export function compileRules(rules) {
  const usable = (Array.isArray(rules) ? rules : []).filter((r) =>
    Array.isArray(r?.conditions),
  );
  const compiled = usable.map((r) => {
    const accountStage = r.conditions.some(
      (c) => fieldSpec(c?.field)?.stage === "account",
    );
    return {
      ...r,
      requestOnly: r.conditions.every(
        (c) => fieldSpec(c?.field)?.stage === "request",
      ),
      accountStage,
      conditions: r.conditions.map((c) => {
        const values = [c?.value].flat().map((v) => String(v ?? ""));
        return {
          ...c,
          field: String(c?.field ?? ""),
          ...(r.action === "allow" && { strict: true }),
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
        };
      }),
    };
  });
  compiled.needsVelocity = compiled.some(
    (r) => r.enabled && r.conditions.some((c) => c.field.endsWith("_velocity")),
  );
  compiled.needsSite = compiled.some(
    (r) =>
      r.enabled &&
      !r.accountStage &&
      r.conditions.some((c) => c.field.startsWith("site_")),
  );
  compiled.hasAccountRules = compiled.some((r) => r.enabled && r.accountStage);
  compiled.metricIds = new Set(
    compiled
      .filter((r) => r.enabled)
      .flatMap((r) => r.conditions)
      .filter((c) => METRIC_FIELD.test(c.field))
      .map((c) => c.field.slice(7)),
  );
  return compiled;
}

export async function saveRules(siteKey, rules, by) {
  let previous = [];
  try {
    previous = JSON.parse((await db.get(`rules:${siteKey}`)) || "[]");
  } catch {}
  await db.set(`rules:${siteKey}`, JSON.stringify(rules));
  cache.clear();
  const revision = await addRevision(siteKey, previous, rules, by).catch(
    () => null,
  );
  if (!by)
    recordRuleChange(siteKey, previous, rules, revision, CAP_ACTOR).catch(
      () => {},
    );
  return revision;
}

export async function saveKeyRules(siteKey, rules, by) {
  const pid = await scopeOf(siteKey);
  if (pid === siteKey) return saveRules(siteKey, rules, by);
  const shared = await rawRules(pid);
  const at = shared.findIndex(isAccountRule);
  const rest = shared.filter((r) => !isAccountRule(r));
  const account = rules.filter(isAccountRule);
  const own = rules.filter((r) => !isAccountRule(r));
  const before = JSON.stringify(shared.filter(isAccountRule));
  const [revision] = await Promise.all([
    saveRules(siteKey, own, by),
    before !== JSON.stringify(account) &&
      saveRules(
        pid,
        at < 0
          ? [...rest, ...account]
          : [...rest.slice(0, at), ...account, ...rest.slice(at)],
        by,
      ),
  ]);
  return revision;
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
  if (c.field === "flag") return ctx.flags ?? [];
  return ctx[c.field];
};

export async function testCondition(c, ctx) {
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
      return !!(await matchList(c.value, ctx));
    case "not_in_list":
      return !(await matchList(c.value, ctx));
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
  const lower = s.toLowerCase();
  if (c.ips) {
    const ip = canonicalIp(unmapIpv4(s)) ?? lower;
    const addr = c.cidrs.length ? parseIp(ip) : null;
    const found =
      c.ips.has(ip) || (!!addr && c.cidrs.some((p) => ipInCidr(addr, p)));
    return c.op === "eq" || c.op === "in" ? found : !found;
  }
  if (c.op === "eq") return lower === String(c.value).toLowerCase();
  if (c.op === "neq") return lower !== String(c.value).toLowerCase();
  if (c.op === "contains") return lower.includes(String(c.value).toLowerCase());
  if (c.op === "not_contains")
    return !lower.includes(String(c.value).toLowerCase());
  if (c.op === "starts_with")
    return lower.startsWith(String(c.value).toLowerCase());
  if (c.op === "matches")
    return c.re?.test(s.slice(0, REGEX_INPUT_LIMIT)) ?? false;
  if (c.op === "in" || c.op === "not_in") {
    const found = [c.value]
      .flat()
      .some((x) => String(x).toLowerCase() === lower);
    return c.op === "in" ? found : !found;
  }
  return false;
}

export async function ruleHits(rule, ctx) {
  for (const c of rule.conditions) {
    const ok = await testCondition(c, ctx);
    if (rule.match === "all" && !ok) return false;
    if (rule.match === "any" && ok) return true;
  }
  return rule.match === "all";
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
    if (!rule.enabled) continue;
    if (stage === "challenge" && !rule.requestOnly) continue;
    if ((stage === "account") !== !!rule.accountStage) continue;
    if (!(await ruleHits(rule, ctx))) continue;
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

export async function ensureBlocklistRule(
  siteKey,
  listId = keyBlocklistId(siteKey),
) {
  const rules = await rawRules(siteKey);
  if (
    rules.some((r) =>
      r.conditions?.some((c) => c.field === "list" && c.value === listId),
    )
  )
    return;
  rules.unshift({
    id: "blocklist",
    name: "Block visitors and IPs on the block list",
    enabled: true,
    match: "all",
    conditions: [{ field: "list", op: "in_list", value: listId }],
    action: "block",
  });
  await saveRules(siteKey, rules);
}

export async function ensureAccountListRule(
  siteKey,
  { id, name, listId, action },
) {
  let rules = [];
  try {
    rules = JSON.parse((await db.get(`rules:${siteKey}`)) || "[]");
  } catch {}
  if (
    rules.some(
      (r) =>
        r.action === action &&
        r.conditions?.some(
          (c) => c.field === "account_list" && c.value === listId,
        ),
    )
  )
    return;
  rules.unshift({
    id,
    name,
    enabled: true,
    match: "all",
    conditions: [{ field: "account_list", op: "in_list", value: listId }],
    action,
  });
  await saveRules(siteKey, rules);
}
