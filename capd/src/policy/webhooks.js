import { createHmac, randomBytes } from "node:crypto";
import { db } from "#db";
import { defer, later, runtime } from "#platform";
import { CUSTOM_PREFIX, getCustomSignals } from "../account/custom-signals.js";
import {
  SECOND_FACTORS,
  SEND_EVENTS,
  SENSITIVE_EVENTS,
  splitAction,
} from "../account/policy.js";
import { keysOf, scopeOf, storeOf } from "../account/scope.js";
import { getQueries, keepsEvents, onEvent } from "../events/index.js";
import { signInSettings } from "../people/sign-in-settings.js";
import { openFields, sealFields } from "../secret-box.js";
import { getServerSettings } from "../server-settings.js";
import { isLocalHostname, resolvePublicAddress } from "./address.js";
import { listProject, onListChange } from "./lists.js";
import { UNPROVEN_CALLS } from "./reasons.js";
import { getRules } from "./rules.js";
import { KNOWN_AGENTS, SIGNAL_GROUPS } from "./signals.js";
import { SPLIT_SIGNALS, withSplit } from "./split-signals.js";
import { botOf, firstSighting, HISTORY_DAYS } from "./webhook-bots.js";
import {
  buildRequests,
  cleanServiceConfig,
  formatMessage,
  publicServiceConfig,
  serviceLabel,
  serviceUrls,
  WEBHOOK_SERVICES,
} from "./webhook-services.js";

export const INSTANCE = "@instance";

export const WEBHOOK_TRIGGERS = [
  "all",
  "challenge",
  "solve",
  "siteverify",
  "block",
  "fail",
  "limit",
  "siteverify_fail",
  "flagged",
  "score",
  "agent",
  "bot_new",
  "rule",
  "reason",
  "account_failed",
  "account_challenge",
  "account_stepup",
  "account_attack",
  "account_sensitive",
  "account_sms_fraud",
  "account_send_held",
  "account_proof",
  "entity_blocked",
  "entity_unblocked",
  "entity_challenged",
  "review_done",
  "config_changed",
];

export const ENTITY_TRIGGERS = {
  block: "entity_blocked",
  unblock: "entity_unblocked",
  challenge: "entity_challenged",
};

const ENTITY_CHUNK = 100;

const ACCOUNT_FAIL_REASONS = [
  "bad_password",
  "unknown_account",
  "locked",
  "mfa_failed",
  "other",
];

const ATTACK_FLAGS = new Set([
  "account:site_under_attack",
  "account:site_stuffing",
  "account:network_many_accounts",
  "account:network_unknown_accounts",
  "account:password_spray",
  "account:ip_many_accounts",
]);

const PROOF_FACTORS = [...SECOND_FACTORS, "email"];

const COOLDOWNS = {
  account_attack: ["attack", "cap.account_attack"],
  account_sms_fraud: ["sms_fraud", "cap.account_sms_fraud"],
  account_send_held: ["send_held", "cap.account_send_held"],
};

const COOLDOWN_SECONDS = 900;

export const INSTANCE_TRIGGERS = [
  "login",
  "login_failed",
  "keys",
  "list_items",
  "access",
  "settings",
  "automation",
  "config_changed",
  "update",
  "security",
];

const NOTICE_TRIGGERS = ["update", "security"];
const CHANGE_TRIGGERS = ["keys", "access", "settings"];

export const WEBHOOK_DIGESTS = [0, 60, 300, 900, 3600];

export const WEBHOOK_MIN_COUNTS = [0, 5, 10, 25, 50, 100, 500];

const FILTER_LIMIT = 100;
const FLAG_IDS = new Set([
  ...Object.keys(SPLIT_SIGNALS),
  ...SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id)),
]);
const AGENT_IDS = new Set(KNOWN_AGENTS.map(([id]) => id));

const MAX_WEBHOOKS = 10;
const MAX_HEADERS = 10;
const QUEUE_MAX = 1000;
const RATE_PER_SEC = 50;
const RETRIES = [1_000, 5_000, 30_000];
const CACHE_TTL = 5_000;
const PAUSE_AFTER = 20;
const SEALED_FIELDS = ["secret", "headers", "config"];
const PAUSE_OUTAGE_MS = 10 * 60_000;
const DROP_LOG_MS = 1_000;
const DIGEST_KEEP = 50;
const BOT_CHECKS_PER_HOUR = 60;
const BOT_MESSAGES_PER_HOUR = 10;
const DASHBOARD_URL = "settings:dashboard-url";
const DASHBOARD_TTL = 60_000;
const RESERVED_HEADERS = new Set([
  "host",
  "content-type",
  "content-length",
  "connection",
  "transfer-encoding",
  "user-agent",
  "cap-signature",
  "cap-webhook-id",
]);

const cache = new Map();
const loads = new Map();
const queues = new Map();
const digests = new Map();
const names = new Map();
let dashboard = { url: "", ts: 0 };

const DASHBOARD_PAGE = /\/(?:keys|settings|api|projects|oauth)(?:\/.*)?$/;

const isLocalUrl = (url) => isLocalHostname(new URL(url).hostname);

export async function dashboardUrl() {
  if (Date.now() - dashboard.ts < DASHBOARD_TTL) return dashboard.url;
  const signIn = await signInSettings().catch(() => null);
  const seen = await db.get(DASHBOARD_URL).catch(() => dashboard.url);
  const fixed = signIn?.url;
  const url = !fixed || seen?.startsWith(`${fixed}/`) ? seen : `${fixed}/`;
  dashboard = { url: url || "", ts: Date.now() };
  return dashboard.url;
}

export async function noteDashboard(request) {
  let page;
  try {
    page = new URL(request.headers.get("referer"));
  } catch {
    return;
  }
  if (page.protocol !== "https:" && page.protocol !== "http:") return;
  const root = page.pathname.replace(DASHBOARD_PAGE, "/").replace(/[^/]*$/, "");
  const url = `${page.origin}${root}`;
  const known = await dashboardUrl();
  if (url === known || url.length > 300) return;
  const signIn = await signInSettings();
  if (signIn.url && signIn.url !== page.origin) return;
  if (known && isLocalUrl(url) && !isLocalUrl(known)) return;
  dashboard = { url, ts: Date.now() };
  await db.set(DASHBOARD_URL, url);
}

export const allowPrivate = () => getServerSettings().webhookAllowPrivate;

async function readHooks(scope) {
  try {
    return JSON.parse((await db.get(`webhooks:${scope}`)) || "[]").map((h) =>
      openFields(String(scope), h),
    );
  } catch {
    return [];
  }
}

const writeHooks = (scope, hooks) =>
  hooks.length
    ? db.set(
        `webhooks:${scope}`,
        JSON.stringify(
          hooks.map((h) => sealFields(String(scope), h, SEALED_FIELDS)),
        ),
      )
    : db.del(`webhooks:${scope}`);

export async function splitHooks(siteKey, store) {
  const hooks = await readHooks(siteKey);
  const own = (h) =>
    !Array.isArray(h.keys) || (h.keys.length === 1 && h.keys[0] === siteKey);
  await writeHooks(
    store,
    hooks.filter((h) => !own(h)),
  );
  await writeHooks(siteKey, hooks.filter(own));
}

export async function handHooksTo(siteKey, store) {
  const hooks = [...(await readHooks(siteKey)), ...(await readHooks(store))];
  await writeHooks(
    siteKey,
    hooks.map((h) => ({ ...h, keys: [siteKey] })),
  );
  await writeHooks(store, []);
}

export const forgetHooks = () => {
  cache.clear();
  loads.clear();
};

const forget = (pid) => {
  cache.delete(pid);
  loads.delete(pid);
};

const projectOf = (scope) =>
  scope === INSTANCE ? INSTANCE : scopeOf(String(scope));

export const getWebhooks = async (scope) => hooksIn(await projectOf(scope));

async function loadHooks(pid) {
  if (pid === INSTANCE) return readHooks(pid);
  const store = await storeOf(pid);
  const keys = [store, ...(await keysOf(pid)).filter((k) => k !== store)];
  const stored = await Promise.all(keys.map(readHooks));
  return keys.flatMap((k, i) =>
    stored[i].map((h) =>
      k === store && Array.isArray(h.keys) ? h : { ...h, keys: [k] },
    ),
  );
}

function hooksIn(pid) {
  const hit = cache.get(pid);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.hooks;
  if (loads.has(pid)) return loads.get(pid);
  const load = loadHooks(pid)
    .then((hooks) => {
      if (loads.get(pid) === load) cache.set(pid, { hooks, ts: Date.now() });
      return hooks;
    })
    .finally(() => {
      if (loads.get(pid) === load) loads.delete(pid);
    });
  loads.set(pid, load);
  return load;
}

export const coversKey = (hook, siteKey) =>
  !hook.keys?.length || hook.keys.includes(siteKey);

export async function cleanHookKeys(scope, input, previous = []) {
  if (scope === INSTANCE || !Array.isArray(input) || !input.length) return [];
  const keys = await keysOf(await scopeOf(scope));
  const wanted = [...new Set(input.map(String))];
  const inside = wanted.filter((k) => keys.includes(k));
  if (inside.length) return inside;
  const stored = wanted.filter((k) => previous.includes(k));
  return stored.length ? stored : null;
}

const serviceOf = (hook) => hook.service ?? "generic";

export const publicWebhook = ({
  secret,
  config = {},
  headers,
  sealed,
  enabledBefore,
  ...hook
}) => {
  const service = serviceOf(hook);
  const generic = service === "generic";
  return {
    ...hook,
    service,
    label: generic
      ? hook.url.replace(/^https?:\/\//, "")
      : serviceLabel(service, config),
    ...(generic
      ? {
          secretHint: secret ? `${secret.slice(0, 8)}…` : null,
          headers: (headers ?? []).map(({ name }) => ({ name, value: "" })),
        }
      : publicServiceConfig(service, config)),
    digest: hook.digest ?? 0,
  };
};

export function cleanHeaders(input, previous = []) {
  const out = [];
  for (const h of Array.isArray(input) ? input : []) {
    const name = String(h?.name ?? "").trim();
    let value = String(h?.value ?? "").trim();
    if (!name && !value) continue;
    if (!/^[A-Za-z0-9-]{1,64}$/.test(name))
      return { error: `"${name.slice(0, 30)}" isn't a valid header name` };
    if (RESERVED_HEADERS.has(name.toLowerCase()))
      return { error: `Cap sets the ${name} header itself` };
    if (!value)
      value =
        previous.find((p) => p.name.toLowerCase() === name.toLowerCase())
          ?.value ?? "";
    if (!value) return { error: `Enter a value for the ${name} header` };
    if (value.length > 1000 || /[\r\n]/.test(value))
      return { error: `The ${name} header value isn't allowed` };
    if (out.some((o) => o.name.toLowerCase() === name.toLowerCase()))
      return { error: `The ${name} header is listed twice` };
    out.push({ name, value });
  }
  if (out.length > MAX_HEADERS)
    return { error: `Add at most ${MAX_HEADERS} headers` };
  return { headers: out };
}

function checkUrl(raw, label = "URL") {
  let url;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    return { error: `Enter a valid ${label}` };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { error: "Webhooks must use http or https" };
  if (url.username || url.password)
    return { error: "Put credentials in the webhook secret, not the URL" };
  if (!allowPrivate() && isLocalHostname(url.hostname))
    return { error: "Webhooks can't point at private or local addresses" };
  return { url };
}

function cleanList(raw, test, label) {
  if (raw == null) return { list: [] };
  if (!Array.isArray(raw)) return { error: `Pick the ${label} as a list` };
  const list = [...new Set(raw.map((v) => String(v ?? "").trim()))].filter(
    Boolean,
  );
  if (list.length > FILTER_LIMIT)
    return { error: `Pick at most ${FILTER_LIMIT} ${label}` };
  const bad = list.find((v) => !test(v));
  if (bad) return { error: `"${bad.slice(0, 40)}" isn't one of the ${label}` };
  return { list };
}

function cleanFilters(input, triggers) {
  const spec = {
    rules: ["rule", "rules", (v) => /^[\w-]{1,64}$/.test(v)],
    reasons: ["reason", "reasons", (v) => /^[\w:.-]{1,80}$/.test(v)],
    flags: ["flagged", "risk flags", (v) => FLAG_IDS.has(v)],
    agents: [
      "agent",
      "AI agents",
      (v) => AGENT_IDS.has(v) || /^[a-z0-9][a-z0-9-]{0,63}$/.test(v),
    ],
    accountReasons: [
      "account_failed",
      "failure reasons",
      (v) => ACCOUNT_FAIL_REASONS.includes(v),
    ],
    sensitiveEvents: [
      "account_sensitive",
      "sensitive changes",
      (v) => SENSITIVE_EVENTS.includes(v),
    ],
    proofFactors: [
      "account_proof",
      "factors",
      (v) => PROOF_FACTORS.includes(v),
    ],
  };
  const filters = {};
  for (const [key, [trigger, label, test]] of Object.entries(spec)) {
    if (!triggers.includes(trigger)) continue;
    const { list, error } = cleanList(input?.[key], test, label);
    if (error) return { error, field: key };
    if (list.length) filters[key] = list;
  }
  if (triggers.includes("score")) {
    const score = Number(input?.score ?? 0.75);
    if (!Number.isFinite(score) || score < 0.05 || score > 1)
      return { error: "Pick a risk score between 0.05 and 1", field: "score" };
    filters.score = Math.round(score * 100) / 100;
  }
  if (triggers.includes("account_sensitive") && input?.sensitiveChallenged)
    filters.sensitiveChallenged = true;
  const countries = cleanList(
    input?.countries?.map?.((c) => String(c).toUpperCase()) ?? input?.countries,
    (v) => /^[A-Z]{2}$/.test(v),
    "countries",
  );
  if (countries.error) return { error: countries.error, field: "countries" };
  if (countries.list.length) {
    filters.countries = countries.list;
    filters.exceptCountries = input?.exceptCountries === true;
  }
  return { filters };
}

export function validateWebhook(input, current, scope) {
  const instance = scope === INSTANCE;
  const allowed = instance ? INSTANCE_TRIGGERS : WEBHOOK_TRIGGERS;
  const service = String(input?.service ?? current?.service ?? "generic");
  if (!WEBHOOK_SERVICES[service]) return { error: "Pick a service" };
  const triggers = (Array.isArray(input.triggers) ? input.triggers : []).filter(
    (t) => allowed.includes(t),
  );
  if (!triggers.length) return { error: "Pick at least one trigger" };
  if (
    triggers.includes("bot_new") &&
    !current?.triggers.includes("bot_new") &&
    !keepsEvents()
  )
    return {
      error:
        "Cap needs stored events to tell which signal clusters are new, and this server doesn't keep any.",
      field: "triggers",
    };
  const digest = instance ? 0 : Number(input.digest ?? current?.digest ?? 0);
  if (digest && runtime === "cloudflare-workers")
    return {
      error:
        "Summaries need a long-running server, so on Cloudflare Workers a webhook can only send each event.",
      field: "digest",
    };
  if (
    digest &&
    !(Number.isInteger(digest) && digest >= 60 && digest <= 604_800)
  )
    return { error: "Pick how often to send" };
  const min = digest ? Number(input.min ?? current?.min ?? 0) : 0;
  if (!WEBHOOK_MIN_COUNTS.includes(min))
    return { error: "Pick how many events a summary needs", field: "min" };
  const cleaned = instance
    ? { filters: {} }
    : cleanFilters(input.filters ?? current?.filters, triggers);
  if (cleaned.error) return cleaned;
  const hook = {
    service,
    triggers: [...new Set(triggers)],
    enabled: input.enabled !== false,
    name: String(input.name ?? "")
      .trim()
      .slice(0, 60),
    digest,
    min,
    filters: cleaned.filters,
  };
  const same = current && serviceOf(current) === service;
  if (service === "generic") {
    const { url, error } = checkUrl(input.url);
    if (error) return { error, field: "url" };
    const kept =
      same && current.url && new URL(current.url).origin === url.origin
        ? current.headers
        : [];
    const headers = cleanHeaders(input.headers ?? kept, kept);
    if (headers.error) return { error: headers.error, field: "headers" };
    return { hook: { ...hook, url: url.toString(), headers: headers.headers } };
  }
  const merged = same
    ? {
        ...publicServiceConfig(service, current.config).config,
        ...input.config,
      }
    : input.config;
  const origins = (c) =>
    serviceUrls(service, c)
      .map((raw) => {
        try {
          return new URL(raw).origin;
        } catch {
          return "";
        }
      })
      .sort()
      .join(" ");
  let checked = cleanServiceConfig(service, merged, same ? current.config : {});
  if (
    same &&
    !checked.error &&
    origins(checked.config) !== origins(current.config)
  )
    checked = cleanServiceConfig(service, merged, {});
  const { config, error, field } = checked;
  if (error) return { error, field };
  for (const raw of serviceUrls(service, config)) {
    const checked = checkUrl(raw);
    if (checked.error) return { error: checked.error, field: "config" };
  }
  return { hook: { ...hook, url: "", config } };
}

export async function saveWebhooks(scope, hooks) {
  const pid = await projectOf(scope);
  const store = pid === INSTANCE ? pid : await storeOf(pid);
  const previous = await hooksIn(pid);
  if (hooks.length > MAX_WEBHOOKS && hooks.length > previous.length)
    return false;
  await writeHooks(store, hooks);
  if (pid !== INSTANCE)
    for (const k of await keysOf(pid))
      if (k !== store) await db.del(`webhooks:${k}`);
  forget(pid);
  for (const old of previous) {
    const next = hooks.find((h) => h.id === old.id);
    if (!next) {
      queues.delete(old.id);
      digests.delete(old.id);
    } else if (queues.has(old.id)) queues.get(old.id).hook = next;
  }
  return true;
}

export const newWebhookSecret = () =>
  `whsec_${randomBytes(24).toString("base64url")}`;
export const newWebhookId = () => `wh_${randomBytes(6).toString("hex")}`;

const isAccount = (event) => event.type === "account" && !!event.action;

function hit(hook, event, t) {
  if (event.type === "siteverify" && UNPROVEN_CALLS.has(event.reason))
    return false;
  const f = hook.filters ?? {};
  const any = (list, v) => !list?.length || list.includes(v);
  if (t === "all") return true;
  if (t === "challenge") return event.type === "challenge";
  if (t === "solve") return event.type === "redeem" && event.outcome === "pass";
  if (t === "siteverify") return event.type === "siteverify";
  if (t === "siteverify_fail")
    return event.type === "siteverify" && event.outcome !== "pass";
  if (t === "block") return event.outcome === "block";
  if (t === "fail") return event.outcome === "fail";
  if (t === "limit") return event.outcome === "limit";
  if (t === "score")
    return typeof event.score === "number" && event.score >= (f.score ?? 0.75);
  if (t === "reason")
    return (
      !!event.reason && (!f.reasons?.length || f.reasons.includes(event.reason))
    );
  if (t === "flagged")
    return (
      event.type === "redeem" &&
      event.outcome === "pass" &&
      event.flags?.length > 0 &&
      (!f.flags?.length ||
        withSplit(event.flags).some((x) => f.flags.includes(x)))
    );
  if (t === "agent") return !!event.agent && any(f.agents, event.agent);
  if (t === "rule") return !!event.rule && any(f.rules, event.rule);
  if (!isAccount(event)) return false;
  const { event: name, step, detail: reason } = splitAction(event.action);
  const held =
    event.outcome === "challenge" ||
    !!event.flags?.some((x) => x.startsWith("account_observe:"));
  if (t === "account_failed")
    return step === "failed" && any(f.accountReasons, reason || "other");
  if (t === "account_challenge") return step === "attempt" && held;
  if (t === "account_stepup") return step === "stepup";
  if (t === "account_attack")
    return (
      step === "attempt" && !!event.flags?.some((x) => ATTACK_FLAGS.has(x))
    );
  if (t === "account_sensitive")
    return (
      step === "attempt" &&
      SENSITIVE_EVENTS.includes(name) &&
      any(f.sensitiveEvents, name) &&
      (!f.sensitiveChallenged || held)
    );
  if (t === "account_sms_fraud")
    return !!event.flags?.includes("account:sms_toll_fraud");
  if (t === "account_send_held")
    return step === "attempt" && SEND_EVENTS.includes(name) && held;
  if (t === "account_proof")
    return (
      (step === "trusted" || !!event.flags?.includes("account:proof")) &&
      (!f.proofFactors?.length ||
        !!event.flags?.some(
          (x) => x.startsWith("factor:") && f.proofFactors.includes(x.slice(7)),
        ))
    );
  return false;
}

const fromWanted = ({ filters }, event) =>
  !filters?.countries?.length ||
  filters.countries.includes(event.country) !== !!filters.exceptCountries;

export function matchedTriggers(hook, event) {
  if (!hook.enabled) return [];
  if (!fromWanted(hook, event)) return [];
  const covered = !event.site_key || coversKey(hook, event.site_key);
  return hook.triggers.filter(
    (t) => (covered || t.startsWith("account_")) && hit(hook, event, t),
  );
}

export const matches = (hook, event) => matchedTriggers(hook, event).length > 0;

const cooldownOpen = async (hook, siteKey, name) =>
  (await db
    .send("SET", [
      `webhook:${hook.id}:${name}:${await scopeOf(siteKey)}`,
      "1",
      "EX",
      String(COOLDOWN_SECONDS),
      "NX",
    ])
    .catch(() => null)) === "OK";

const accountLabel = async (siteKey, account) =>
  account
    ? db.get(`acl:${await scopeOf(siteKey)}:${account}`).catch(() => null)
    : null;

export function sign(secret, timestamp, body) {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
}

const failureText = (status) =>
  status ? `Couldn't reach the URL (HTTP ${status})` : "Couldn't reach the URL";

async function logDelivery(hookId, entry) {
  const key = `webhook:${hookId}:log`;
  await db.send("LPUSH", [key, JSON.stringify(entry)]);
  await db.send("LTRIM", [key, "0", "49"]);
  await db.send("EXPIRE", [key, String(7 * 86400)]);
}

export async function deliveryLog(hookId) {
  const rows =
    (await db.send("LRANGE", [`webhook:${hookId}:log`, "0", "49"])) ?? [];
  return rows.map((r) => {
    const entry = JSON.parse(r);
    return {
      ...entry,
      error: entry.ok
        ? null
        : entry.dropped
          ? `Skipped ${entry.dropped.toLocaleString("en")} ${entry.dropped === 1 ? "delivery" : "deliveries"} because the queue was full`
          : failureText(entry.status),
    };
  });
}

export async function pinnedFetch(rawUrl, init) {
  const url = new URL(rawUrl);
  if (allowPrivate()) return fetch(url, init);
  const signal = init?.signal;
  signal?.throwIfAborted();
  let stop;
  const address = await Promise.race([
    resolvePublicAddress(url.hostname),
    new Promise((_, reject) => {
      stop = () => reject(signal.reason);
      signal?.addEventListener("abort", stop, { once: true });
    }),
  ]).finally(() => signal?.removeEventListener("abort", stop));
  if (!address) throw new Error("blocked");
  if (address.unresolved) return fetch(url, init);
  const target = new URL(url);
  target.hostname =
    address.family === 6 ? `[${address.address}]` : address.address;
  const named = target.hostname !== url.hostname;
  return fetch(target, {
    ...init,
    headers: { ...init.headers, host: url.host },
    ...(named &&
      url.protocol === "https:" && {
        tls: { serverName: url.hostname.replace(/^\[|\]$/g, "") },
      }),
  });
}

async function send(url, init) {
  let status = 0;
  try {
    const res = await pinnedFetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
      ...init,
      headers: { "user-agent": "Cap-Webhooks/1", ...init.headers },
    });
    status = res.status;
    await res.body?.cancel();
  } catch {}
  return status;
}

async function keyContext(siteKey) {
  if (!siteKey) return {};
  const hit = names.get(siteKey);
  if (hit && Date.now() - hit.ts < 60_000) return hit.context;
  const [keyName, rules, signals] = await Promise.all([
    db.hget(`key:${siteKey}`, "name").catch(() => ""),
    getRules(siteKey).catch(() => []),
    scopeOf(siteKey)
      .then(getCustomSignals)
      .catch(() => []),
  ]);
  const context = {
    keyName: keyName || "",
    ruleNames: Object.fromEntries([
      ...rules.filter((r) => r.name).map((r) => [r.id, r.name]),
      ...signals.map((s) => [`${CUSTOM_PREFIX}${s.id}`, s.name]),
    ]),
  };
  names.set(siteKey, { context, ts: Date.now() });
  return context;
}

async function sendEmails(hook, payload) {
  const [{ sendMail }, context, url] = await Promise.all([
    import("../mail/index.js"),
    keyContext(payload.site_key),
    dashboardUrl(),
  ]);
  const message = formatMessage(payload, { ...context, dashboard: url });
  for (const mail of WEBHOOK_SERVICES.email.mails(hook.config, message))
    await sendMail(mail);
  return 200;
}

async function requestsFor(hook, payload) {
  const service = serviceOf(hook);
  if (service === "generic") {
    const body = JSON.stringify(payload);
    const t = Math.floor(Date.now() / 1000);
    return [
      {
        url: hook.url,
        method: "POST",
        body,
        headers: {
          ...Object.fromEntries(
            (hook.headers ?? []).map((h) => [h.name, h.value]),
          ),
          "content-type": "application/json",
          "cap-webhook-id": hook.id,
          "cap-signature": `t=${t},v1=${sign(hook.secret, t, body)}`,
        },
      },
    ];
  }
  const [context, url] = await Promise.all([
    keyContext(payload.site_key),
    dashboardUrl(),
  ]);
  const message = formatMessage(payload, { ...context, dashboard: url });
  return buildRequests(service, hook.config, message);
}

export async function deliver(hook, payload, attempt = 0) {
  const started = Date.now();
  let status = 0;
  try {
    if (serviceOf(hook) === "email") status = await sendEmails(hook, payload);
    else
      for (const { url, ...init } of await requestsFor(hook, payload)) {
        status = await send(url, init);
        if (status < 200 || status >= 300) break;
      }
  } catch (e) {
    if (serviceOf(hook) === "email")
      console.warn(`[cap] Couldn't send an alert by email: ${e.message}`);
    status = 0;
  }
  const ok = status >= 200 && status < 300;
  await logDelivery(hook.id, {
    at: started,
    ms: Date.now() - started,
    status,
    ok,
    attempt,
    event: payload.event?.id ?? null,
    count: payload.count ?? undefined,
    kind: payload.type,
  }).catch(() => {});
  return {
    ok,
    status,
    error: ok
      ? null
      : serviceOf(hook) === "email"
        ? "Couldn't send the email. The reason is in Cap's log."
        : failureText(status),
  };
}

export async function settle(hook, payload, ok, status) {
  const key = `webhook:${hook.id}:fails`;
  const since = `webhook:${hook.id}:failing`;
  if (ok) {
    await db.del(key, since).catch(() => {});
    return;
  }
  if (status === 429) return;
  const fails = Number(await db.send("INCR", [key]).catch(() => 0));
  await db.send("EXPIRE", [key, String(86400)]).catch(() => {});
  await db
    .send("SET", [since, String(Date.now()), "NX", "EX", "86400"])
    .catch(() => {});
  if (fails < PAUSE_AFTER) return;
  if (status === 0 || status >= 500) {
    const first = Number(await db.get(since).catch(() => 0)) || Date.now();
    if (Date.now() - first < PAUSE_OUTAGE_MS) return;
  }
  await db.del(key, since).catch(() => {});
  const siteKey = hook.siteKey ?? payload.site_key;
  forget(await projectOf(siteKey));
  const hooks = await getWebhooks(siteKey);
  if (!hooks.some((h) => h.id === hook.id && h.enabled)) return;
  await saveWebhooks(
    siteKey,
    hooks.map((h) =>
      h.id === hook.id
        ? { ...h, enabled: false, paused: { at: Date.now(), fails } }
        : h,
    ),
  );
}

function queueFor(hook) {
  let q = queues.get(hook.id);
  if (!q) {
    q = { hook, items: [], running: 0, window: 0, sent: 0, dropped: 0 };
    queues.set(hook.id, q);
  }
  q.hook = hook;
  return q;
}

function retry(hook, payload, attempt) {
  later(() => {
    getWebhooks(hook.siteKey ?? payload.site_key)
      .then((hooks) => {
        const current = hooks.find((h) => h.id === hook.id);
        if (!current?.enabled || current.url !== hook.url) return;
        const next = queueFor({ ...current, siteKey: hook.siteKey });
        next.items.push({ payload, attempt: attempt + 1 });
        pump(next);
      })
      .catch(() => {});
  }, RETRIES[attempt]);
}

function pump(q) {
  while (q.running < 4 && q.items.length) {
    if (queues.get(q.hook.id) !== q) {
      q.items.length = 0;
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    if (q.window !== now) {
      q.window = now;
      q.sent = 0;
    }
    if (q.sent >= RATE_PER_SEC) {
      later(() => pump(q), 1000 - (Date.now() % 1000));
      return;
    }
    q.sent++;
    const { payload, attempt } = q.items.shift();
    const hook = q.hook;
    q.running++;
    const delivery = deliver(hook, payload, attempt)
      .then(({ ok, status }) => {
        const retryable =
          !ok && (status === 0 || status === 429 || status >= 500);
        if (retryable && attempt < RETRIES.length)
          retry(hook, payload, attempt);
        else return settle(hook, payload, ok, status);
      })
      .catch((e) => console.error("[cap] webhook delivery failed:", e))
      .finally(() => {
        q.running--;
        pump(q);
      });
    defer(delivery);
  }
}

export async function notifyInstance(event) {
  const hooks = await getWebhooks(INSTANCE).catch(() => []);
  const payload = { type: "cap.instance", at: Date.now(), ...event };
  const automated = event.actor && event.actor.type !== "dashboard";
  let sent = 0;
  for (const hook of hooks) {
    if (!hook.enabled) continue;
    const wants =
      hook.triggers.includes(event.trigger) ||
      (automated &&
        hook.triggers.includes("automation") &&
        CHANGE_TRIGGERS.includes(event.trigger));
    if (!wants) continue;
    enqueue({ ...hook, siteKey: INSTANCE }, payload);
    sent++;
  }
  return sent;
}

export function enqueue(hook, payload) {
  const q = queueFor(hook);
  if (
    q.items.length >= (payload.type === "cap.event" ? QUEUE_MAX : QUEUE_MAX * 2)
  ) {
    q.dropped++;
    if (q.logging) return;
    q.logging = true;
    later(() => {
      const dropped = q.dropped;
      q.dropped = 0;
      q.logging = false;
      logDelivery(hook.id, {
        at: Date.now(),
        ms: 0,
        status: 0,
        ok: false,
        attempt: 0,
        event: null,
        dropped,
        kind: payload.type,
      }).catch(() => {});
    }, DROP_LOG_MS);
    return;
  }
  q.items.push({ payload, attempt: 0 });
  pump(q);
}

const slim = (e) => ({
  id: e.id,
  ts: e.ts,
  type: e.type,
  outcome: e.outcome,
  reason: e.reason,
  rule: e.rule,
  agent: e.agent,
  flags: e.flags,
  ip: e.ip,
  country: e.country,
  city: e.city,
  asn_org: e.asn_org,
  origin: e.origin,
  account: e.account,
  account_label: e.account_label,
  action: e.action,
});

function collect(hook, event) {
  let d = digests.get(hook.id);
  if (!d) {
    d = { from: Date.now(), count: 0, events: [], keys: new Set() };
    digests.set(hook.id, d);
    later(() => {
      if (digests.get(hook.id) !== d) return;
      digests.delete(hook.id);
      getWebhooks(event.site_key)
        .then((hooks) => {
          const current = hooks.find((h) => h.id === hook.id);
          if (!current?.enabled || d.count < (current.min ?? 0)) return;
          enqueue(current, {
            type: "cap.digest",
            site_key: event.site_key,
            from: d.from,
            to: Date.now(),
            count: d.count,
            events: d.events,
            ...(d.keys.size > 1 && { site_keys: [...d.keys] }),
          });
        })
        .catch(() => {});
    }, hook.digest * 1000);
  }
  d.count++;
  d.keys.add(event.site_key);
  if (d.events.length < DIGEST_KEEP) d.events.push(slim(event));
}

export async function resendEvent(scope, hook, eventId) {
  for (const siteKey of await keysOf(await scopeOf(scope))) {
    const event = await getQueries()
      ?.get(siteKey, eventId)
      .catch(() => null);
    if (event)
      return deliver(hook, { type: "cap.event", site_key: siteKey, event });
  }
  return null;
}

const ACCOUNT_SAMPLES = {
  account_sensitive: {
    action: "email_change:attempt",
    reason: "sensitive_unproven",
    flags: ["account:sensitive_unproven"],
  },
  account_sms_fraud: {
    action: "otp_request:stepup_refused",
    outcome: "block",
    reason: "sms_toll_fraud",
    flags: ["account:sms_toll_fraud", "factor:sms"],
  },
  account_send_held: {
    action: "magic_link_request:attempt",
    reason: "account_many_sends",
    flags: ["account:account_many_sends", "method:magic_link"],
  },
  account_proof: {
    action: "login:succeeded",
    outcome: "pass",
    reason: "",
    flags: ["method:password", "factor:totp", "account:proof"],
  },
};

const sampleBot = (siteKey) => {
  const event = {
    id: "test",
    ts: Date.now(),
    site_key: siteKey,
    type: "redeem",
    outcome: "block",
    reason: "instr_automated_browser",
    ip: "203.0.113.7",
    country: "US",
    asn_org: "Example Hosting",
    flags: ["webdriver_true", "headless_token"],
  };
  return {
    type: "cap.bot_new",
    test: true,
    site_key: siteKey,
    bot: botOf(event),
    checked_days: HISTORY_DAYS,
    event,
  };
};

export function testPayload(siteKey, hook) {
  if (hook.triggers.every((t) => t === "bot_new")) return sampleBot(siteKey);
  if (hook.triggers.every((t) => t === "review_done"))
    return {
      type: "cap.review",
      test: true,
      site_key: siteKey,
      run: {
        at: Date.now(),
        ms: 21_000,
        trigger: "schedule",
        looked: 2,
        block: 1,
        challenge: 0,
        allow: 1,
        unsure: 0,
        applied: 0,
        left: 0,
        input: 3_100,
        output: 240,
        error: null,
        sample: [
          {
            account: "0123456789abcdef",
            label: "test@example.com",
            decision: "block",
            reason: "12 signups from one device in an hour",
            applied: false,
          },
        ],
      },
    };
  if (hook.triggers.every((t) => t === "config_changed"))
    return {
      type: "cap.config_changed",
      test: true,
      at: Date.now(),
      summary: "Dashboard changed 2 rules",
      change: {
        kind: "rules",
        summary: "changed 2 rules",
        count: 2,
        actor: { type: "dashboard", name: "Dashboard" },
        ...(siteKey !== INSTANCE && { siteKey }),
      },
    };
  if (
    siteKey === INSTANCE &&
    !hook.triggers.every((t) => NOTICE_TRIGGERS.includes(t))
  )
    return {
      type: "cap.instance",
      test: true,
      at: Date.now(),
      trigger: "login",
      summary: "Someone signed in to the dashboard",
      actor: { type: "dashboard", name: "Admin key" },
      ip: "198.51.100.7",
      ua: "Firefox 133 on macOS",
    };
  if (hook.triggers.every((t) => NOTICE_TRIGGERS.includes(t)))
    return {
      type: hook.triggers.includes("security") ? "cap.security" : "cap.update",
      test: true,
      current: "4.0.0",
      latest: {
        version: "4.0.1",
        url: "https://github.com/tiagozip/cap/releases",
      },
      advisories: hook.triggers.includes("security")
        ? [
            {
              id: "test",
              summary: "This is a test advisory.",
              severity: "high",
              url: "https://github.com/tiagozip/cap/security/advisories",
              fixedIn: "4.0.1",
            },
          ]
        : [],
    };
  if (hook.triggers.every((t) => t.startsWith("entity_"))) {
    const trigger = hook.triggers[0];
    const action = Object.keys(ENTITY_TRIGGERS).find(
      (a) => ENTITY_TRIGGERS[a] === trigger,
    );
    return {
      type: "cap.entity",
      test: true,
      site_key: siteKey,
      trigger,
      at: Date.now(),
      entities: [
        {
          siteKey,
          action,
          kind: "user",
          value: "0123456789abcdef",
          label: "test@example.com",
          expiresAt: null,
          note: "Test entry",
          by: "dashboard",
        },
      ],
    };
  }
  if (hook.triggers.every((t) => t.startsWith("account_")))
    return {
      type: "cap.test",
      site_key: siteKey,
      event: {
        id: "test",
        ts: Date.now(),
        site_key: siteKey,
        type: "account",
        outcome: "challenge",
        action: "login:failed:bad_password",
        reason: "bad_password",
        account: "0123456789abcdef",
        account_label: "Test account",
        ip: "203.0.113.7",
        country: "US",
        asn_org: "Example Hosting",
        flags: ["account:account_many_failures"],
        ...ACCOUNT_SAMPLES[hook.triggers.find((t) => ACCOUNT_SAMPLES[t])],
      },
    };
  return {
    type: "cap.test",
    site_key: siteKey,
    event: {
      id: "test",
      ts: Date.now(),
      site_key: siteKey,
      type: "redeem",
      outcome: "block",
      reason: "rule:test",
      flags: ["bh_linear_path"],
    },
  };
}

export async function notifyUpdates({ current, latest, advisories }) {
  if (!latest && !advisories?.length) return 0;
  let sent = 0;
  for (const hook of await getWebhooks(INSTANCE)) {
    if (!hook.enabled) continue;
    const target = { ...hook, siteKey: INSTANCE };
    if (advisories?.length && hook.triggers.includes("security"))
      enqueue(target, { type: "cap.security", current, latest, advisories });
    else if (latest && hook.triggers.includes("update"))
      enqueue(target, { type: "cap.update", current, latest });
    else continue;
    sent++;
  }
  return sent;
}

const LIST_ITEMS_SHOWN = 20;

const actorLabel = (a) =>
  !a
    ? "Cap"
    : a.type === "mcp"
      ? `MCP app ${a.name || ""}`.trim()
      : a.type === "api"
        ? `API key ${a.name || a.id || ""}`.trim()
        : a.type === "feed"
          ? `Ban feed ${a.name || ""}`.trim()
          : a.type === "sync"
            ? "Your site's sync"
            : a.name || "Dashboard";

export async function notifyConfigChange(entry) {
  const home = entry.siteKey ?? (entry.kind === "rules" ? entry.project : null);
  const targets = [INSTANCE, ...(home ? [home] : [])];
  const payload = {
    type: "cap.config_changed",
    at: entry.at,
    summary: `${actorLabel(entry.actor)} ${entry.summary}`,
    change: entry,
  };
  let sent = 0;
  for (const scope of targets) {
    const hooks = await getWebhooks(scope).catch(() => []);
    for (const hook of hooks) {
      if (!hook.enabled || !hook.triggers.includes("config_changed")) continue;
      if (entry.siteKey && scope !== INSTANCE && !coversKey(hook, scope))
        continue;
      enqueue({ ...hook, siteKey: scope }, payload);
      sent++;
    }
  }
  return sent;
}

export async function notifyListChange({ id, action, items }) {
  const name = (await db.hget(`list:${id}`, "name").catch(() => "")) || id;
  const n = items.length;
  const what = `${n} ${n === 1 ? "entry" : "entries"}`;
  const project = await listProject(id).catch(() => null);
  const [siteKey] = project ? await keysOf(project).catch(() => []) : [];
  return notifyInstance({
    trigger: "list_items",
    action,
    summary:
      action === "created"
        ? `Added ${what} to the list "${name}"`
        : `Removed ${what} from the list "${name}"`,
    list: { id, name, project, siteKey },
    items: items.slice(0, LIST_ITEMS_SHOWN),
    count: n,
  });
}

export async function notifyEntities(siteKey, changes) {
  const wanted = changes.filter(
    (c) => c.by !== "sync" && ENTITY_TRIGGERS[c.action],
  );
  if (!wanted.length) return 0;
  const hooks = (await getWebhooks(siteKey).catch(() => [])).filter(
    (h) => h.enabled,
  );
  let sent = 0;
  for (const [action, trigger] of Object.entries(ENTITY_TRIGGERS)) {
    const rows = wanted
      .filter((c) => c.action === action)
      .map((c) => ({ siteKey, ...c }));
    if (!rows.length) continue;
    for (const hook of hooks.filter((h) => h.triggers.includes(trigger))) {
      for (let i = 0; i < rows.length; i += ENTITY_CHUNK) {
        enqueue(hook, {
          type: "cap.entity",
          site_key: siteKey,
          trigger,
          at: Date.now(),
          entities: rows.slice(i, i + ENTITY_CHUNK),
        });
        sent++;
      }
    }
  }
  return sent;
}

export async function notifyReview(project, run) {
  const keys = await keysOf(project);
  let sent = 0;
  for (const hook of await getWebhooks(keys[0])) {
    const siteKey = keys.find((k) => coversKey(hook, k));
    if (!hook.enabled || !siteKey || !hook.triggers.includes("review_done"))
      continue;
    enqueue(hook, { type: "cap.review", site_key: siteKey, run });
    sent++;
  }
  return sent;
}

async function underLimit(name, siteKey, max) {
  const key = `webhooks:${name}:${siteKey}:${Math.floor(Date.now() / 3_600_000)}`;
  const n = Number(await db.send("INCR", [key]));
  if (n === 1) await db.send("EXPIRE", [key, "3600"]);
  return n <= max;
}

export async function announceBot(event, hooks) {
  const wanted = hooks.filter(
    (h) =>
      h.enabled &&
      h.triggers.includes("bot_new") &&
      coversKey(h, event.site_key) &&
      fromWanted(h, event),
  );
  const bot = wanted.length ? botOf(event) : null;
  if (!bot || !keepsEvents()) return 0;
  const { site_key: siteKey } = event;
  const seen = `webhooks:bot:${siteKey}:${bot.id}`;
  if (await db.get(seen)) return 0;
  if (!(await underLimit("bot-checks", siteKey, BOT_CHECKS_PER_HOUR))) return 0;
  const claimed = await db.send("SET", [
    seen,
    "1",
    "EX",
    String(HISTORY_DAYS * 86_400),
    "NX",
  ]);
  if (claimed !== "OK") return 0;
  const payload = await firstSighting(event, bot).catch(async () => {
    await db.del(seen);
    return null;
  });
  if (!payload) return 0;
  if (!(await underLimit("bot-messages", siteKey, BOT_MESSAGES_PER_HOUR)))
    return 0;
  for (const hook of wanted) enqueue(hook, payload);
  return wanted.length;
}

let started = false;

export function startWebhooks() {
  if (started) return;
  started = true;
  onListChange((change) => {
    defer(notifyListChange(change).catch(() => {}));
  });
  onEvent((event) => {
    if (event.type === "gate") return;
    const queued = getWebhooks(event.site_key)
      .then(async (hooks) => {
        if (!hooks.length) return;
        await announceBot(event, hooks).catch(() => {});
        const wanted = hooks
          .map((hook) => [hook, matchedTriggers(hook, event)])
          .filter(([, hits]) => hits.length);
        if (!wanted.length) return;
        const label = isAccount(event)
          ? await accountLabel(event.site_key, event.account)
          : null;
        const full = label ? { ...event, account_label: label } : event;
        for (const [hook, hits] of wanted) {
          const cooled = hits.every((t) => COOLDOWNS[t])
            ? COOLDOWNS[hits[0]]
            : null;
          if (cooled && !(await cooldownOpen(hook, event.site_key, cooled[0])))
            continue;
          if (hook.digest && !cooled) collect(hook, full);
          else
            enqueue(hook, {
              type: cooled?.[1] ?? "cap.event",
              site_key: event.site_key,
              event: full,
            });
        }
      })
      .catch(() => {});
    defer(queued);
  });
}
