import {
  ACTIONS,
  ENTRY_KINDS,
  INSTANCE_TRIGGERS,
  METRIC_PRESETS,
  OPS,
  RULE_FIELDS,
  risk,
  WEBHOOK_TRIGGERS,
} from "virtual:cap-demo-server";
import { botName } from "../../../capd/src/policy/bots.js";
import { ipInCidr, isIp, parseCidr } from "../../../capd/src/policy/ip.js";
import { levelConfig } from "../../../capd/src/policy/levels.js";
import {
  listOf,
  orderRules,
  ruleConditions,
} from "../../../capd/src/policy/rule-order.js";
import {
  cleanAgentActions,
  cleanBypass,
  cleanIgnore,
  cleanSignalActions,
  DEFAULT_OFF_SIGNALS,
  KNOWN_AGENTS,
  SIGNAL_GROUPS,
  SIGNED_AGENTS,
  stopsBot,
} from "../../../capd/src/policy/signals.js";
import {
  cleanServiceConfig,
  publicServiceConfig,
  serviceLabel,
  WEBHOOK_SERVICES,
} from "../../../capd/src/policy/webhook-services.js";
import { strictActive, strictConfig } from "../../../capd/src/strict.js";
import { accountRoutes } from "./account-routes.js";
import { ACCOUNT_KEY, accountData } from "./accounts.js";
import {
  botIps,
  botSources,
  bots,
  eachSeries,
  eventDetail,
  legacyKeyStats,
  listEvents,
  overview,
  parseFilters,
  siteActivity,
  solvesByKey,
  storedTotal,
  topDimensions,
} from "./analytics.js";
import { CHANGES, configSummary, entryText, ruleEntry } from "./audit.js";
import { h2, MIN, modelFor, RULE_IDS, unit } from "./model.js";
import { isAccountRule, syncPolicy } from "./policy.js";
import {
  about,
  CLAUDE_GRANT,
  keyDefaults,
  newBase64Url,
  newHex,
  newSecret,
  newToken,
  save,
  state,
} from "./store.js";

const fail = (error) => ({ success: false, error });
const findKey = (sk) => state.keys.find((k) => k.siteKey === sk);
const retention = () => state.settings.analytics.retentionDays || 365;

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

const hostName = (value) => {
  const raw = String(value).toLowerCase();
  try {
    return new URL(raw.includes("://") ? raw : `http://${raw}`).hostname;
  } catch {
    return "";
  }
};

const inEntry = (kind, value, entry) => {
  if (kind === "origin") {
    const host = hostName(value);
    return host === entry || host.endsWith(`.${entry}`);
  }
  const tag = String(value).toLowerCase();
  return tag === entry || tag.startsWith(`${entry}-`);
};

function normalizeEntry(kind, raw) {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (kind === "ip") {
    const ip = value.replace(/^::ffff:/i, "").toLowerCase();
    return isIp(ip) ? ["ip", ip] : null;
  }
  if (kind === "cidr")
    return parseCidr(value) ? ["cidr", value.toLowerCase()] : null;
  if (kind === "asn") {
    const n = Number(value.replace(/^AS/i, ""));
    return Number.isInteger(n) && n > 0 ? ["asn", String(n)] : null;
  }
  if (kind === "org") return ["org", value.toLowerCase()];
  if (kind === "country")
    return /^[A-Za-z]{2}$/.test(value)
      ? ["country", value.toUpperCase()]
      : null;
  if (kind === "ua") return ["ua", value];
  if (kind === "visitor")
    return /^[0-9a-f]{16}$/.test(value) ? ["visitor", value] : null;
  if (kind === "account")
    return /^[0-9a-f]{16}$/i.test(value)
      ? ["account", value.toLowerCase()]
      : null;
  if (kind === "email_domain") {
    const domain = value.toLowerCase().replace(/^.*@/, "").replace(/\.$/, "");
    return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(
      domain,
    )
      ? ["email_domain", domain]
      : null;
  }
  if (kind === "origin") {
    const host = hostName(value.replace(/^\*\./, ""));
    return host ? ["origin", host] : null;
  }
  if (kind === "lang") {
    const tag = value.toLowerCase().replaceAll("_", "-");
    return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(tag) ? ["lang", tag] : null;
  }
  return null;
}

export const sourceOf = (l) => ({
  ...(l.source && { source: l.source, refreshed: l.refreshed }),
  ...(l.url && { url: l.url, hours: l.hours ?? 24, refreshed: l.refreshed }),
});

const DEMO_RANGES = ["192.0.2.0/25", "198.51.100.128/25", "2001:db8:40::/44"];

const fill = (list) => {
  const now = Date.now();
  const held = new Map(list.items.map((i) => [`${i.kind}:${i.value}`, i]));
  const wanted = new Set(DEMO_RANGES.map((value) => `cidr:${value}`));
  const kept = list.items.filter(
    (i) => !i.downloaded || wanted.has(`${i.kind}:${i.value}`),
  );
  const fresh = DEMO_RANGES.filter((value) => !held.has(`cidr:${value}`));
  const removed = list.items.length - kept.length;
  list.items = [
    ...kept,
    ...fresh.map((value) => ({
      kind: "cidr",
      value,
      note: "",
      added: now,
      expires: null,
      downloaded: true,
    })),
  ];
  list.refreshed = now;
  return { added: fresh.length, removed, count: DEMO_RANGES.length };
};

const listSummary = (l) => ({
  id: l.id,
  project: l.source ? null : l.project,
  name: l.name,
  description: l.description,
  created: l.created,
  ...(l.kind && { kind: l.kind }),
  ...sourceOf(l),
  count: l.items.filter((i) => !i.expires || i.expires > Date.now()).length,
});

const listDetail = (l) => ({
  id: l.id,
  project: l.source ? null : l.project,
  name: l.name,
  description: l.description,
  created: l.created,
  ...(l.kind && { kind: l.kind }),
  ...sourceOf(l),
  items: l.items
    .filter((i) => !i.expires || i.expires > Date.now())
    .toSorted((a, b) => (b.added ?? 0) - (a.added ?? 0))
    .map((i) => ({
      kind: i.kind,
      value: i.value,
      expires: i.expires || null,
      note: i.note || "",
      added: i.added || null,
      ...(i.downloaded && { downloaded: true }),
    })),
});

function addItems(list, items) {
  const rejected = [];
  const held = new Map(list.items.map((i) => [`${i.kind}:${i.value}`, i]));
  let added = 0;
  for (const raw of items ?? []) {
    const entry = normalizeEntry(raw.kind, raw.value);
    if (!entry) {
      rejected.push(raw.value);
      continue;
    }
    const [kind, value] = entry;
    held.delete(`${kind}:${value}`);
    held.set(`${kind}:${value}`, {
      kind,
      value,
      note: raw.note ? String(raw.note).slice(0, 200) : "",
      added: Date.now(),
      expires: raw.ttl ? Date.now() + raw.ttl * 1000 : null,
    });
    added++;
  }
  list.items = [...held.values()];
  return { success: true, added, rejected };
}

const publicWebhook = ({ secret, config, headers, ...hook }) => {
  const service = hook.service ?? "generic";
  const generic = service === "generic";
  return {
    ...hook,
    service,
    digest: hook.digest ?? 0,
    label: generic
      ? hook.url.replace(/^https?:\/\//, "")
      : serviceLabel(service, config),
    ...(generic
      ? {
          secretHint: `${secret.slice(0, 8)}…`,
          headers: (headers ?? []).map(({ name }) => ({ name, value: "" })),
        }
      : publicServiceConfig(service, config)),
  };
};

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|\[?::1)/;

const INSTANCE = "@instance";

function validateWebhook(input, current, scope) {
  const instance = scope === INSTANCE;
  const service = String(input?.service ?? current?.service ?? "generic");
  if (!WEBHOOK_SERVICES[service]) return { error: "Pick a service" };
  const triggers = (Array.isArray(input.triggers) ? input.triggers : []).filter(
    (t) => (instance ? INSTANCE_TRIGGERS : WEBHOOK_TRIGGERS).includes(t),
  );
  if (!triggers.length) return { error: "Pick at least one trigger" };
  const digest = instance ? 0 : Number(input.digest ?? current?.digest ?? 0);
  const hook = {
    service,
    triggers: [...new Set(triggers)],
    enabled: input.enabled !== false,
    name: String(input.name ?? "")
      .trim()
      .slice(0, 60),
    digest,
    min: digest ? Number(input.min ?? current?.min ?? 0) : 0,
    filters: Object.fromEntries(
      Object.entries(
        instance ? {} : (input.filters ?? current?.filters ?? {}),
      ).filter(
        ([k, v]) =>
          k === "exceptCountries" ||
          (Array.isArray(v) &&
            v.length &&
            (k === "countries" ||
              triggers.includes(
                {
                  rules: "rule",
                  flags: "flagged",
                  agents: "agent",
                  reasons: "reason",
                }[k],
              ))),
      ),
    ),
  };
  const same = current && (current.service ?? "generic") === service;
  if (service === "generic") {
    let parsed;
    try {
      parsed = new URL(String(input?.url ?? ""));
    } catch {
      return { error: "Enter a valid URL", field: "url" };
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
      return { error: "Webhooks must use http or https", field: "url" };
    if (parsed.username || parsed.password)
      return {
        error: "Put credentials in a header, not the URL",
        field: "url",
      };
    if (PRIVATE_HOST.test(parsed.hostname))
      return {
        error: "Webhooks can't point at private or local addresses",
        field: "url",
      };
    const previous = same ? (current.headers ?? []) : [];
    const headers = (input.headers ?? previous)
      .filter((h) => h?.name || h?.value)
      .map((h) => ({
        name: String(h.name).trim(),
        value:
          String(h.value ?? "") ||
          previous.find((p) => p.name === h.name)?.value ||
          "",
      }));
    if (headers.some((h) => !h.name || !h.value))
      return {
        error: "Fill in each header's name and value",
        field: "headers",
      };
    return { hook: { ...hook, url: parsed.toString(), headers } };
  }
  const merged = same
    ? {
        ...publicServiceConfig(service, current.config).config,
        ...input.config,
      }
    : input.config;
  const { config, error, field } = cleanServiceConfig(
    service,
    merged,
    same ? current.config : {},
  );
  if (error) return { error, field };
  return { hook: { ...hook, url: "", config } };
}

function deliveries(sk, hook) {
  const own = state.deliveries[hook.id] ?? [];
  if (!hook.enabled || !modelFor(sk)) return own;
  const busy = hook.digest
    ? hook.digest / 60
    : hook.triggers.includes("all")
      ? 0.4
      : hook.triggers.includes("agent")
        ? 3
        : 1.5;
  const out = [];
  let at = Math.floor(Date.now() / MIN) * MIN;
  for (let i = 0; out.length < 50 - own.length && i < 400; i++) {
    at -= Math.round(busy * MIN * (0.3 + 1.4 * unit(h2(i, at / MIN))));
    if (at < hook.created) break;
    const r = unit(h2(at / MIN, 7));
    const ok = r > 0.015;
    const status = ok ? 200 : r < 0.008 ? 503 : 0;
    out.push({
      at,
      ms: 40 + Math.round(unit(h2(at / MIN, 9)) * 260),
      status,
      ok,
      error: ok
        ? null
        : status
          ? `Couldn't reach the URL (HTTP ${status})`
          : "Couldn't reach the URL",
      attempt: 0,
      event: `${at.toString(16).padStart(12, "0")}7${(h2(at, 3) >>> 0).toString(16).padStart(8, "0")}${(h2(at, 5) >>> 0).toString(16).padStart(8, "0")}${(h2(at, 6) >>> 4).toString(16).padStart(3, "0")}`,
      kind: "cap.event",
    });
  }
  return [...own, ...out].toSorted((a, b) => b.at - a.at).slice(0, 50);
}

const ruleOwner = (sk) => describeProject(sk)?.id ?? sk;

const rulesIn = (rules, scope) =>
  rules.filter((r) => isAccountRule(r) === (scope === "project"));

const liveRules = (sk) =>
  (state.rules[sk] ?? []).filter((r) => !r.expires || r.expires > Date.now());

const scopedRules = (sk, scope) =>
  rulesIn(liveRules(scope === "project" ? ruleOwner(sk) : sk), scope);

const keyRules = (sk) =>
  ruleOwner(sk) === sk
    ? liveRules(sk)
    : orderRules(
        [...scopedRules(sk, "key"), ...scopedRules(sk, "project")],
        isAccountRule,
      );

const setScopedRules = (sk, scope, rules) => {
  const target = scope === "project" ? ruleOwner(sk) : sk;
  if (JSON.stringify(scopedRules(sk, scope)) === JSON.stringify(rules)) return;
  const live = liveRules(target);
  ruleRevisions(target);
  state.rules[target] = orderRules(
    scope === "project"
      ? [...rulesIn(live, "key"), ...rules]
      : [...rules, ...rulesIn(live, "project")],
    isAccountRule,
  );
  ruleRevisions(target);
};

const rulesOut = (rules) =>
  rules.map((r) => ({
    ...r,
    scope: isAccountRule(r) ? "project" : "key",
    stage: isAccountRule(r)
      ? "account"
      : r.conditions.every((c) => RULE_FIELDS[c.field]?.stage === "request")
        ? "challenge"
        : "redeem",
  }));

const ACCOUNT_BLIND = new Set([
  "origin",
  "header",
  "ip_velocity",
  "visitor_velocity",
  "agent",
  "agent_confidence",
  "agent_verified",
  "solve_ms",
]);

function cleanConditions(name, input, patterns) {
  const conditions = Array.isArray(input) ? input : [];
  if (!conditions.length)
    return { error: `Rule "${name}" needs at least one condition` };
  if (conditions.length > 12)
    return { error: `Rule "${name}" has too many conditions` };
  const clean = [];
  for (const c of conditions) {
    const spec =
      RULE_FIELDS[c?.field] ??
      (/^metric:[a-z0-9_]{1,48}$/.test(c?.field ?? "")
        ? { type: "metric", stage: "account", label: "A metric" }
        : undefined);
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
      const property = c.field === "account_property";
      if (
        !(property ? /^[a-z0-9_.-]{1,64}$/ : /^[a-z0-9-]{1,64}$/).test(header)
      )
        return {
          error: `Rule "${name}" needs a ${property ? "property" : "header"} name`,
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
          .map((v) => String(v).trim())
          .filter(Boolean)
          .slice(0, 500);
        if (!values.length)
          return { error: `Rule "${name}" has an empty value list` };
        cond.value = values;
      } else if (spec.type === "number") {
        const n = Number(c.value);
        if (!Number.isFinite(n))
          return { error: `Rule "${name}": ${spec.label} needs a number` };
        cond.value = n;
      } else {
        const v = String(c.value ?? "");
        if (!v) return { error: `Rule "${name}" has an empty value` };
        if (v.length > 300)
          return { error: `Rule "${name}" has a value over 300 characters` };
        if (c.op === "matches") {
          try {
            new RegExp(v);
          } catch {
            return {
              error: `Rule "${name}": the regular expression doesn't compile`,
            };
          }
          patterns.add(v);
          if (patterns.size > 100)
            return { error: "At most 100 regular expressions per key" };
        }
        cond.value = v;
      }
    }
    clean.push(cond);
  }
  return { clean };
}

function validateRules(input) {
  if (!Array.isArray(input)) return { error: "Rules must be an array" };
  if (input.length > 2000) return { error: "At most 1000 rules per key" };
  const ids = new Set();
  const rules = [];
  const patterns = new Set();
  for (const [i, r] of input.entries()) {
    const name = String(r?.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: `Rule ${i + 1} needs a name` };
    if (!ACTIONS.includes(r.action))
      return { error: `Rule "${name}" has an unknown action` };
    const id =
      /^[a-z0-9_-]{1,48}$/.test(r.id ?? "") && !ids.has(r.id)
        ? r.id
        : `r_${randomHex()}`;
    ids.add(id);
    const { clean, error } = cleanConditions(name, r.conditions, patterns);
    if (error) return { error };
    if (r.unless != null && !Array.isArray(r.unless))
      return { error: `Rule "${name}": unless must be a list` };
    if (r.unless?.length > 100)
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
    const checked = [...clean, ...unless.flatMap((group) => group.conditions)];
    const accountRule = isAccountRule({ conditions: clean });
    const blind =
      accountRule && checked.find((c) => ACCOUNT_BLIND.has(c.field));
    if (blind)
      return {
        error: `Rule "${name}" checks an account field, so it runs when your server reports the account, and Cap doesn't know ${RULE_FIELDS[blind.field].label} then. Move that condition to its own rule`,
      };
    if (!accountRule && isAccountRule({ conditions: checked }))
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
    rules.push({
      id,
      name,
      enabled: r.enabled !== false,
      match: r.match === "any" ? "any" : "all",
      conditions: clean,
      ...(unless.length && { unless }),
      action: r.action,
      ...(r.action === "harder" && {
        factor: Math.min(10, Math.max(1.5, Number(r.factor) || 2)),
      }),
      ...(r.note && { note: String(r.note).slice(0, 300) }),
      ...(r.expires && { expires: Number(r.expires) }),
    });
  }
  return { rules: orderRules(rules, isAccountRule) };
}

function ensureBlocklist(sk) {
  const project = describeProject(sk);
  const id = `blk_${project.id}`;
  let list = state.lists.find((l) => l.id === id);
  if (!list) {
    list = {
      id,
      project: project.id,
      name: `Blocked on ${project.name}`,
      description: "Created from this key's IP blocking rules",
      created: Date.now(),
      items: [],
    };
    state.lists.push(list);
  }
  for (const { siteKey } of project.keys) {
    state.rules[siteKey] ??= [];
    const rules = state.rules[siteKey];
    if (
      rules.some((r) =>
        r.conditions.some((c) => c.field === "list" && c.value === id),
      )
    )
      continue;
    rules.unshift({
      id: "blocklist",
      name: "Block visitors and IPs on the block list",
      enabled: true,
      match: "all",
      conditions: [{ field: "list", op: "in_list", value: id }],
      action: "block",
    });
  }
  return list;
}

const legacyEntry = (type, value) =>
  type === "asn" && !/^(AS)?\d+$/i.test(value)
    ? ["org", value]
    : type === "device"
      ? ["visitor", value.toLowerCase()]
      : [type || "ip", value];

const ipdbProgress = () => {
  const d = state.download;
  if (!d)
    return { active: false, file: "", downloaded: 0, total: 0, error: null };
  const files =
    d.mode === "ipinfo"
      ? [["ipinfo-lite.mmdb", 31_204_331]]
      : [
          [
            d.cities
              ? d.mode === "maxmind"
                ? "GeoLite2-City.mmdb"
                : "dbip-city-lite.mmdb"
              : d.mode === "maxmind"
                ? "GeoLite2-Country.mmdb"
                : "dbip-country-lite.mmdb",
            d.cities ? 126_873_350 : 7_342_118,
          ],
          [
            d.mode === "maxmind" ? "GeoLite2-ASN.mmdb" : "dbip-asn-lite.mmdb",
            9_871_204,
          ],
        ];
  const elapsed = (Date.now() - d.started) / 1000;
  const per = 1.8;
  const i = Math.floor(elapsed / per);
  if (i >= files.length) {
    const s = state.settings.ipdb;
    state.settings.ipdb = {
      ...s,
      mode: d.mode,
      cities: !!d.cities,
      maxmindAccountId: d.maxmindAccountId ?? "",
      maxmindKey: d.maxmindKey ? `••••${d.maxmindKey.slice(-4)}` : "",
      ipinfoToken: d.ipinfoToken ? `••••${d.ipinfoToken.slice(-4)}` : "",
      lastUpdated: new Date().toISOString(),
      country: { exists: true, city: !!d.cities, size: files[0][1] },
      asn: { exists: true, size: files.at(-1)[1] },
      loaded: { country: true, asn: true },
      error: null,
    };
    state.download = null;
    save();
    return { active: false, file: "", downloaded: 0, total: 0, error: null };
  }
  const [file, total] = files[i];
  return {
    active: true,
    file,
    downloaded: Math.round(total * Math.min(1, (elapsed - i * per) / per)),
    total,
    error: null,
  };
};

const manualWidget = () => {
  const { enabled, autoUpdate, manualSince, widget } = state.settings.assets;
  if (!enabled || autoUpdate) return null;
  const newest = about.capAssets.widget;
  return {
    since: manualSince ?? null,
    version: widget,
    newer:
      newest.localeCompare(widget, "en", { numeric: true }) > 0 ? newest : null,
  };
};

const assetStatus = () => {
  const s = state.settings.assets;
  return {
    ...s,
    builtWith: about.capAssets,
    source: "https://cdn.jsdelivr.net",
    updating: false,
    cached:
      s.enabled && state.settings.assetsCachedAt
        ? {
            widget: s.widget,
            wasm: s.wasm,
            at: state.settings.assetsCachedAt,
            hashwx: true,
          }
        : null,
    waiting: null,
    error: null,
    failedAt: null,
  };
};

let stored = null;
const storedEvents = (days) => {
  const size = `${days}:${state.keys.length}`;
  if (stored?.size === size && Date.now() - stored.at < 60_000)
    return stored.events;
  const events = state.keys.reduce(
    (sum, k) => sum + storedTotal(k.siteKey, days),
    0,
  );
  stored = { size, at: Date.now(), events: Math.round(events) };
  return stored.events;
};

const storageStatus = () => {
  const events = storedEvents(retention());
  return {
    backend: "clickhouse",
    configured: "clickhouse",
    healthy: true,
    lastError: null,
    buffered: Math.floor(unit(h2(Math.floor(Date.now() / 5000), 1)) * 900),
    dropped: 0,
    info: { events, bytes: Math.round(events * 41.7) },
  };
};

const queryOpts = (query) => ({
  range: query.get("range") ?? undefined,
  from: query.get("from") ?? undefined,
  to: query.get("to") ?? undefined,
  filters: parseFilters(query.getAll("f")),
  q: query.get("q")?.trim() || undefined,
});

const routes = [];
const route = (method, pattern, fn) => {
  const keys = [];
  const re = new RegExp(
    `^${pattern.replace(/:(\w+)/g, (_, k) => {
      keys.push(k);
      return "([^/]+)";
    })}$`,
  );
  routes.push({ name: `${method} ${pattern}`, method, re, keys, fn });
};

const usable = (sk, l) => !!l.source || l.project === ruleOwner(sk);

const withKey = (fn) => (ctx) => {
  const key = findKey(ctx.params.siteKey);
  if (!key) return fail("Key not found");
  return fn({ ...ctx, key });
};

route("GET", "/keys", () =>
  state.keys
    .toSorted((a, b) => b.created - a.created)
    .map((key) => {
      const { current, previous } = solvesByKey(key.siteKey);
      const change =
        previous > 0
          ? ((current - previous) / previous) * 100
          : current > 0
            ? 100
            : 0;
      return {
        siteKey: key.siteKey,
        name: key.name,
        created: key.created,
        accounts: key.config?.account?.enabled === true,
        solvesLast24h: current,
        difference: {
          value: change.toFixed(2),
          direction:
            current > previous ? "up" : current < previous ? "down" : "",
        },
      };
    }),
);

route("GET", "/keys/activity", () =>
  Object.fromEntries(
    state.keys.map((key) => [key.siteKey, siteActivity(key.siteKey)]),
  ),
);

const seedAudit = (key) => {
  const revisions = ruleRevisions(key.siteKey);
  const list = state.lists.find(
    (l) => l.id === `blk_${ruleOwner(key.siteKey)}`,
  );
  const entries = [
    [key.created, "keys", `created the site key "${key.name}"`],
    ...revisions.slice(1).flatMap((rev, i) => {
      return ["key", "project"].flatMap((scope) => {
        const { summary, ...rest } = ruleEntry(
          revDiff(
            rulesIn(revisions[i].rules, scope),
            rulesIn(rev.rules, scope),
          ),
          scope,
        );
        if (!summary) return [];
        const shared = scope === "project" && {
          siteKey: undefined,
          keyName: undefined,
          project: ruleOwner(key.siteKey),
        };
        return [[rev.at, "rules", summary, { ...rest, ...shared }]];
      });
    }),
    ...(state.changes?.[key.siteKey] ?? []).map(({ at, changes }) => [
      at,
      "config",
      configSummary(changes),
      { count: changes.length, detail: { changes } },
    ]),
    ...(state.webhooks[key.siteKey] ?? []).map((w) => [
      w.created,
      "webhooks",
      `added webhook "${w.name}"`,
    ]),
    ...(state.shares[key.siteKey] ?? []).map((s) => [
      s.created,
      "shares",
      `created share link "${s.name}"`,
    ]),
    ...(describeProject(key.siteKey)?.keys[0]?.siteKey === key.siteKey
      ? (list?.items ?? [])
      : []
    ).map((i) => [
      i.added,
      "lists",
      `added ${entryText(i)} to the list "${list.name}"`,
      {
        count: 1,
        detail: { sample: [`${i.kind} ${i.value}`] },
        siteKey: undefined,
        keyName: undefined,
        project: ruleOwner(key.siteKey),
      },
    ]),
    ...(key.siteKey === ACCOUNT_KEY
      ? [
          [
            Date.now() - 45 * 86_400_000,
            "config",
            "turned on account protection",
          ],
        ]
      : []),
  ];
  return entries
    .filter(([at]) => at >= key.created)
    .map(([at, kind, summary, rest]) =>
      auditEntry(at, {
        siteKey: key.siteKey,
        keyName: key.name,
        kind,
        summary,
        ...rest,
      }),
    );
};

const SOURCES = {
  desk: {
    ip: "203.0.113.24",
    country: "PT",
    city: "Lisbon",
    asn: 3243,
    org: "MEO",
    browser: "Firefox",
    os: "macOS",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0",
  },
  mac: {
    ip: "203.0.113.24",
    country: "PT",
    city: "Lisbon",
    asn: 3243,
    org: "MEO",
    browser: "Chrome",
    os: "macOS",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  },
  phone: {
    ip: "198.51.100.77",
    country: "GB",
    city: "London",
    asn: 2856,
    org: "BT",
    browser: "Safari",
    os: "iOS",
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  },
  linux: {
    ip: "203.0.113.190",
    country: "DE",
    city: "Berlin",
    asn: 3320,
    org: "Deutsche Telekom",
    browser: "Firefox",
    os: "Linux",
    ua: "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0",
  },
  script: {
    ip: "192.0.2.61",
    country: "NL",
    city: "Amsterdam",
    asn: 60781,
    org: "LeaseWeb",
    browser: "Non-browser",
    ua: "python-requests/2.32.3",
  },
};

const auditEntry = (at, entry) => ({
  id: `${String(Math.round(at)).padStart(15, "0")}${newHex(4)}`,
  at: Math.round(at),
  actor: REV_ACTOR,
  ...((entry.actor ?? REV_ACTOR).type === "dashboard" && {
    from: SOURCES.desk,
  }),
  ...entry,
});

const seedSignIns = () => {
  const now = Date.now();
  const robin = REV_ACTOR;
  const mika = { type: "dashboard", id: "mika", name: "Mika Laine" };
  const entry = (hours, actor, from, summary, reason, tries) =>
    auditEntry(now - hours * 3_600_000, {
      kind: reason ? "failed_signins" : "signins",
      summary,
      actor,
      from: SOURCES[from],
      ...(reason && { detail: { reason, ...(tries && { tries }) } }),
    });
  return [
    entry(2, robin, "mac", "signed in with a password"),
    entry(
      2.02,
      robin,
      "mac",
      "failed to sign in with a password",
      "Wrong password",
      1,
    ),
    ...[3, 2, 1].map((n) =>
      entry(
        9 - n / 100,
        { type: "unknown", name: "admin@example.com" },
        "script",
        "failed to sign in with a password",
        "No user has this email",
        n,
      ),
    ),
    entry(72, robin, "phone", "signed in with a passkey"),
    entry(100, mika, "linux", "signed out"),
    entry(144, mika, "linux", "signed in with a password"),
  ];
};

const auditLog = () => {
  state.audit ??= [
    ...seedSignIns(),
    ...state.keys.flatMap(seedAudit),
    ...state.apikeys.map((k) =>
      auditEntry(k.created, {
        kind: "apikeys",
        summary: `created the API key "${k.name}"`,
        ...(k.app && {
          actor: { type: "mcp", id: k.app.grant, name: k.app.name },
        }),
      }),
    ),
  ];
  return state.audit;
};

const auditDays = () => state.settings.server.auditDays ?? 90;

const inKeyLog = (e, sk) =>
  e.siteKey
    ? e.siteKey === sk
    : e.kind === "rules" && !!e.project && e.project === ruleOwner(sk);

const readAudit = (entries, query) => {
  const kinds = query.get("kind")?.split(",");
  const actor = query.get("actor");
  const [type, who] = (actor ?? "").split(":");
  const from = Math.max(
    Number(query.get("from")) || 0,
    auditDays() ? Date.now() - auditDays() * 86_400_000 : 0,
  );
  const to = Number(query.get("to")) || Infinity;
  const cursor = query.get("cursor");
  const limit = Number(query.get("limit")) || 50;
  const siteKey = query.get("siteKey");
  const needle = query.get("q")?.trim().toLowerCase();
  const list = entries
    .filter(
      (e) =>
        e.at >= from &&
        e.at <= to &&
        (!kinds || kinds.includes(e.kind)) &&
        (!actor || e.actor.type === type) &&
        (!who || e.actor.id === who || e.actor.name === who) &&
        (!siteKey ||
          (e.siteKey ?? "project") === siteKey ||
          (siteKey !== "project" && inKeyLog(e, siteKey))) &&
        (!needle ||
          `${e.summary} ${e.keyName ?? ""} ${e.actor.name} ${JSON.stringify(e.detail ?? {})} ${JSON.stringify(e.from ?? {})}`
            .toLowerCase()
            .includes(needle)) &&
        (!cursor || e.id < cursor),
    )
    .toSorted((a, b) => (a.id < b.id ? 1 : -1));
  const page = list.slice(0, limit);
  return {
    entries: page,
    next: list.length > limit ? page.at(-1).id : null,
    days: auditDays(),
  };
};

route("GET", "/audit", ({ query }) => readAudit(auditLog(), query));

route("GET", "/projects/:pid/audit", ({ params, query }) => {
  const project = describeProject(params.pid);
  const keys = new Set(project?.keys.map((k) => k.siteKey));
  return readAudit(
    auditLog().filter((e) =>
      e.siteKey
        ? keys.has(e.siteKey)
        : e.project === params.pid || keys.has(e.project),
    ),
    query,
  );
});

route(
  "GET",
  "/keys/:siteKey/audit",
  withKey(({ key, query }) =>
    readAudit(
      auditLog().filter((e) => inKeyLog(e, key.siteKey)),
      query,
    ),
  ),
);

const feedsOf = (key) => {
  key.feeds ??= [
    {
      id: "f_spamhaus",
      name: "Spamhaus DROP",
      url: "https://www.spamhaus.org/drop/drop.txt",
      format: "lines",
      kind: "cidr",
      action: "block",
      interval: 86400,
      headers: [],
      secretHint: "whsec_…4f2a",
      enabled: true,
      lastRun: {
        at: Date.now() - 5 * 3_600_000,
        ok: true,
        added: 12,
        removed: 3,
        total: 1284,
        status: 200,
      },
    },
    {
      id: "f_support",
      name: "Support desk verified users",
      url: "https://support.example.com/cap/verified.json",
      format: "json",
      kind: "user",
      action: "allow",
      interval: 3600,
      headers: [{ name: "Authorization", value: "" }],
      secretHint: "whsec_…91c0",
      enabled: true,
      lastRun: {
        at: Date.now() - 40 * 60_000,
        ok: true,
        unchanged: true,
        total: 86,
      },
    },
  ];
  return key.feeds;
};

route(
  "GET",
  "/keys/:siteKey/feeds",
  withKey(({ key }) => ({ feeds: feedsOf(key) })),
);

route(
  "PUT",
  "/keys/:siteKey/feeds/:id",
  withKey(({ key, params, body }) => {
    const feed = feedsOf(key).find((f) => f.id === params.id);
    if (!feed) return { error: "Not found" };
    Object.assign(feed, body);
    return { success: true, feed };
  }),
);

route(
  "POST",
  "/keys/:siteKey/feeds/:id/run",
  withKey(({ key, params }) => {
    const feed = feedsOf(key).find((f) => f.id === params.id);
    if (!feed) return { error: "Not found" };
    feed.lastRun = {
      at: Date.now(),
      ok: true,
      unchanged: true,
      total: feed.lastRun?.total ?? 0,
      status: 200,
    };
    return { success: true, feed };
  }),
);

route(
  "POST",
  "/keys/:siteKey/feeds",
  withKey(({ key, body }) => {
    if (feedsOf(key).length >= 10)
      return fail("You can add at most 10 feeds to a key");
    const secret = `whsec_${newHex(24)}`;
    const feed = {
      name: body?.name || "Feed",
      url: body?.url ?? "",
      format: body?.format ?? "lines",
      kind: body?.kind ?? "ip",
      action: body?.action ?? "block",
      interval: body?.interval ?? 3600,
      headers: body?.headers ?? [],
      enabled: body?.enabled ?? true,
      id: `f_${newHex(8)}`,
      secretHint: `whsec_…${secret.slice(-4)}`,
      created: Date.now(),
      lastRun: null,
    };
    key.feeds.push(feed);
    save();
    return { success: true, feed, secret };
  }),
);

route(
  "DELETE",
  "/keys/:siteKey/feeds/:id",
  withKey(({ key, params }) => {
    if (!feedsOf(key).some((f) => f.id === params.id))
      return fail("Feed not found");
    key.feeds = key.feeds.filter((f) => f.id !== params.id);
    save();
    return { success: true, removed: 0 };
  }),
);

route(
  "POST",
  "/keys/:siteKey/feeds/:id/rotate",
  withKey(({ key, params }) => {
    const feed = feedsOf(key).find((f) => f.id === params.id);
    if (!feed) return fail("Feed not found");
    const secret = `whsec_${newHex(24)}`;
    feed.secretHint = `whsec_…${secret.slice(-4)}`;
    save();
    return { success: true, feed, secret };
  }),
);

route(
  "GET",
  "/keys/:siteKey/explore/views",
  withKey(({ key }) => ({ views: structuredClone(key.views ?? []) })),
);

route(
  "PUT",
  "/keys/:siteKey/explore/views",
  withKey(({ key, body }) => {
    const views = body?.views ?? [];
    if (new Set(views.map((v) => v.id)).size !== views.length)
      return fail("Two views share an id");
    key.views = structuredClone(views);
    save();
    return { success: true, views };
  }),
);

route(
  "GET",
  "/keys/:siteKey/gate",
  withKey(({ query }) => {
    const spans = {
      "1h": 3_600_000,
      "7d": 7 * 86_400_000,
      "30d": 30 * 86_400_000,
    };
    const to = Number(query.get("to")) || Date.now();
    const from =
      Number(query.get("from")) ||
      to - (spans[query.get("range")] ?? 86_400_000);
    const bucket = Math.max(
      60_000,
      Math.ceil((to - from) / 48 / 60_000) * 60_000,
    );
    const series = [];
    for (let b = from; b < to; b += bucket)
      series.push({ b, allow: 0, challenge: 0, deny: 0, maze: 0 });
    const zero = { allow: 0, challenge: 0, deny: 0, maze: 0 };
    return {
      range: { from, to, bucket },
      totals: { ...zero },
      previous: { ...zero },
      series,
      top: Object.fromEntries(
        ["rule", "path", "country", "asn_org", "browser", "origin"].map((d) => [
          d,
          [],
        ]),
      ),
      storage: "duckdb",
    };
  }),
);

const projectGroups = () => {
  const groups = new Map();
  for (const k of state.keys) {
    const name = k.project ?? k.name;
    const id = k.project ? `project:${k.project}` : k.siteKey;
    if (!groups.has(id)) groups.set(id, { id: k.siteKey, name, keys: [] });
    groups.get(id).keys.push({ siteKey: k.siteKey, name: k.name });
  }
  return [...groups.values()];
};

const describeProject = (pid) => {
  const draft = state.drafts?.find((d) => d.id === pid);
  if (draft) return { ...draft, keys: [] };
  return (
    projectGroups().find(
      (p) => p.id === pid || p.keys.some((k) => k.siteKey === pid),
    ) ?? null
  );
};

const accountsIn = (project) =>
  project.keys.some((k) => k.siteKey === ACCOUNT_KEY)
    ? accountData().accounts.size - state.accounts.removed.length
    : 0;

route("GET", "/projects/:pid", ({ params }) => {
  const project = describeProject(params.pid);
  if (!project) return fail("Project not found");
  return { success: true, project, accounts: accountsIn(project) };
});

route("POST", "/projects/:pid/keys", ({ params, body }) => {
  const project = describeProject(params.pid);
  if (!project) return fail("Project not found");
  const key = findKey(body?.siteKey);
  if (!key) return fail("Key not found");
  if (key.siteKey === params.pid)
    return fail("This key is already in the project");
  takeLists(key.siteKey, project.keys[0]?.siteKey ?? key.siteKey);
  key.project = project.name;
  if (project.keys.length) moveLists(project.id, ruleOwner(key.siteKey));
  if (state.drafts?.some((d) => d.id === params.pid))
    state.drafts = state.drafts.filter((d) => d.id !== params.pid);
  save();
  return { project: describeProject(params.pid) ?? project };
});

route("DELETE", "/projects/:pid/keys/:sk", ({ params }) => {
  const key = findKey(params.sk);
  if (!key) return fail("Key not found");
  takeLists(key.siteKey, key.siteKey);
  key.project = key.name;
  save();
  return { success: true, project: describeProject(params.pid) };
});

route("GET", "/projects", () => [
  ...projectGroups(),
  ...(state.drafts ?? []).map((d) => ({ ...d, keys: [] })),
]);

route("POST", "/projects", ({ body }) => {
  const project = { id: `p_${newHex(6)}`, name: body?.name || "Project" };
  state.drafts = [...(state.drafts ?? []), project];
  save();
  return { project: { ...project, keys: [] } };
});

const usesList = (value, id) => JSON.stringify(value ?? []).includes(`"${id}"`);

const swapLists = (value, ids) =>
  value &&
  JSON.parse(
    Object.entries(ids).reduce(
      (text, [from, to]) => text.replaceAll(`"${from}"`, `"${to}"`),
      JSON.stringify(value),
    ),
  );

const moveLists = (from, to) => {
  const ids = {};
  for (const list of state.lists) {
    if (list.source || list.project !== from) continue;
    const id = list.id.replace(
      new RegExp(`^(blk|chl|alw|frd)_${from}$`),
      `$1_${to}`,
    );
    if (id !== list.id) {
      if (state.lists.some((l) => l.id === id)) continue;
      ids[list.id] = id;
      list.id = id;
    }
    list.project = to;
  }
  state.rules = swapLists(state.rules, ids);
};

const takeLists = (sk, to) => {
  const { id, keys } = describeProject(sk);
  const key = findKey(sk);
  if (keys.length === 1) return moveLists(id, to);
  const from = id === sk ? keys.find((k) => k.siteKey !== sk).siteKey : id;
  if (from !== id) moveLists(id, from);
  const ids = {};
  for (const list of state.lists.filter(
    (l) => l.project === from && !l.source && l.id.startsWith("l_"),
  )) {
    if (!usesList([state.rules[sk], key.views], list.id)) continue;
    const id = `l_${newHex(5)}`;
    ids[list.id] = id;
    state.lists.push({ ...structuredClone(list), id, project: to });
  }
  state.rules[sk] = swapLists(state.rules[sk], ids);
  key.views = swapLists(key.views, ids);
};

const deleteKey = (sk) => {
  const project = describeProject(sk);
  const next = project?.keys.find((k) => k.siteKey !== sk)?.siteKey;
  if (project?.id === sk && next) {
    moveLists(sk, next);
    state.rules[next] = orderRules(
      [...liveRules(next), ...scopedRules(sk, "project")],
      isAccountRule,
    );
  }
  state.keys = state.keys.filter((k) => k.siteKey !== sk);
  for (const hook of state.webhooks[sk] ?? []) delete state.deliveries[hook.id];
  delete state.rules[sk];
  delete state.webhooks[sk];
  delete state.shares[sk];
  if (!next)
    state.lists = state.lists.filter(
      (l) => l.source || l.project !== project?.id,
    );
  for (const a of state.apikeys)
    if (a.siteKeys) a.siteKeys = a.siteKeys.filter((s) => s !== sk);
};

route("DELETE", "/projects/:pid", ({ params }) => {
  const project = describeProject(params.pid);
  if (!project) return fail("Project not found");
  const accounts = accountsIn(project);
  for (const { siteKey } of project.keys) deleteKey(siteKey);
  state.drafts = (state.drafts ?? []).filter((d) => d.id !== params.pid);
  save();
  return { success: true, project, accounts };
});

route("POST", "/keys", ({ body }) => {
  if (!body?.level) return fail("Choose a protection level.");
  const draft = state.drafts?.find((d) => d.id === body?.project);
  if (draft) state.drafts = state.drafts.filter((d) => d !== draft);
  const project = draft ?? describeProject(body?.project);
  const siteKey = newHex(5);
  const secretKey = newSecret();
  const config = {
    ...keyDefaults,
    ...levelConfig(body),
    ...(body?.corsOrigins?.length && { corsOrigins: body.corsOrigins }),
  };
  state.keys.push({
    siteKey,
    name: body?.name || siteKey,
    ...(project && { project: project.name }),
    created: Date.now(),
    secret: secretKey,
    config,
  });
  save();
  return { siteKey, secretKey };
});

route(
  "GET",
  "/keys/:siteKey",
  withKey(({ key, query }) => ({
    key: {
      siteKey: key.siteKey,
      name: key.name,
      created: key.created,
      config: structuredClone(key.config),
      ...(key.strictUntil > Date.now() && { strictUntil: key.strictUntil }),
    },
    ...legacyKeyStats(key.siteKey, query.get("chartDuration") || "today"),
  })),
);

route(
  "PUT",
  "/keys/:siteKey/config",
  withKey(({ key, body }) => {
    const next = { ...keyDefaults, ...key.config };
    for (const [k, v] of Object.entries(body ?? {})) {
      if (v === undefined) continue;
      if (k === "signalActions") next[k] = cleanSignalActions(v);
      else if (k === "bypass" || k === "harder") next[k] = cleanBypass(v);
      else if (k === "ignore") next[k] = cleanIgnore(v);
      else if (k === "agentActions") next[k] = cleanAgentActions(v);
      else if (k === "account")
        next[k] = {
          ...next.account,
          ...v,
          email: { ...next.account?.email, ...v?.email },
        };
      else next[k] = v;
    }
    next.saltSize = 32;
    if (body?.name) key.name = body.name;
    next.name = key.name;
    key.config = next;
    if (body?.account)
      for (const other of state.keys)
        if (other !== key && key.project && other.project === key.project)
          other.config = {
            ...other.config,
            account: structuredClone(next.account),
          };
    save();
    return { success: true };
  }),
);

route("DELETE", "/keys/:siteKey", ({ params }) => {
  if (!findKey(params.siteKey)) return fail("Key not found");
  deleteKey(params.siteKey);
  save();
  return { success: true };
});

route(
  "POST",
  "/keys/:siteKey/rotate-secret",
  withKey(({ key }) => {
    key.secret = newSecret();
    save();
    return { secretKey: key.secret };
  }),
);

route(
  "GET",
  "/keys/:siteKey/secret",
  withKey(({ key }) => ({ secretKey: key.secret })),
);

route(
  "GET",
  "/keys/:siteKey/geo-stats",
  withKey(() => ({
    countries: [],
    totalCountry: 0,
    asns: [],
    totalAsn: 0,
    platforms: [],
    totalPlatform: 0,
    oses: [],
    totalOs: 0,
  })),
);

route(
  "GET",
  "/keys/:siteKey/shares",
  withKey(({ key }) =>
    (state.shares[key.siteKey] ?? [])
      .filter((s) => !s.expires || s.expires > Date.now())
      .toSorted((a, b) => b.created - a.created),
  ),
);

route(
  "POST",
  "/keys/:siteKey/shares",
  withKey(({ key, body }) => {
    const created = Date.now();
    const share = {
      id: newHex(8),
      name: body?.name?.trim() || "",
      created,
      expires: body?.expiresIn ? created + body.expiresIn * 1000 : null,
      indexed: !!body?.indexed,
      token: newBase64Url(24),
    };
    state.shares[key.siteKey] ??= [];
    state.shares[key.siteKey].push(share);
    save();
    return share;
  }),
);

route("DELETE", "/keys/:siteKey/shares/:id", ({ params }) => {
  const list = state.shares[params.siteKey] ?? [];
  if (!list.some((s) => s.id === params.id))
    return fail("Share link not found");
  state.shares[params.siteKey] = list.filter((s) => s.id !== params.id);
  save();
  return { success: true };
});

route(
  "POST",
  "/keys/:siteKey/block-ip",
  withKey(({ key, body }) => {
    const value = body?.ip || body?.value;
    if (!value) return fail("Missing value");
    if (!["ip", "cidr", "asn", "country", "device"].includes(body.type || "ip"))
      return fail("Invalid block type");
    const [kind, v] = legacyEntry(body.type || "ip", value);
    const list = ensureBlocklist(key.siteKey);
    const res = addItems(list, [{ kind, value: v, ttl: body.duration || 0 }]);
    if (!res.added) return fail("Invalid value");
    save();
    return { success: true };
  }),
);

route(
  "POST",
  "/keys/:siteKey/unblock-ip",
  withKey(({ key, body }) => {
    const value = body?.ip || body?.value;
    if (!value) return fail("Missing value");
    const entry = normalizeEntry(...legacyEntry(body.type || "ip", value));
    const list = state.lists.find(
      (l) => l.id === `blk_${ruleOwner(key.siteKey)}`,
    );
    if (list && entry)
      list.items = list.items.filter(
        (i) => !(i.kind === entry[0] && i.value === entry[1]),
      );
    save();
    return { success: true };
  }),
);

route("GET", "/keys/:siteKey/blocked-ips", ({ params }) => {
  const list = state.lists.find(
    (l) => l.id === `blk_${ruleOwner(params.siteKey)}`,
  );
  return (list ? listDetail(list).items : []).map((item) => ({
    ip: item.value,
    type: { org: "asn", visitor: "device" }[item.kind] ?? item.kind,
    permanent: !item.expires,
    expires: item.expires,
  }));
});

route(
  "GET",
  "/keys/:siteKey/analytics",
  withKey(({ key, query }) => accounts.events.analytics(key.siteKey, query)),
);

route(
  "GET",
  "/keys/:siteKey/analytics/insights",
  withKey(({ key, query }) => accounts.events.hourly(key.siteKey, query)),
);

route(
  "GET",
  "/keys/:siteKey/bots",
  withKey(async ({ key, query }) => {
    const opts = queryOpts(query);
    const config = strictActive(key.strictUntil)
      ? strictConfig(key.config)
      : key.config;
    const found = await bots(key.siteKey, opts, retention(), {
      rules: liveRules(key.siteKey).filter((r) => !isAccountRule(r)),
      revisions: ruleRevisions(key.siteKey).toReversed(),
    });
    return {
      ...found,
      bots: found.bots.map((bot) => ({
        ...bot,
        setting: bot.block ? null : stopsBot(config, bot.marks),
        ips: botIps(key.siteKey, bot.id, opts, retention()),
      })),
    };
  }),
);

const SOURCE_KINDS = { ip: "ip", network: "asn", country: "country" };
const blockedOn = (sk) =>
  new Set(
    (state.lists.find((l) => l.id === `blk_${ruleOwner(sk)}`)?.items ?? [])
      .filter((i) => !i.expires || i.expires > Date.now())
      .map((i) => `${i.kind}:${i.value}`),
  );

route(
  "GET",
  "/keys/:siteKey/bots/:id/sources",
  withKey(({ key, params, query }) => {
    const kind = SOURCE_KINDS[query.get("by")];
    if (!kind) return fail("Unknown source");
    const all = botSources(
      key.siteKey,
      params.id,
      kind,
      { ...queryOpts(query), passed: query.get("passed") === "true" },
      retention(),
    );
    const page = Math.max(1, Number(query.get("page")) || 1);
    const limit = Number(query.get("limit")) || 50;
    const held = blockedOn(key.siteKey);
    return {
      total: all.length,
      page,
      limit,
      rows: all.slice((page - 1) * limit, page * limit).map((row) => ({
        ...row,
        country: kind === "country" ? row.value : row.country,
        blocked: held.has(`${kind}:${row.value}`),
      })),
    };
  }),
);

route(
  "POST",
  "/keys/:siteKey/bots/:id/blocks",
  withKey(({ key, params, body }) => {
    const kind = SOURCE_KINDS[body?.by];
    if (!kind) return fail("Unknown source");
    const list = ensureBlocklist(key.siteKey);
    if (body.action === "unblock") {
      const back = (body.restore ?? []).filter(
        ({ previous: p }) => !p.expiresAt || p.expiresAt > Date.now(),
      );
      const gone = new Set([
        ...(body.values ?? []),
        ...(body.restore ?? []).map((r) => r.value),
      ]);
      if (!gone.size) return fail("Pass the values to unblock");
      list.items = list.items.filter(
        (i) => !(i.kind === kind && gone.has(i.value)),
      );
      addItems(
        list,
        back.map(({ value, previous }) => ({
          kind,
          value,
          ttl: previous.expiresAt
            ? (previous.expiresAt - Date.now()) / 1000
            : 0,
          note: previous.note,
        })),
      );
      save();
      return { success: true, applied: gone.size };
    }
    const held = new Map(
      list.items
        .filter(
          (i) => i.kind === kind && (!i.expires || i.expires > Date.now()),
        )
        .map((i) => [i.value, i]),
    );
    const values =
      body.values ??
      botSources(key.siteKey, params.id, kind, body, retention())
        .filter((row) => !held.has(row.value))
        .slice(0, 10_000)
        .map((row) => row.value);
    if (!values.length) return fail("All of them are already blocked");
    const note = `Bot: ${botName(params.id)}`;
    addItems(
      list,
      values.map((value) => ({
        kind,
        value,
        ttl: body.expires || 0,
        note,
      })),
    );
    save();
    return {
      success: true,
      applied: values.length,
      changed: values.map((value) => {
        const was = held.get(value);
        return {
          value,
          previous: was
            ? { action: "block", expiresAt: was.expires, note: was.note }
            : null,
        };
      }),
      skipped: [],
    };
  }),
);

route(
  "GET",
  "/keys/:siteKey/analytics/top",
  withKey(({ key, query }) => accounts.events.top(key.siteKey, query)),
);

route(
  "GET",
  "/keys/:siteKey/events",
  withKey(({ key, query }) => {
    const page = accounts.events.list(key.siteKey, query);
    return query.get("lists") === "true"
      ? {
          ...page,
          events: page.events.map((e) =>
            accounts.withLists({ site_key: key.siteKey, ...e }),
          ),
        }
      : page;
  }),
);

route(
  "GET",
  "/keys/:siteKey/events/sample",
  withKey(({ key, query }) => {
    const opts = queryOpts(query);
    const { range, series } = overview(key.siteKey, opts, retention());
    const { from, to } = range;
    const span = (to - from) / 12;
    const totals = Array(12).fill(0);
    for (const row of series) {
      const at = Math.floor((row.b - from) / span);
      if (at >= 0 && at < 12)
        totals[at] +=
          row.challenges + row.solved + row.failed + row.blocked + row.limited;
    }
    return {
      from,
      to,
      windows: totals.map((total, i) => {
        const { events } = listEvents(
          key.siteKey,
          {
            ...opts,
            from: from + i * span,
            to: from + (i + 1) * span,
            limit: 100,
          },
          retention(),
        );
        return { total: Math.max(total, events.length), events };
      }),
    };
  }),
);

const EXPORT_COLUMNS = [
  "time",
  "id",
  "ts",
  "type",
  "outcome",
  "reason",
  "ip",
  "country",
  "asn",
  "asn_org",
  "city",
  "ua",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "fp",
  "protocol",
  "solve_ms",
  "score",
  "verdict",
  "agent",
  "agent_confidence",
  "agent_verified",
  "flags",
  "rule",
  "token_id",
];

const csvCell = (v) => {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join(" ") : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

route(
  "GET",
  "/keys/:siteKey/events/export",
  withKey(({ key, query }) => {
    const format = query.get("format") ?? "csv";
    if (format === "sqlite" || format === "duckdb")
      return fail("The demo can only export CSV and NDJSON");
    const csv = format === "csv";
    const whole = query.get("keys") === "all";
    const columns = whole ? ["site_key", ...EXPORT_COLUMNS] : EXPORT_COLUMNS;
    const rows = [];
    const paged = new URLSearchParams(query);
    paged.set("limit", 200);
    while (rows.length < 5000) {
      const page = accounts.events.list(key.siteKey, paged);
      rows.push(...page.events);
      if (!page.next) break;
      paged.set("cursor", page.next);
    }
    const lines = rows.map((e) =>
      csv
        ? columns
            .map((c) =>
              csvCell(c === "time" ? new Date(e.ts).toISOString() : e[c]),
            )
            .join(",")
        : JSON.stringify(e),
    );
    if (csv) lines.unshift(columns.join(","));
    const day = new Date(rows.at(-1)?.ts ?? Date.now())
      .toISOString()
      .slice(0, 10);
    return {
      export: true,
      body: `${lines.join("\n")}\n`,
      type: csv
        ? "text/csv; charset=utf-8"
        : "application/x-ndjson; charset=utf-8",
      filename: `cap-${key.siteKey}-events-${day}.${csv ? "csv" : "ndjson"}`,
    };
  }),
);

route("GET", "/keys/:siteKey/events/:id", ({ params, query }) => {
  if (!findKey(params.siteKey)) return fail("Event not found");
  const keys =
    query.get("keys") === "all"
      ? (describeProject(params.siteKey)?.keys ?? []).map((k) => k.siteKey)
      : [params.siteKey];
  for (const sk of keys) {
    const found =
      eventDetail(sk, params.id) ?? accounts.eventDetail(sk, params.id);
    if (found)
      return {
        ...found,
        event: accounts.withLists({ ...found.event, site_key: sk }),
      };
  }
  return fail("Event not found");
});

route(
  "GET",
  "/keys/:siteKey/rules",
  withKey(({ key }) => rulesOut(keyRules(key.siteKey))),
);

const previewValue = (c, e) => {
  if (c.field === "header" || c.field.endsWith("_velocity")) return null;
  if (c.field === "visitor") return e.fp;
  if (c.field === "flag")
    return (e.flags ?? []).filter((f) => !f.startsWith("rule:"));
  return e[c.field];
};

const inPreviewList = (id, e) => {
  const list = state.lists.find((l) => l.id === id);
  const now = Date.now();
  return (list?.items ?? []).some((i) => {
    if (i.expires && i.expires <= now) return false;
    const v = String(i.value).toLowerCase();
    if (i.kind === "ip") return e.ip?.toLowerCase() === v;
    if (i.kind === "cidr") {
      const parsed = parseCidr(i.value);
      return !!(parsed && e.ip && ipInCidr(e.ip, parsed));
    }
    if (i.kind === "asn") return String(e.asn) === v;
    if (i.kind === "org") return e.asn_org?.toLowerCase() === v;
    if (i.kind === "country") return e.country?.toLowerCase() === v;
    if (i.kind === "ua") return !!e.ua?.toLowerCase().includes(v);
    if (i.kind === "visitor") return e.fp === i.value;
    if (i.kind === "origin" || i.kind === "lang")
      return !!e[i.kind] && inEntry(i.kind, e[i.kind], v);
    return false;
  });
};

const previewTest = (c, e) => {
  const v = previewValue(c, e);
  if (c.op === "exists") return v != null && v !== "";
  if (c.op === "not_exists") return v == null || v === "";
  if (c.op === "is_true") return v === true;
  if (c.op === "is_false") return v !== true;
  if (c.op === "in_list") return inPreviewList(c.value, e);
  if (c.op === "not_in_list") return !inPreviewList(c.value, e);
  if (c.op === "has" || c.op === "not_has") {
    const flags = v ?? [];
    const found = c.value.endsWith("*")
      ? flags.some((f) => f.startsWith(c.value.slice(0, -1)))
      : flags.includes(c.value);
    return c.op === "has" ? found : !found;
  }
  if (v == null || v === "")
    return c.op === "neq" || c.op === "not_in" || c.op === "not_contains";
  if (RULE_FIELDS[c.field]?.type === "number") {
    const n = Number(v);
    if (c.op === "eq") return n === c.value;
    if (c.op === "neq") return n !== c.value;
    if (c.op === "gt") return n > c.value;
    if (c.op === "gte") return n >= c.value;
    if (c.op === "lt") return n < c.value;
    if (c.op === "lte") return n <= c.value;
    return false;
  }
  const lower = String(v).toLowerCase();
  const want = Array.isArray(c.value) ? "" : String(c.value).toLowerCase();
  if (c.op === "eq") return lower === want;
  if (c.op === "neq") return lower !== want;
  if (c.op === "contains") return lower.includes(want);
  if (c.op === "not_contains") return !lower.includes(want);
  if (c.op === "starts_with") return lower.startsWith(want);
  if (c.op === "matches") {
    try {
      return new RegExp(c.value, "i").test(String(v));
    } catch {
      return false;
    }
  }
  if (c.op === "in" || c.op === "not_in") {
    const found = c.value.some((x) => {
      if (x.toLowerCase() === lower) return true;
      const parsed = x.includes("/") && parseCidr(x);
      return !!(parsed && c.field === "ip" && ipInCidr(String(v), parsed));
    });
    return c.op === "in" ? found : !found;
  }
  return false;
};

const requestOnly = (group) =>
  group.conditions.every((c) => RULE_FIELDS[c.field]?.stage === "request");

const groupHits = (group, e) =>
  group.match === "any"
    ? group.conditions.some((c) => previewTest(c, e))
    : group.conditions.every((c) => previewTest(c, e));

const previewHits = (rule, e, stage) =>
  groupHits(rule, e) &&
  !rule.unless?.some(
    (group) =>
      (stage !== "challenge" || requestOnly(group)) && groupHits(group, e),
  );

const PREVIEW_UNSEEN = new Set(["header", "ip_velocity", "visitor_velocity"]);

const acceptedTokens = (siteKey, tokens) =>
  new Set(
    tokens.length
      ? listEvents(
          siteKey,
          {
            range: "30d",
            filters: [
              { field: "type", neg: false, value: "siteverify" },
              { field: "outcome", neg: false, value: "pass" },
              ...tokens.map((value) => ({
                field: "token_id",
                neg: false,
                value,
              })),
            ],
            limit: 200,
          },
          retention(),
        ).events.map((e) => e.token_id)
      : [],
  );

const previewVerified = (siteKey, passes) => {
  const picked = passes
    .toSorted(([a], [b]) => (a.token_id < b.token_id ? -1 : 1))
    .slice(0, 200);
  const accepted = acceptedTokens(
    siteKey,
    picked.map(([e]) => e.token_id),
  );
  const hits = picked.filter(([e]) => accepted.has(e.token_id));
  const sum = (list) => list.reduce((n, [, w]) => n + w, 0);
  return {
    checked: picked.length,
    accepted: hits.length,
    estimate: Math.round(
      picked.length ? (sum(passes) * sum(hits)) / sum(picked) : 0,
    ),
  };
};

const returnedVisitors = (siteKey, id, range) => {
  const span = range === "30d" ? "7d" : range;
  const find = (filters) =>
    listEvents(
      siteKey,
      {
        range: span,
        filters: filters.map(([field, value]) => ({
          field,
          neg: false,
          value,
        })),
        limit: 200,
      },
      retention(),
    ).events;
  const blocked = new Map();
  for (const e of find([
    ["rule", id],
    ["outcome", "block"],
  ]))
    if (e.ip) blocked.set(`${e.ip} ${e.ua}`, e);
  const passes = blocked.size
    ? find([
        ["type", "redeem"],
        ["outcome", "pass"],
        ...[...new Set([...blocked.values()].map((e) => e.ip))].map((ip) => [
          "ip",
          ip,
        ]),
      ]).filter((e) => blocked.get(`${e.ip} ${e.ua}`)?.ts < e.ts)
    : [];
  const accepted = acceptedTokens(
    siteKey,
    passes.map((e) => e.token_id).filter(Boolean),
  );
  return {
    from: overview(siteKey, { range: span }, retention()).range.from,
    visitors: blocked.size,
    verified: new Set(
      passes
        .filter((e) => accepted.has(e.token_id))
        .map((e) => `${e.ip} ${e.ua}`),
    ).size,
  };
};

function simulatePreview(rules, sample) {
  const per = new Map(
    rules.map((r) => [
      r.id,
      {
        matched: 0,
        decided: 0,
        stages: { challenge: 0, redeem: 0 },
        outcomes: { pass: 0, fail: 0, block: 0, limit: 0 },
        changes: { blocked: 0, unblocked: 0 },
        estimate: { matched: 0, blocked: 0, unblocked: 0 },
        ips: new Set(),
        visitors: new Set(),
        top: { ip: new Map(), country: new Map(), asn_org: new Map() },
        examples: [],
        passes: [],
      },
    ]),
  );
  const totals = {
    events: 0,
    block: 0,
    allow: 0,
    flag: 0,
    harder: 0,
    blocked: 0,
    unblocked: 0,
  };
  for (const [e, w] of sample) {
    const stage = e.type === "redeem" ? "redeem" : "challenge";
    totals.events += w;
    const lifted = e.outcome === "block" && e.reason !== "rate_limited";
    const passed = e.outcome !== "block" && e.outcome !== "limit";
    let action = null;
    let flagged = false;
    let harder = false;
    for (const rule of rules) {
      if (stage === "challenge" && !requestOnly(rule)) continue;
      if (isAccountRule(rule)) continue;
      if (!previewHits(rule, e, stage)) continue;
      const c = per.get(rule.id);
      c.matched++;
      c.estimate.matched += w;
      c.stages[stage]++;
      if (c.outcomes[e.outcome] != null) c.outcomes[e.outcome]++;
      if (e.ip) c.ips.add(e.ip);
      if (e.fp) c.visitors.add(e.fp);
      for (const f of ["ip", "country", "asn_org"])
        if (e[f]) c.top[f].set(e[f], (c.top[f].get(e[f]) ?? 0) + 1);
      if (c.examples.length < 5) c.examples.push(e);
      if (stage === "redeem" && e.outcome === "pass" && e.token_id)
        c.passes.push([e, w]);
      if (action || rule.enabled === false) continue;
      c.decided++;
      if (rule.action === "flag") flagged = true;
      else if (rule.action === "harder") harder = true;
      else {
        action = rule.action;
        if (action === "block" && passed) {
          c.changes.blocked++;
          c.estimate.blocked += w;
        }
        if (action === "allow" && lifted) {
          c.changes.unblocked++;
          c.estimate.unblocked += w;
        }
      }
    }
    if (action === "block") totals.block += w;
    if (action === "allow") totals.allow += w;
    if (flagged) totals.flag += w;
    if (harder) totals.harder += w;
    if (action === "block" && passed) totals.blocked += w;
    const ruleBlocked = e.outcome === "block" && e.reason?.startsWith("rule:");
    if ((action === "allow" && lifted) || (ruleBlocked && action !== "block"))
      totals.unblocked += w;
  }
  for (const k of Object.keys(totals)) totals[k] = Math.round(totals[k]);
  return { per, totals };
}

route(
  "POST",
  "/keys/:siteKey/rules/preview",
  withKey(({ key, body }) => {
    const { rules, error } = validateRules(body?.rules);
    if (error) return fail(error);
    const lists = new Set(
      state.lists.filter((l) => usable(key.siteKey, l)).map((l) => l.id),
    );
    const missing = rules.find((r) =>
      ruleConditions(r).some(
        (c) => RULE_FIELDS[c.field]?.type === "list" && !lists.has(c.value),
      ),
    );
    if (missing)
      return fail(
        `Rule "${missing.name}" uses a list that isn't in this key's project`,
      );
    const range = body?.range ?? "24h";
    const span = overview(key.siteKey, { range }, retention()).range;
    const windows = 12;
    const step = Math.ceil((span.to - span.from) / windows);
    const sample = [];
    const kinds = [
      [{ field: "type", neg: false, value: "redeem" }],
      [
        { field: "type", neg: false, value: "challenge" },
        { field: "outcome", neg: false, value: "block" },
        { field: "outcome", neg: false, value: "limit" },
      ],
    ];
    for (let i = 0; i < windows; i++) {
      const from = span.from + i * step;
      const to = Math.min(span.to, from + step);
      for (const filters of kinds) {
        const { events } = listEvents(
          key.siteKey,
          { from, to, filters, limit: 250 },
          retention(),
        );
        if (!events.length) continue;
        const total = overview(key.siteKey, { from, to, filters }, retention())
          .summary.total;
        const w = Math.max(1, total / events.length);
        for (const e of events) sample.push([e, w]);
      }
    }
    sample.sort((a, b) => b[0].ts - a[0].ts);
    const draft = simulatePreview(rules, sample);
    const saved = simulatePreview(state.rules[key.siteKey] ?? [], sample);
    const topOf = (m) =>
      [...m]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, n]) => ({ value, n }));
    return {
      range: { from: span.from, to: span.to },
      sampled: sample.length,
      estimated: sample.some(([, w]) => w > 1),
      ipMasked: state.settings.analytics.ipMode !== "full",
      rules: rules.map((r) => {
        const c = draft.per.get(r.id);
        return {
          id: r.id,
          name: r.name,
          action: r.action,
          enabled: r.enabled !== false,
          stage: isAccountRule(r)
            ? "account"
            : requestOnly(r)
              ? "challenge"
              : "redeem",
          unseen: [
            ...new Set(
              ruleConditions(r)
                .map((x) => x.field)
                .filter((f) => PREVIEW_UNSEEN.has(f)),
            ),
          ],
          matched: c.matched,
          decided: c.decided,
          stages: c.stages,
          outcomes: c.outcomes,
          changes: c.changes,
          estimate: {
            matched: Math.round(c.estimate.matched),
            blocked: Math.round(c.estimate.blocked),
            unblocked: Math.round(c.estimate.unblocked),
          },
          ips: c.ips.size,
          visitors: c.visitors.size,
          top: {
            ip: topOf(c.top.ip),
            country: topOf(c.top.country),
            asn_org: topOf(c.top.asn_org),
          },
          examples: c.examples,
          verified: previewVerified(key.siteKey, c.passes),
        };
      }),
      totals: { draft: draft.totals, saved: saved.totals },
    };
  }),
);

route(
  "PUT",
  "/keys/:siteKey/strict",
  withKey(({ key, body }) => {
    key.strictUntil = Date.now() + body.hours * 3_600_000;
    return { success: true, strictUntil: key.strictUntil };
  }),
);

route(
  "DELETE",
  "/keys/:siteKey/strict",
  withKey(({ key }) => {
    key.strictUntil = null;
    return { success: true };
  }),
);

route(
  "GET",
  "/keys/:siteKey/analytics/unchecked-sites",
  withKey(() => ({ sites: [] })),
);

route(
  "GET",
  "/keys/:siteKey/analytics/checks",
  withKey(({ key, query }) => {
    const range = query.get("range") ?? "7d";
    const base = overview(
      key.siteKey,
      { range, filters: [{ field: "type", neg: false, value: "redeem" }] },
      retention(),
    );
    const span = base.range.to - base.range.from;
    const prevWin = { from: base.range.from - span, to: base.range.from };
    const dims = ["flag", "agent"];
    const now = topDimensions(
      key.siteKey,
      { range, dims, limit: 100 },
      retention(),
    );
    const before = topDimensions(
      key.siteKey,
      { ...prevWin, dims, limit: 100 },
      retention(),
    );
    const total = (b) =>
      b.challenges + b.solved + b.failed + b.blocked + b.limited + b.verified;
    const build = (dim) => {
      const prev = new Map((before[dim] ?? []).map((r) => [r.value, r.n]));
      const out = {};
      const rows = (now[dim] ?? []).filter(
        (row) => dim !== "flag" || !String(row.value).startsWith("rule:"),
      );
      const series = eachSeries(
        key.siteKey,
        range,
        rows.map((row) => ({ field: dim, neg: false, value: row.value })),
        retention(),
      );
      for (const [i, row] of rows.entries())
        out[row.value] = {
          n: row.n,
          blocked: row.blocked ?? 0,
          previous: prev.get(row.value) ?? 0,
          series: series[i].map(total),
        };
      for (const [value, n] of prev) {
        if (out[value] || (dim === "flag" && value.startsWith("rule:")))
          continue;
        out[value] = {
          n: 0,
          blocked: 0,
          previous: n,
          series: base.series.map(() => 0),
        };
      }
      return out;
    };
    return {
      range: base.range,
      attempts: {
        current: base.summary.total,
        previous: base.previous.total,
      },
      flags: build("flag"),
      agents: build("agent"),
    };
  }),
);

route("GET", "/lists/:id/hits", ({ params, query }) => {
  const list = state.lists.find((l) => l.id === params.id);
  if (!list) return fail("List not found");
  const range = query.get("range") ?? "7d";
  const columns = { ip: "ip", asn: "asn", country: "country", visitor: "fp" };
  const grouped = { org: "asn_org", origin: "origin", lang: "lang" };
  const now = Date.now();
  const wanted = query.get("entries")?.split("\n");
  const live = (list.items ?? []).filter((i) => !i.expires || i.expires > now);
  const items = live
    .filter((i) => !wanted || wanted.includes(`${i.kind}:${i.value}`))
    .slice(0, 1000);
  const byKind = new Map();
  for (const i of items) {
    if (!columns[i.kind] && !grouped[i.kind]) continue;
    byKind.set(i.kind, [...(byKind.get(i.kind) ?? []), String(i.value)]);
  }
  const hits = {};
  const add = (key, row) => {
    const cur = hits[key] ?? { n: 0, blocked: 0 };
    cur.n += row.n;
    cur.blocked += row.blocked ?? 0;
    hits[key] = cur;
  };
  let span = null;
  for (const key of state.keys) {
    for (const [kind, values] of byKind) {
      const dim = grouped[kind];
      if (dim) {
        const wanted = new Set(values.map((v) => v.toLowerCase()));
        const top = topDimensions(
          key.siteKey,
          { range, dims: [dim], limit: 100 },
          retention(),
        );
        for (const row of top[dim] ?? []) {
          const value = String(row.value).toLowerCase();
          const entry =
            kind === "org"
              ? wanted.has(value) && value
              : [...wanted].find((v) => inEntry(kind, value, v));
          if (entry) add(`${kind}:${entry}`, row);
        }
        continue;
      }
      const field = columns[kind];
      const top = topDimensions(
        key.siteKey,
        {
          range,
          filters: values.map((value) => ({ field, neg: false, value })),
          dims: [field],
          limit: 100,
        },
        retention(),
      );
      for (const row of top[field] ?? []) add(`${kind}:${row.value}`, row);
    }
    span ??= overview(key.siteKey, { range }, retention()).range;
  }
  return {
    range: { from: span?.from ?? now, to: span?.to ?? now },
    counted: items.filter(
      (i) => !["cidr", "ua", "email_domain"].includes(i.kind),
    ).length,
    total: live.length,
    uncounted: [
      ...new Set(
        items.map((i) => i.kind).filter((k) => k === "cidr" || k === "ua"),
      ),
    ],
    hits,
  };
});

route(
  "GET",
  "/keys/:siteKey/analytics/movers",
  withKey(({ key, query }) => {
    const opts = queryOpts(query);
    const range = opts.range ?? "24h";
    const dims = [
      "country",
      "asn_org",
      "flag",
      "agent",
      "reason",
      "browser",
      "rule",
    ];
    const cur = overview(key.siteKey, { ...opts, range }, retention());
    const span = cur.range.to - cur.range.from;
    const prevWin = { from: cur.range.from - span, to: cur.range.from };
    const nowTop = topDimensions(
      key.siteKey,
      { ...opts, range, dims, limit: 50 },
      retention(),
    );
    const prevTop = topDimensions(
      key.siteKey,
      { ...opts, range: undefined, ...prevWin, dims, limit: 50 },
      retention(),
    );
    const total = cur.summary.total;
    const previousTotal = cur.previous.total;
    const scale = previousTotal ? total / previousTotal : 1;
    const out = [];
    for (const dim of dims) {
      const current = nowTop[dim] ?? [];
      const previous = new Map((prevTop[dim] ?? []).map((r) => [r.value, r]));
      const prevFloor =
        previous.size < 50
          ? 0
          : Math.min(...[...previous.values()].map((r) => r.n));
      const consider = (value, c, p0) => {
        if (
          (dim === "flag" && /^(rule|agent):/.test(value)) ||
          (dim === "reason" && String(value).startsWith("rule:"))
        )
          return;
        const n = c?.n ?? 0;
        const p = p0?.n ?? prevFloor;
        if (Math.max(n, p) < 20) return;
        const expected = p * scale;
        const score = (n - expected) / Math.sqrt(expected + n + 1);
        if (Math.abs(score) < 3) return;
        const label = c?.label ?? p0?.label;
        out.push({
          dim,
          value,
          ...(label != null && { label }),
          n,
          previous: p,
          expected: Math.round(expected),
          change: p0 && p ? n / p - 1 : null,
          blocked: c?.blocked ?? 0,
          score: Math.round(score * 10) / 10,
        });
      };
      const listed = new Set(current.map((r) => r.value));
      for (const r of current) consider(r.value, r, previous.get(r.value));
      if (current.length < 50)
        for (const r of previous.values())
          if (!listed.has(r.value)) consider(r.value, null, r);
    }
    out.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
    return {
      range: { from: cur.range.from, to: cur.range.to },
      total,
      previousTotal,
      movers: out.slice(0, 12),
    };
  }),
);

route(
  "GET",
  "/keys/:siteKey/rules/stats",
  withKey(({ key, query }) => {
    const range = query.get("range") ?? "24h";
    const rules = state.rules[key.siteKey] ?? [];
    const top = topDimensions(
      key.siteKey,
      { range, dims: ["rule", "flag"], limit: 100 },
      retention(),
    );
    const viaRule = new Set(top.rule.map((r) => r.value));
    const ids = new Set([
      ...rules.map((r) => r.id),
      ...viaRule,
      ...top.flag
        .filter((f) => f.value.startsWith("rule:"))
        .map((f) => f.value.slice(5)),
    ]);
    const hitsOf = (b) =>
      b.challenges +
      b.solved +
      b.failed +
      b.blocked +
      b.limited +
      b.verified +
      (b.other ?? 0);
    let span = null;
    const out = {};
    for (const id of ids) {
      const action = rules.find((r) => r.id === id)?.action;
      const flagged = action === "flag" || (!action && !viaRule.has(id));
      const filters = [
        flagged
          ? { field: "flag", neg: false, value: `rule:${id}` }
          : { field: "rule", neg: false, value: id },
      ];
      const o = overview(key.siteKey, { range, filters }, retention());
      span = o.range;
      const series = o.series.map(hitsOf);
      const hits = series.reduce((a, b) => a + b, 0);
      const firstAt = series.findIndex((n) => n > 0);
      const { failed, blocked, limited } = o.summary;
      out[id] = {
        hits,
        previous: o.previous.total,
        outcomes: {
          pass: Math.max(0, hits - failed - blocked - limited),
          fail: failed,
          block: blocked,
          limit: limited,
        },
        ips: o.summary.ips,
        visitors: o.summary.clients,
        first: firstAt >= 0 ? o.series[firstAt].b : null,
        last: hits
          ? (listEvents(key.siteKey, { range, filters, limit: 1 }, retention())
              .events[0]?.ts ?? null)
          : null,
        series,
        ...(!action && { removed: true }),
        ...(action === "block" &&
          ["7d", "30d"].includes(range) && {
            returned: returnedVisitors(key.siteKey, id, range),
          }),
      };
    }
    span ??= overview(key.siteKey, { range }, retention()).range;
    if (key.siteKey === ACCOUNT_KEY) {
      const width = span.to - span.from;
      for (const e of accountData().events) {
        const stats = out[e.rule];
        if (!stats || e.ts >= span.to || e.ts < span.from - width) continue;
        if (e.ts < span.from) {
          stats.previous++;
          continue;
        }
        stats.hits++;
        stats.series[Math.floor((e.ts - span.from) / span.bucket)]++;
        stats.first = Math.min(stats.first ?? e.ts, e.ts);
        stats.last = Math.max(stats.last ?? 0, e.ts);
      }
    }
    return {
      range: span,
      rules: out,
    };
  }),
);

route(
  "GET",
  "/keys/:siteKey/events/:id/context",
  withKey(({ key, params }) => {
    const id = decodeURIComponent(params.id);
    const detail =
      eventDetail(key.siteKey, id) ?? accounts.eventDetail(key.siteKey, id);
    if (!detail?.event) return fail("Event not found");
    const e = detail.event;
    const retain = retention();
    const to = Date.now() + MIN;
    const from = to - retain * 86_400_000;
    const week = to - 7 * 86_400_000;
    const footprint = (field, value, since) => {
      if (value == null || value === "") return null;
      const filters = [{ field, neg: false, value: String(value) }];
      const o = overview(key.siteKey, { from: since, to, filters }, retain);
      if (!o.summary.total) return null;
      const seen = o.series.filter((b) => hitsOf(b) > 0);
      const s = o.summary;
      return {
        total: s.total,
        blocked: s.blocked,
        limited: s.limited,
        failed: s.failed,
        solved: s.solved,
        flagged: s.flagged,
        ips: s.ips,
        visitors: s.clients,
        avgSolve: s.avg_solve || null,
        first: seen[0]?.b ?? e.ts,
        last: Math.max(e.ts, seen.at(-1)?.b ?? e.ts),
      };
    };
    const hitsOf = (b) =>
      b.challenges +
      b.solved +
      b.failed +
      b.blocked +
      b.limited +
      b.verified +
      (b.other ?? 0);
    const ip = footprint("ip", e.ip, from);
    const network = e.asn ? footprint("asn", e.asn, week) : null;
    const keyWeek = overview(key.siteKey, { from: week, to }, retain).summary;
    const weekTotal = e.asn ? keyWeek.total : 0;
    const HOUR = 3_600_000;
    const filters = [{ field: "ip", neg: false, value: e.ip }];
    const outcomes = (step, count) => {
      const end = (Math.floor(e.ts / step) + 1) * step;
      const start = end - count * step;
      const buckets = Array.from({ length: count }, (_, i) => ({
        b: start + i * step,
        allowed: 0,
        flagged: 0,
        blocked: 0,
        failed: 0,
      }));
      let total = 0;
      for (const b of overview(
        key.siteKey,
        { from: start, to: end, filters },
        retain,
      ).series) {
        const bucket = buckets[Math.floor((b.b - start) / step)];
        if (!bucket) continue;
        const flagged = b.flagged ?? 0;
        bucket.allowed += Math.max(0, b.solved - flagged);
        bucket.flagged += flagged;
        bucket.blocked += b.blocked + b.limited;
        bucket.failed += b.failed;
        total += b.solved + b.blocked + b.limited + b.failed;
      }
      return { step, total, buckets };
    };
    const day = e.ip && outcomes(HOUR, 24);
    const recent =
      e.ip && listEvents(key.siteKey, { from, to, filters, limit: 50 }, retain);
    const activity = e.ip
      ? {
          day: day.total,
          chart: day.total > 1 ? day : outcomes(24 * HOUR, 30),
          events: recent.events,
          more: !!recent.next,
        }
      : null;
    const lists = state.lists
      .filter((l) => usable(key.siteKey, l))
      .map((l) => {
        const hit = (l.items ?? []).find(
          (i) =>
            (i.kind === "ip" && i.value === e.ip) ||
            (i.kind === "asn" && Number(i.value) === e.asn) ||
            (i.kind === "country" && i.value === e.country) ||
            (i.kind === "visitor" && i.value === e.fp),
        );
        return (
          hit && { id: l.id, name: l.name, kind: hit.kind, value: hit.value }
        );
      })
      .filter(Boolean);
    const rules = (state.rules[key.siteKey] ?? [])
      .filter((r) =>
        r.conditions.some(
          (c) =>
            (c.field === "country" && c.op === "eq" && c.value === e.country) ||
            (c.field === "list" && lists.some((l) => l.id === c.value)),
        ),
      )
      .map((r) => ({
        id: r.id,
        name: r.name,
        action: r.action,
        enabled: r.enabled !== false,
      }));
    return {
      ip: ip && { ...ip, keys: 1 },
      network: network && {
        ...network,
        asn: e.asn,
        asn_org: e.asn_org,
        share: weekTotal ? network.total / weekTotal : null,
      },
      visitor: footprint("fp", e.fp, from),
      activity,
      avgSolve: keyWeek.avg_solve || null,
      lists,
      rules,
      window: { from, to, networkFrom: week },
    };
  }),
);

route(
  "PUT",
  "/keys/:siteKey/rules",
  withKey(({ key, body }) => {
    const { rules, error } = validateRules(body?.rules);
    if (error) return fail(error);
    const lists = new Set(
      state.lists.filter((l) => usable(key.siteKey, l)).map((l) => l.id),
    );
    const missing = rules.find((r) =>
      ruleConditions(r).some(
        (c) => RULE_FIELDS[c.field]?.type === "list" && !lists.has(c.value),
      ),
    );
    if (missing)
      return fail(
        `Rule "${missing.name}" uses a list that isn't in this key's project`,
      );
    const metrics = new Set(
      [...METRIC_PRESETS, ...(state.accounts?.metrics ?? [])].map(
        (m) => `metric:${m.id}`,
      ),
    );
    const stray = rules.find((r) =>
      ruleConditions(r).some(
        (c) => c.field.startsWith("metric:") && !metrics.has(c.field),
      ),
    );
    if (stray)
      return fail(`Rule "${stray.name}" uses a metric that doesn't exist`);
    const account = rulesIn(rules, "project");
    const kept =
      account.length || body?.clearAccountRules
        ? 0
        : scopedRules(key.siteKey, "project").length;
    setScopedRules(key.siteKey, "key", rulesIn(rules, "key"));
    if (!kept) setScopedRules(key.siteKey, "project", account);
    save();
    return {
      success: true,
      rules: rulesOut(keyRules(key.siteKey)),
      revision: ruleRevisions(key.siteKey).at(-1).n,
      ...(kept && { keptAccountRules: kept }),
    };
  }),
);

route("GET", "/policy/catalog", () => ({
  fields: RULE_FIELDS,
  ops: OPS,
  actions: ACTIONS,
  signals: SIGNAL_GROUPS,
  defaultOff: [...DEFAULT_OFF_SIGNALS],
  agents: KNOWN_AGENTS,
  signedAgents: [...SIGNED_AGENTS],
  risk,
  listKinds: ENTRY_KINDS,
  webhookTriggers: WEBHOOK_TRIGGERS,
  webhookInstanceTriggers: INSTANCE_TRIGGERS,
  webhookDigests: [0, 60, 300, 900, 3600],
  webhookMinCounts: [0, 5, 10, 25, 50, 100, 500],
  webhookServices: Object.entries(WEBHOOK_SERVICES).map(
    ([id, { name, blurb, fields, mail }]) => ({
      id,
      name,
      blurb,
      fields,
      ...(mail && !signIn().mail && { off: true }),
    }),
  ),
}));

route("GET", "/lists", ({ query }) =>
  state.lists
    .filter((l) => !query.get("project") || usable(query.get("project"), l))
    .map(listSummary)
    .toSorted((a, b) => b.created - a.created),
);

const LIST_KINDS = new Set([
  "user",
  "device",
  "ip",
  "asn",
  "country",
  "ua",
  "email_domain",
  "origin",
  "lang",
  "mixed",
]);

const DISPOSABLE_DOMAINS = [
  "10minutemail.com",
  "20minutemail.com",
  "33mail.com",
  "dispostable.com",
  "emailondeck.com",
  "fakeinbox.com",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxkitten.com",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailnesia.com",
  "mintemail.com",
  "mohmal.com",
  "moakt.com",
  "mytemp.email",
  "sharklasers.com",
  "spamgourmet.com",
  "temp-mail.org",
  "tempail.com",
  "tempmail.dev",
  "tempmailo.com",
  "throwawaymail.com",
  "trashmail.com",
  "yopmail.com",
];

route("POST", "/lists/disposable", () => {
  const id = "l_disposable";
  let list = state.lists.find((l) => l.id === id);
  if (!list) {
    list = {
      id,
      name: "Disposable email domains",
      description:
        "Throwaway email providers from the disposable-email-domains project",
      created: Date.now(),
      items: [],
    };
    state.lists.push(list);
  }
  const now = Date.now();
  list.items = DISPOSABLE_DOMAINS.map((value) => ({
    kind: "email_domain",
    value,
    note: "",
    added: now,
    expires: null,
  }));
  list.source = "disposable";
  list.refreshed = now;
  save();
  return { success: true, id, count: list.items.length };
});

route("POST", "/lists", ({ body }) => {
  const name = String(body?.name ?? "").trim();
  if (!name || name.length > 80)
    return fail("Give the list a name of up to 80 characters");
  const projects = projectGroups();
  const project = body?.project
    ? describeProject(body.project)?.id
    : projects.length === 1 && projects[0].id;
  if (!project)
    return fail(
      body?.project
        ? "Project not found"
        : "A list belongs to one project, and there are several here. Send project with a project ID or a site key from it.",
    );
  if (
    state.lists.some(
      (l) =>
        l.project === project &&
        !/^(blk|chl|alw|frd)_/.test(l.id) &&
        l.name.trim().toLowerCase() === name.toLowerCase(),
    )
  )
    return fail("This project already has a list with this name");
  const list = {
    id: `l_${newHex(5)}`,
    project,
    name,
    description: body?.description?.trim() ?? "",
    created: Date.now(),
    ...(LIST_KINDS.has(body?.kind) && { kind: body.kind }),
    items: [],
  };
  state.lists.push(list);
  if (body?.items?.length) addItems(list, body.items);
  if (body?.url) {
    Object.assign(list, { url: body.url, hours: body.hours ?? 24 });
    fill(list);
  }
  save();
  return { success: true, id: list.id };
});

const withList = (fn) => (ctx) => {
  const list = state.lists.find((l) => l.id === ctx.params.id);
  if (!list) return fail("List not found");
  return fn({ ...ctx, list });
};

route(
  "GET",
  "/lists/:id",
  withList(({ list }) => listDetail(list)),
);

route(
  "PUT",
  "/lists/:id",
  withList(({ list, body }) => {
    if (body?.name != null)
      list.name = String(body.name).trim().slice(0, 80) || list.name;
    if (body?.description != null)
      list.description = String(body.description).slice(0, 300);
    if (body?.hours) list.hours = body.hours;
    if (body?.url === "") {
      delete list.url;
      for (const i of list.items) delete i.downloaded;
    } else if (body?.url && body.url !== list.url) {
      list.url = body.url;
      fill(list);
    }
    save();
    return { success: true };
  }),
);

route(
  "POST",
  "/lists/:id/refresh",
  withList(({ list }) => {
    const done = fill(list);
    save();
    return { success: true, ...done };
  }),
);

route(
  "DELETE",
  "/lists/:id",
  withList(({ list }) => {
    const used = Object.values(state.rules).some((rules) =>
      rules.some(
        (r) =>
          listOf(r) !== list.id &&
          ruleConditions(r).some(
            (c) => RULE_FIELDS[c.field]?.type === "list" && c.value === list.id,
          ),
      ),
    );
    if (used)
      return fail(
        "A rule or custom signal still uses this list. Remove the list from it first.",
      );
    for (const [key, rules] of Object.entries(state.rules))
      state.rules[key] = rules.filter((r) => listOf(r) !== list.id);
    state.lists = state.lists.filter((l) => l !== list);
    save();
    return { success: true };
  }),
);

route(
  "POST",
  "/lists/:id/items",
  withList(({ list, body }) => {
    const res = addItems(list, body?.items);
    save();
    return res;
  }),
);

route(
  "PATCH",
  "/lists/:id/items",
  withList(({ list, body }) => {
    const now = Date.now();
    const missing = [];
    let updated = 0;
    for (const item of body?.items ?? []) {
      const entry = normalizeEntry(item.kind, item.value);
      const hit =
        entry &&
        list.items.find((i) => i.kind === entry[0] && i.value === entry[1]);
      if (!hit || (hit.expires && hit.expires <= now)) {
        missing.push(item.value);
        continue;
      }
      if (item.ttl !== undefined)
        hit.expires = item.ttl ? now + item.ttl * 1000 : null;
      if (item.expires !== undefined) hit.expires = item.expires || null;
      if (item.note !== undefined)
        hit.note = String(item.note ?? "")
          .trim()
          .slice(0, 200);
      updated++;
    }
    save();
    return { success: true, updated, missing };
  }),
);

route(
  "DELETE",
  "/lists/:id/items",
  withList(({ list, body }) => {
    const entries = (body?.items ?? [])
      .map((i) => normalizeEntry(i.kind, i.value))
      .filter(Boolean);
    list.items = list.items.filter(
      (i) => !entries.some(([k, v]) => k === i.kind && v === i.value),
    );
    save();
    return { success: true, removed: entries.length };
  }),
);

for (const [base, scopeOf] of [
  ["/keys/:siteKey/webhooks", (ctx) => ctx.params.siteKey],
  ["/settings/webhooks", () => INSTANCE],
]) {
  const known = (ctx) => scopeOf(ctx) === INSTANCE || findKey(scopeOf(ctx));
  const withHook = (fn) => (ctx) => {
    const scope = scopeOf(ctx);
    const hook = (state.webhooks[scope] ?? []).find(
      (h) => h.id === ctx.params.id,
    );
    if (!hook) return fail("Webhook not found");
    return fn({ ...ctx, scope, hook });
  };

  route("GET", base, (ctx) =>
    known(ctx)
      ? (state.webhooks[scopeOf(ctx)] ?? []).map(publicWebhook)
      : fail("Key not found"),
  );

  route("POST", base, (ctx) => {
    if (!known(ctx)) return fail("Key not found");
    const scope = scopeOf(ctx);
    const { hook, error, field } = validateWebhook(ctx.body, null, scope);
    if (error) return { ...fail(error), field };
    state.webhooks[scope] ??= [];
    const hooks = state.webhooks[scope];
    if (hooks.length >= 10) return fail("You can add at most 10 webhooks here");
    const secret = `whsec_${newBase64Url(24)}`;
    const created = {
      ...hook,
      id: `wh_${newHex(6)}`,
      secret,
      created: Date.now(),
    };
    hooks.push(created);
    save();
    return {
      success: true,
      webhook: publicWebhook(created),
      ...(hook.service === "generic" && { secret }),
    };
  });

  route(
    "PUT",
    `${base}/:id`,
    withHook(({ hook, body, scope }) => {
      const {
        hook: next,
        error,
        field,
      } = validateWebhook({ ...hook, ...body }, hook, scope);
      if (error) return { ...fail(error), field };
      if (next.enabled) delete hook.paused;
      if (next.service === "generic") delete hook.config;
      else delete hook.headers;
      Object.assign(hook, next);
      save();
      return { success: true, webhook: publicWebhook(hook) };
    }),
  );

  route(
    "DELETE",
    `${base}/:id`,
    withHook(({ scope, hook }) => {
      state.webhooks[scope] = state.webhooks[scope].filter((h) => h !== hook);
      delete state.deliveries[hook.id];
      save();
      return { success: true };
    }),
  );

  route(
    "POST",
    `${base}/:id/test`,
    withHook(({ hook, scope }) => {
      const entry = {
        at: Date.now(),
        ms: 60 + Math.floor(Math.random() * 180),
        status: 200,
        ok: true,
        error: null,
        attempt: 0,
        event: "test",
        kind: scope === INSTANCE ? "cap.instance" : "cap.test",
      };
      state.deliveries[hook.id] = [
        entry,
        ...(state.deliveries[hook.id] ?? []),
      ].slice(0, 20);
      save();
      return { ok: true, status: 200, error: null };
    }),
  );

  route(
    "POST",
    `${base}/:id/rotate`,
    withHook(({ hook }) => {
      hook.secret = `whsec_${newBase64Url(24)}`;
      save();
      return {
        success: true,
        webhook: publicWebhook(hook),
        secret: hook.secret,
      };
    }),
  );

  route(
    "POST",
    `${base}/:id/resend`,
    withHook(({ hook, body }) => {
      const entry = {
        at: Date.now(),
        ms: 80 + Math.floor(Math.random() * 160),
        status: 200,
        ok: true,
        error: null,
        attempt: 0,
        event: String(body?.event ?? ""),
        kind: "cap.event",
      };
      state.deliveries[hook.id] = [
        entry,
        ...(state.deliveries[hook.id] ?? []),
      ].slice(0, 20);
      save();
      return { success: true, ok: true, status: 200, error: null };
    }),
  );

  route(
    "GET",
    `${base}/:id/deliveries`,
    withHook(({ scope, hook }) => deliveries(scope, hook)),
  );
}

route("GET", "/settings/server", () => state.settings.server);
route("PUT", "/settings/server", ({ body }) => {
  state.settings.server = { ...state.settings.server, ...body };
  save();
  return { success: true, settings: state.settings.server };
});

route("GET", "/settings/analytics", () => ({
  settings: { anonymizeDays: 60, ...state.settings.analytics },
  status: storageStatus(),
}));

route("PUT", "/settings/analytics", ({ body }) => {
  const s = state.settings.analytics;
  const days = body?.retentionDays ?? s.retentionDays;
  const anonymize = body?.anonymizeDays ?? s.anonymizeDays ?? 60;
  if (!Number.isInteger(days) || days < 0 || days > 3650)
    return fail("Keep events for 0 to 3650 days");
  if (!Number.isInteger(anonymize) || anonymize < 0 || anonymize > 3650)
    return fail("Anonymize IP addresses after 0 to 3650 days");
  if (body?.ipMode && !["full", "truncate", "none"].includes(body.ipMode))
    return fail("Unknown IP mode");
  state.settings.analytics = {
    retentionDays: days,
    anonymizeDays: anonymize,
    ipMode: body?.ipMode ?? s.ipMode,
    logChallenges: body?.logChallenges ?? s.logChallenges,
  };
  save();
  return { success: true, settings: { ...state.settings.analytics } };
});

const loginBackground = () => {
  if (!state.settings.loginBackground)
    state.settings.loginBackground = {
      mode: "default",
      color: null,
      image: null,
    };
  return state.settings.loginBackground;
};

route("GET", "/settings/login-background", () => loginBackground());

route("PUT", "/settings/login-background", ({ body }) => {
  const bg = loginBackground();
  if (body?.mode) bg.mode = body.mode;
  if (body?.color !== undefined) bg.color = body.color;
  if (body?.flag) bg.flag = body.flag;
  if (body?.focus && bg.image) bg.image.focus = body.focus;
  save();
  return { success: true, ...bg };
});

route("PUT", "/settings/login-background/image", ({ body }) => {
  const data = String(body?.data ?? "");
  const type = data.match(/^data:(image\/(?:jpeg|png|webp));base64,/)?.[1];
  if (!type) return fail("Use a JPEG, PNG or WebP image.");
  const size = Math.floor(((data.length - data.indexOf(",") - 1) * 3) / 4);
  if (size > 750_000) return fail("Use an image under 750 KB.");
  const bg = loginBackground();
  bg.mode = "image";
  bg.image = {
    type,
    size,
    etag: newHex(10),
    updated: Date.now(),
    focus: [50, 50],
  };
  save();
  return { success: true, ...bg };
});

route("DELETE", "/settings/login-background/image", () => {
  const bg = loginBackground();
  bg.image = null;
  if (bg.mode === "image") bg.mode = "default";
  save();
  return { success: true, ...bg };
});

route("GET", "/settings/sessions", () =>
  state.sessions
    .filter((s) => s.expires > Date.now())
    .map((s) => ({
      token: s.token,
      current: s.token === "7be1f04c92da63",
      personId: s.personId ?? "robin",
      method: s.method ?? "Password",
      expires: new Date(s.expires).toISOString(),
      created: new Date(s.created).toISOString(),
      seen: new Date(s.seen ?? s.created).toISOString(),
      ua: s.ua ?? null,
      browser: s.browser ?? null,
      os: s.os ?? null,
      country: s.country ?? null,
      ip: s.ip ?? null,
    })),
);

route("POST", "/logout", ({ body }) => {
  if (!body?.session) return { success: true };
  if (body.session.length < 10) return fail("Session code too short");
  const match = state.sessions.find((s) => s.token.endsWith(body.session));
  if (!match) return fail("Session not found");
  state.sessions = state.sessions.filter((s) => s !== match);
  save();
  return { success: true };
});

const SERVICES = [
  {
    id: "smtp",
    name: "SMTP",
    fields: [
      {
        key: "host",
        label: "Server",
        kind: "text",
        placeholder: "smtp.example.com",
      },
      { key: "port", label: "Port", kind: "text", placeholder: "587" },
      { key: "username", label: "Username", kind: "text", optional: true },
      { key: "password", label: "Password", kind: "secret", optional: true },
    ],
  },
  {
    id: "resend",
    name: "Resend",
    fields: [
      { key: "apiKey", label: "API key", kind: "secret", placeholder: "re_…" },
    ],
  },
  {
    id: "postmark",
    name: "Postmark",
    fields: [{ key: "serverToken", label: "Server token", kind: "secret" }],
  },
  {
    id: "cloudflare",
    name: "Cloudflare Email Service",
    fields: [
      { key: "accountId", label: "Account ID", kind: "text" },
      { key: "apiToken", label: "API token", kind: "secret" },
    ],
  },
  {
    id: "webhook",
    name: "Your own webhook",
    fields: [
      {
        key: "url",
        label: "URL",
        kind: "text",
        placeholder: "https://example.com/send",
      },
    ],
  },
];

const DAY_MS = 86_400_000;

const signIn = () => {
  if (state.signIn) return state.signIn;
  const [first, second] = [
    ...new Set(state.keys.map((k) => ruleOwner(k.siteKey))),
  ];
  const person = (id, name, email, days, extra) => ({
    id,
    name,
    email,
    admin: false,
    disabled: false,
    joined: true,
    created: Date.now() - days * DAY_MS,
    invitedBy: "Robin Vale",
    access: { all: null, projects: {} },
    editable: true,
    ...extra,
  });
  state.signIn = {
    mode: "people",
    adminKey: "recovery",
    url: "https://cap.example.com",
    password: true,
    passkeys: true,
    magicLinks: false,
    providers: [
      {
        id: "google",
        type: "google",
        name: "Google",
        clientId: "cap-dashboard",
        hasSecret: true,
        domains: [],
      },
      {
        id: "github",
        type: "github",
        name: "GitHub",
        clientId: "cap-dashboard",
        hasSecret: true,
        domains: [],
      },
    ],
    mail: {
      service: "smtp",
      from: "Cap <cap@example.com>",
      config: { host: "smtp.example.com", port: "587", username: "cap" },
      held: ["password"],
    },
    appCodes: true,
    emailCodes: false,
    recoveryCodes: 8,
    me: {
      linked: ["google"],
      alerts: true,
      id: "robin",
      name: "Robin Vale",
      email: "robin@example.com",
      hasPassword: true,
      passwordEnabled: true,
      passkeysEnabled: true,
      passkeys: [
        {
          id: "pk1",
          name: "MacBook",
          created: Date.now() - 41 * 86_400_000,
          used: Date.now() - 2 * 86_400_000,
        },
        {
          id: "pk2",
          name: "iPhone",
          created: Date.now() - 41 * 86_400_000,
          used: Date.now() - 5 * 3_600_000,
        },
      ],
      passwordMin: 10,
    },
    people: [
      person("robin", "Robin Vale", "robin@example.com", 90, {
        admin: true,
        invitedBy: null,
      }),
      person("mika", "Mika Laine", "mika@example.com", 60, {
        twoFactor: true,
        access: { all: { role: "editor" }, projects: {} },
      }),
      person("ode", "Ode Marsh", "ode@example.com", 21, {
        access: {
          all: null,
          projects: {
            ...(first && { [first]: { role: "admin" } }),
            ...(second && { [second]: { role: "viewer" } }),
          },
        },
      }),
      person("jun", "", "jun@example.com", 1, {
        joined: false,
        access: {
          all: null,
          projects: first ? { [first]: { role: "viewer" } } : {},
        },
      }),
    ],
  };
  return state.signIn;
};

const joinLink = (id) => ({
  success: true,
  id,
  sent: false,
  link: `${signIn().url}/join#${newToken(43)}`,
});
const publicSignIn = () => {
  const { mail, me, people, appCodes, emailCodes, recoveryCodes, ...rest } =
    signIn();
  return {
    requireTwoFactor: false,
    sessionDays: 30,
    ...rest,
    emailReady: !!mail,
    admins: 1,
  };
};
const demoOnly = () =>
  fail("The demo has no sign-in, so this can't be changed here.");

route("GET", "/me", () => {
  const { mode, me, recoveryCodes, appCodes, emailCodes, mail, providers } =
    signIn();
  const linked = (me.linked ?? []).flatMap((id) =>
    providers.filter((p) => p.id === id),
  );
  return {
    mode,
    admin: true,
    manages: true,
    projectNames: {},
    person: {
      ...me,
      canChangeEmail: !!mail,
      providers: linked,
      otherProviders: providers.filter((p) => !p.off && !linked.includes(p)),
    },
    twoFactor: recoveryCodes
      ? {
          on: true,
          app: !!appCodes,
          email: !!emailCodes,
          codesLeft: recoveryCodes,
        }
      : { on: false },
  };
});
const isCode = (code) => /^\d{6}$/.test(String(code ?? "").replace(/\s/g, ""));
const wrongCode = () => fail("That code didn't work. Enter the newest one.");
const makeCodes = () => {
  signIn().recoveryCodes = 10;
  save();
  return {
    success: true,
    codes: Array.from({ length: 10 }, () =>
      newHex(12).slice(0, 12).match(/.{4}/g).join("-"),
    ),
  };
};
route("POST", "/me/two-factor/setup", () => {
  const secret = Array.from(
    { length: 32 },
    () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[Math.floor(Math.random() * 32)],
  ).join("");
  return {
    success: true,
    secret,
    uri: `otpauth://totp/Cap:${encodeURIComponent(signIn().me.email)}?secret=${secret}&issuer=Cap`,
  };
});
route("POST", "/me/two-factor", ({ body }) => {
  if (!isCode(body.code)) return wrongCode();
  signIn().appCodes = true;
  return makeCodes();
});
route("POST", "/me/two-factor/code", () => ({
  success: true,
  email: signIn().me.email,
}));
route("POST", "/me/two-factor/email", ({ body }) => {
  if (body?.code === undefined)
    return { success: true, email: signIn().me.email };
  if (!isCode(body.code)) return wrongCode();
  const had = signIn().recoveryCodes;
  signIn().emailCodes = true;
  save();
  return had ? { success: true } : makeCodes();
});
route("PUT", "/me/security", ({ body }) => {
  const { alerts, codeAlways } = body;
  Object.assign(signIn().me, {
    ...(alerts !== undefined && { alerts }),
    ...(codeAlways !== undefined && { codeAlways }),
  });
  save();
  return { success: true };
});
route("POST", "/me/providers/:id/connect", demoOnly);
route("DELETE", "/me/providers/:id", ({ params }) => {
  const { me } = signIn();
  me.linked = me.linked.filter((id) => id !== params.id);
  save();
  return { success: true };
});
route("POST", "/me/two-factor/codes", ({ body }) =>
  isCode(body.code) ? makeCodes() : wrongCode(),
);
route("POST", "/me/two-factor/off", ({ body }) => {
  if (!isCode(body.code)) return wrongCode();
  const held = signIn();
  held[body.email ? "emailCodes" : "appCodes"] = false;
  if (!held.appCodes && !held.emailCodes) held.recoveryCodes = 0;
  save();
  return { success: true };
});
route("PATCH", "/me/passkeys/:id", ({ params, body }) => {
  signIn().me.passkeys.find((p) => p.id === params.id).name = body.name;
  save();
  return { success: true };
});
route("PUT", "/me", ({ body }) => {
  const { me, people } = signIn();
  me.name = body.name.trim();
  people.find((p) => p.id === me.id).name = me.name;
  save();
  return { success: true };
});
route("PUT", "/me/password", demoOnly);
route("POST", "/me/passkeys/options", demoOnly);
route("DELETE", "/me/passkeys/:id", ({ params }) => {
  const { me } = signIn();
  me.passkeys = me.passkeys.filter((p) => p.id !== params.id);
  save();
  return { success: true };
});
const lastSeen = (person) =>
  Math.max(
    0,
    ...state.sessions
      .filter((s) => (s.personId ?? "robin") === person.id)
      .map((s) => s.seen),
  ) || (person.joined ? Date.now() - 12 * DAY_MS : null);
const listedPerson = (person) => ({
  ...person,
  joined: person.joined ? person.created + 3_600_000 : null,
  seen: lastSeen(person),
  twoFactor:
    person.id === signIn().me.id
      ? !!signIn().recoveryCodes
      : !!person.twoFactor,
});
route("GET", "/people", () => ({
  people: signIn().people.map(listedPerson),
  emailReady: !!signIn().mail,
  signInOff: false,
}));
route("GET", "/people/:id", ({ params }) => {
  const person = signIn().people.find((p) => p.id === params.id);
  if (!person) return fail("Person not found");
  const self = person.id === signIn().me.id;
  const { twoFactor, ...listed } = listedPerson(person);
  return {
    ...listed,
    twoFactor: twoFactor
      ? { on: true, app: true, codesLeft: self ? signIn().recoveryCodes : 8 }
      : { on: false },
    hasPassword: person.joined,
    passkeys: self ? signIn().me.passkeys : [],
    providers: [],
    apiKeys: self
      ? state.apikeys
          .filter((k) => !k.app)
          .map((k) => ({
            id: k.id,
            name: k.name,
            created: k.created,
            used: k.lastUsed ?? null,
            readonly: !!k.readonly,
          }))
      : [],
    apps: [],
  };
});
route("POST", "/people", ({ body }) => {
  const { people } = signIn();
  const email = body.email.trim().toLowerCase();
  if (people.some((p) => p.email === email))
    return fail("Someone with this email already has access.");
  const id = newHex(8);
  people.push({
    id,
    name: "",
    email,
    admin: !!body.admin,
    disabled: false,
    joined: false,
    created: Date.now(),
    invitedBy: signIn().me.name,
    access: body.access,
    editable: true,
  });
  save();
  return joinLink(id);
});
const withPerson = (fn) => (ctx) => {
  const person = signIn().people.find((p) => p.id === ctx.params.id);
  if (!person) return fail("Person not found");
  const answer = fn(person, ctx);
  save();
  return answer ?? { success: true };
};
const dropPerson = (person) => {
  signIn().people = signIn().people.filter((p) => p !== person);
};
route(
  "PUT",
  "/people/:id",
  withPerson((person, { body }) => {
    Object.assign(person, body);
  }),
);
route(
  "PUT",
  "/people/:id/projects/:pid",
  withPerson((person, { params, body }) => {
    const { [params.pid]: _, ...projects } = person.access.projects;
    if (body.grant) projects[params.pid] = body.grant;
    person.access = { ...person.access, projects };
    if (!Object.keys(projects).length) dropPerson(person);
  }),
);
route(
  "POST",
  "/people/:id/link",
  withPerson((person) => joinLink(person.id)),
);
route(
  "POST",
  "/people/:id/sign-out",
  withPerson(() => null),
);
route(
  "DELETE",
  "/people/:id/two-factor",
  withPerson((person) => {
    person.twoFactor = false;
  }),
);
route("DELETE", "/people/:id", withPerson(dropPerson));
route("GET", "/settings/sign-in", publicSignIn);
route("PUT", "/settings/sign-in", ({ body }) => {
  const now = signIn();
  const { providers, ...rest } = body;
  Object.assign(now, rest);
  if (providers)
    now.providers = providers.map(({ clientSecret, ...p }) => ({
      ...p,
      id: p.id ?? (p.type === "oidc" ? `oidc-${newHex(8)}` : p.type),
      name: { google: "Google", github: "GitHub" }[p.type] ?? p.name,
      ready: true,
    }));
  save();
  return { success: true, ...publicSignIn() };
});
route("POST", "/settings/sign-in/people", demoOnly);
route("POST", "/settings/sign-in/key", demoOnly);
route("GET", "/settings/email", () => {
  const { mail } = signIn();
  return {
    service: mail?.service ?? null,
    from: mail?.from ?? "",
    config: mail?.config ?? {},
    ready: !!mail,
    held: mail?.held ?? [],
    services: SERVICES,
  };
});
route("PUT", "/settings/email", ({ body }) => {
  const { fields } = SERVICES.find((s) => s.id === body.service);
  const missing = fields.find((f) => !f.optional && !body.config[f.key]);
  if (missing)
    return { ...fail(`${missing.label} is missing.`), field: missing.key };
  if (!/\S+@\S+/.test(body.from))
    return {
      ...fail("Enter the address emails come from, such as cap@example.com."),
      field: "from",
    };
  const secret = fields.filter((f) => f.kind === "secret").map((f) => f.key);
  signIn().mail = {
    service: body.service,
    from: body.from,
    held: secret.filter((k) => body.config[k]),
    config: Object.fromEntries(
      Object.entries(body.config).filter(([k]) => !secret.includes(k)),
    ),
  };
  save();
  return { success: true };
});
route("DELETE", "/settings/email", () => {
  Object.assign(signIn(), { mail: null, magicLinks: false });
  save();
  return { success: true };
});
route("POST", "/settings/email/test", () => fail("The demo can't send email."));

route("GET", "/settings/proxy-auth", () => ({
  emailHeader: "",
  ...state.settings.proxyAuth,
  requestPasses: false,
}));

route("PUT", "/settings/proxy-auth", ({ body }) => {
  const { proxyAuth } = state.settings;
  if (body?.mode !== "off" && !proxyAuth.hasSecret)
    return fail("Generate a proxy secret before turning proxy sign-in on.");
  const guards = body?.mode === "guard" || body?.mode === "require";
  if (
    body?.mode !== "off" &&
    body?.mode !== "guard" &&
    signIn().mode === "people" &&
    !body?.emailHeader
  )
    return fail(
      "Enter the header your proxy sends the person's email in, such as Remote-Email.",
    );
  const header = body?.header?.trim() || "X-Cap-Proxy-Secret";
  if (guards)
    return fail(
      `This request didn't carry a valid ${header} header, so this would lock you out. Open the dashboard through your proxy, then try again.`,
    );
  proxyAuth.mode = body?.mode ?? "off";
  proxyAuth.header = header;
  proxyAuth.emailHeader = body?.emailHeader ?? "";
  save();
  return { success: true };
});

route("POST", "/settings/proxy-auth/secret", () => {
  state.settings.proxyAuth.hasSecret = true;
  save();
  return { success: true, secret: `cps_${newToken(43)}` };
});

route("GET", "/settings/apikeys", () =>
  state.apikeys
    .toSorted((a, b) => b.created - a.created)
    .map((k) => ({
      name: k.name,
      id: k.id,
      created: new Date(k.created).toISOString(),
      siteKeys: k.siteKeys,
      projects: k.projects ?? null,
      readonly: k.readonly,
      lastUsed: k.lastUsed ? new Date(k.lastUsed).toISOString() : null,
      ...(k.app && {
        app: {
          name: k.app.name,
          connected: grants().some((g) => g.id === k.app.grant),
        },
      }),
    })),
);

route("POST", "/settings/apikeys", ({ body }) => {
  const name = String(body?.name ?? "");
  if (!name) return fail("Give the API key a name");
  const siteKeys = [...new Set(body?.siteKeys ?? [])];
  const unknown = siteKeys.find((sk) => !findKey(sk));
  if (unknown) return fail(`Unknown site key: ${unknown}`);
  const id = newHex(16);
  state.apikeys.push({
    id,
    name,
    created: Date.now(),
    siteKeys: siteKeys.length ? siteKeys : null,
    projects: body?.projects?.length ? [...new Set(body.projects)] : null,
    readonly: !!body?.readonly,
  });
  save();
  return { apiKey: `${id}_${newToken(32)}` };
});

route("DELETE", "/settings/apikeys/:id", ({ params }) => {
  if (!state.apikeys.some((k) => k.id === params.id))
    return fail("API key not found");
  state.apikeys = state.apikeys.filter((k) => k.id !== params.id);
  save();
  return { success: true };
});

for (const [name, keys] of [
  ["headers", ["ipHeader", "countryHeader", "asnHeader"]],
  ["ratelimit", ["max", "duration"]],
  ["cors", ["origins"]],
  ["filtering", ["blockNonBrowserUA", "requiredHeaders"]],
]) {
  route("GET", `/settings/${name}`, () =>
    structuredClone(state.settings[name]),
  );
  route("PUT", `/settings/${name}`, ({ body }) => {
    const next = { ...state.settings[name] };
    for (const k of keys) if (body?.[k] !== undefined) next[k] = body[k];
    if (name === "headers") for (const k of keys) next[k] = next[k] || "";
    state.settings[name] = next;
    save();
    return { success: true };
  });
}

route("GET", "/settings/ipdb", () => ({
  ...structuredClone(state.settings.ipdb),
  progress: ipdbProgress(),
}));

route("POST", "/settings/ipdb/download", ({ body }) => {
  if (ipdbProgress().active) return fail("Download already in progress");
  const mode = body?.mode;
  if (!["dbip", "maxmind", "ipinfo"].includes(mode))
    return fail("Invalid mode");
  if (mode === "maxmind" && (!body.maxmindAccountId || !body.maxmindKey))
    return fail("MaxMind account ID and license key required");
  if (mode === "ipinfo" && !body.ipinfoToken)
    return fail("IPInfo token required");
  state.download = {
    mode,
    started: Date.now(),
    maxmindAccountId: body.maxmindAccountId,
    maxmindKey: body.maxmindKey,
    ipinfoToken: body.ipinfoToken,
    cities: !!body.cities,
  };
  save();
  return { success: true };
});

route("GET", "/settings/ipdb/progress", () => ipdbProgress());

route("DELETE", "/settings/ipdb", () => {
  state.settings.ipdb = {
    mode: "",
    maxmindAccountId: "",
    maxmindKey: "",
    ipinfoToken: "",
    lastUpdated: "",
    country: { exists: false },
    asn: { exists: false },
    loaded: { country: false, asn: false },
    error: null,
  };
  save();
  return { success: true };
});

route("GET", "/settings/assets", () => assetStatus());

route("PUT", "/settings/assets", ({ body }) => {
  const version = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,32})?$/;
  const s = state.settings.assets;
  const next = {
    enabled: body?.enabled ?? s.enabled,
    autoUpdate:
      body?.autoUpdate ?? (body?.widget || body?.wasm ? false : s.autoUpdate),
    widget: body?.widget ?? s.widget,
    wasm: body?.wasm ?? s.wasm,
  };
  next.manualSince = next.autoUpdate
    ? null
    : s.autoUpdate
      ? Date.now()
      : (s.manualSince ?? null);
  if (!version.test(next.widget) || !version.test(next.wasm))
    return fail("Use version numbers such as 0.1.58.");
  state.settings.assets = next;
  if (next.enabled) state.settings.assetsCachedAt = Date.now();
  save();
  return { success: true, status: assetStatus() };
});

route("POST", "/settings/assets/refresh", () => {
  state.settings.assetsCachedAt = Date.now();
  save();
  return { success: true, status: assetStatus() };
});

route("GET", "/settings/assets/latest", () => ({
  success: true,
  widget: about.capAssets.widget,
  wasm: about.capAssets.wasm,
}));

route("GET", "/about", () => ({ bun: about.bun, ver: about.ver }));

const updateCheck = () => {
  state.settings.updateCheck ??= {
    enabled: true,
    interval: "daily",
    lastSent: Date.now() - 42 * MIN,
  };
  return state.settings.updateCheck;
};

const UPDATE_INTERVALS = { daily: 1, weekly: 7, monthly: 30 };

const stopState = (s) => {
  const paused = s.pausedUntil > Date.now();
  const enabled = s.enabled && !paused;
  return {
    enabled,
    pausedUntil: paused ? s.pausedUntil : null,
    off: enabled ? null : (s.off ?? null),
  };
};

const updateCheckStatus = (impact = false) => {
  const {
    sidebar = true,
    errorReports = true,
    interval,
    lastSent,
  } = updateCheck();
  const solves = state.keys
    .map((k) => solvesByKey(k.siteKey).current)
    .reduce((a, b) => a + b, 0);
  const bucket = (n) => (n > 0 ? 10 ** Math.floor(Math.log10(n)) : 0);
  return {
    ...stopState(updateCheck()),
    sidebar,
    lockedByEnv: false,
    errorReports,
    errorReportsLockedByEnv: false,
    interval,
    lastSent,
    nextCheck:
      lastSent +
      (UPDATE_INTERVALS[interval] ?? Number.parseInt(interval, 10)) *
        86_400_000,
    report: {
      id: "q7Rk2mXa",
      version: about.ver,
      runtime: "bun",
      keys: bucket(state.keys.length),
      solves: bucket(solves),
      memory: 64,
      vars: "AgFp",
    },
    ...(impact && {
      impact: {
        sites: state.keys.length,
        users: accountData().accounts.size,
        logins: accountData().events.filter((e) =>
          e.action?.startsWith("login:succeeded"),
        ).length,
        solves: solves * 30,
      },
    }),
  };
};

route("GET", "/settings/update-check", ({ query }) =>
  updateCheckStatus(query.get("impact") === "1"),
);

route("PUT", "/settings/update-check", ({ body }) => {
  const s = updateCheck();
  const wasOn = stopState(s).enabled;
  if (typeof body?.enabled === "boolean") {
    s.enabled = body.enabled;
    s.pausedUntil = null;
    if (body.enabled) s.lastSent = Date.now();
  }
  if (body?.pauseDays > 0) {
    s.enabled = true;
    s.pausedUntil = Date.now() + body.pauseDays * 86_400_000;
  }
  if (stopState(s).enabled) s.off = null;
  else if (wasOn) s.off = { at: Date.now(), by: "Dashboard" };
  if (
    UPDATE_INTERVALS[body?.interval] ||
    /^([1-9]|[12]\d|30)d$/.test(body?.interval)
  )
    s.interval = body.interval;
  if (typeof body?.sidebar === "boolean") s.sidebar = body.sidebar;
  if (typeof body?.errorReports === "boolean")
    s.errorReports = body.errorReports;
  save();
  return { success: true, ...updateCheckStatus() };
});

route("GET", "/settings/updates", () => {
  const { sidebar = true, interval, lastSent } = updateCheck();
  const { enabled, pausedUntil, off } = stopState(updateCheck());
  return {
    enabled,
    lockedByEnv: false,
    pausedUntil,
    off,
    sidebar,
    interval,
    nextCheck: enabled
      ? lastSent +
        (UPDATE_INTERVALS[interval] ?? Number.parseInt(interval, 10)) *
          86_400_000
      : null,
    version: about.ver,
    checkedAt: enabled ? lastSent : null,
    latest: null,
    advisories: [],
    widget: manualWidget(),
  };
});

const grants = () => {
  if (state.grants) return state.grants;
  const now = Date.now();
  const [shop, docs] = state.keys.map((k) => k.siteKey);
  const call = (ago, tool, status = 200, siteKey) => ({
    t: now - ago * MIN,
    tool,
    status,
    ...(siteKey && { siteKey }),
  });
  state.grants = [
    {
      id: CLAUDE_GRANT,
      clientName: "Claude Code",
      access: "full",
      siteKeys: null,
      created: now - 12 * 86_400_000,
      lastUsed: now - 6 * MIN,
      log: [
        call(6, "search_events", 200, shop),
        call(7, "get_event", 200, shop),
        call(9, "get_top", 200, shop),
        call(15, "get_rules", 200, shop),
        {
          ...call(17, "set_rules", 400, shop),
          error:
            'Rule "Block disposable emails" points at a list that doesn\'t exist',
        },
        call(64, "get_analytics", 200, docs),
        call(66, "list_site_keys"),
        call(190, "list_lists"),
        call(192, "get_list"),
        call(1450, "get_insights", 200, shop),
        call(1452, "list_site_keys"),
      ],
    },
    {
      id: newHex(12),
      clientName: "Cursor",
      access: "read",
      siteKeys: shop ? [shop] : null,
      created: now - 3 * 86_400_000,
      lastUsed: now - 26 * 60 * MIN,
      log: [
        call(26 * 60, "get_analytics", 200, shop),
        call(26 * 60 + 1, "search_events", 200, shop),
        call(26 * 60 + 2, "block_ip", 403, shop),
        call(26 * 60 + 3, "get_site_key", 200, shop),
      ],
    },
    {
      id: newHex(12),
      clientName: "Codex",
      access: "full",
      siteKeys: [shop, docs].filter(Boolean),
      created: now - 6 * 86_400_000,
      lastUsed: now - 2 * 24 * 60 * MIN,
      log: [
        call(2 * 24 * 60, "list_webhooks", 200, shop),
        call(2 * 24 * 60 + 1, "list_webhook_deliveries", 200, shop),
        call(2 * 24 * 60 + 3, "get_site_key", 200, docs),
        call(2 * 24 * 60 + 4, "get_analytics", 200, docs),
        call(5 * 24 * 60, "list_site_keys"),
      ],
    },
  ];
  return state.grants;
};

route("GET", "/oauth/grants", () =>
  grants().map(({ log, ...g }) => ({
    ...g,
    apiKeys: state.apikeys
      .filter((k) => k.app?.grant === g.id)
      .map(({ id, name }) => ({ id, name })),
  })),
);

route("GET", "/oauth/requests/:id", ({ params }) => ({
  clientName: "Claude Code",
  redirectTo: params.id === "remote" ? "mcp.example.net" : "localhost:33418",
  local: params.id !== "remote",
  readOnly: false,
}));

route("POST", "/oauth/requests/:id", () => ({
  redirect: "#/keys/c4f1a9e27b/activity",
}));

route("GET", "/oauth/grants/:id/log", ({ params }) => {
  const g = grants().find((x) => x.id === params.id);
  return g ? { calls: g.log } : fail("App not found");
});

route("DELETE", "/oauth/grants/:id", ({ params, query }) => {
  state.grants = grants().filter((x) => x.id !== params.id);
  if (query.get("apiKeys") === "delete")
    state.apikeys = state.apikeys.filter((k) => k.app?.grant !== params.id);
  save();
  return { success: true };
});

const accounts = accountRoutes({
  route,
  fail,
  findKey,
  state,
  save,
  validateRules,
  projectOf: describeProject,
  retention,
});

const watchChange = (name, params, body = {}) => {
  const [kind, describe] = CHANGES[name] ?? [];
  if (!describe) return null;
  const log = auditLog();
  const key = findKey(params.siteKey ?? params.pid);
  const config = { ...key?.config };
  const rulesNow = () =>
    params.siteKey
      ? ["key", "project"].map((scope) =>
          structuredClone(scopedRules(params.siteKey, scope)),
        )
      : [];
  const rules = rulesNow();
  const list = state.lists.find((l) => l.id === params.id);
  const apiKey = state.apikeys.find((k) => k.id === params.id);
  return (res) => {
    if (res?.success === false || res?.error) return;
    const out = describe({
      body,
      res,
      params,
      key,
      config,
      list,
      apiKey,
      ruleEntries: rulesNow()
        .map((now, i) => ({
          ...ruleEntry(revDiff(rules[i], now), i ? "project" : "key"),
          ...(i && {
            siteKey: undefined,
            keyName: undefined,
            project: ruleOwner(params.siteKey),
          }),
        }))
        .filter((e) => e.summary),
    });
    for (const item of [out].flat().filter(Boolean)) {
      const change = typeof item === "string" ? { summary: item } : item;
      const siteKey = change.siteKey ?? params.siteKey;
      const project = params.pid ?? list?.project;
      log.push(
        auditEntry(Date.now(), {
          kind,
          ...(siteKey && {
            siteKey,
            keyName: (key ?? findKey(siteKey))?.name,
          }),
          ...(project && { project }),
          route: name,
          params,
          ...change,
        }),
      );
    }
    save();
  };
};

export async function handle(method, path, body) {
  const parsed = new URL(String(path), "https://demo.invalid/");
  const hit = routes.find(
    (r) => r.method === method && r.re.test(parsed.pathname),
  );
  if (!hit) return fail("Not found");
  const match = parsed.pathname.match(hit.re);
  const params = Object.fromEntries(
    hit.keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]),
  );
  try {
    const record = watchChange(hit.name, params, body);
    const result = await hit.fn({
      params,
      query: parsed.searchParams,
      body: body === undefined ? undefined : structuredClone(body),
    });
    record?.(result);
    if (method !== "GET") syncPolicies(params.siteKey);
    return result;
  } catch (e) {
    console.error("demo:", e);
    return fail("Something went wrong in the demo");
  }
}

route("PATCH", "/projects/:pid", ({ params, body }) => {
  const key = state.keys.find((item) => item.siteKey === params.pid);
  const draft = state.drafts?.find((item) => item.id === params.pid);
  if (!key && !draft) return fail("Project not found");
  if (body?.account && !key)
    return fail(
      "Create a key in this project before changing its account settings",
    );
  if (body?.account)
    key.config.account = {
      ...key.config.account,
      ...body.account,
      email: { ...key.config.account?.email, ...body.account.email },
    };
  const name =
    body?.name == null
      ? (key?.project ?? key?.name ?? draft.name)
      : String(body.name).trim();
  if (!name || name.length > 80)
    return fail("Enter a project name of up to 80 characters");
  if (body?.name != null && key) {
    const before = key.project;
    for (const k of state.keys)
      if (k === key || (before && k.project === before)) k.project = name;
  } else if (body?.name != null) draft.name = name;
  save();
  return {
    project: {
      id: params.pid,
      name,
      keys: key ? [{ siteKey: key.siteKey, name: key.name }] : [],
    },
  };
});

const REV_ACTOR = {
  type: "dashboard",
  id: "robin",
  name: "Robin Vale",
  via: "Password",
  device: "Firefox on macOS",
};

const revShape = (r) =>
  JSON.stringify({
    name: r.name,
    enabled: r.enabled !== false,
    match: r.match,
    action: r.action,
    factor: r.factor ?? null,
    conditions: r.conditions,
    unless: r.unless ?? null,
  });

const revDiff = (before = [], after = []) => {
  const old = new Map(before.map((r) => [r.id, r]));
  const next = new Map(after.map((r) => [r.id, r]));
  const changed = after
    .filter((r) => old.has(r.id) && revShape(old.get(r.id)) !== revShape(r))
    .map((r) => {
      const was = old.get(r.id);
      return {
        name: r.name,
        fields: [
          ["name", "name"],
          ["enabled", "on or off"],
          ["action", "action"],
          ["match", "match"],
          ["factor", "puzzle factor"],
          ["conditions", "conditions"],
          ["unless", "exceptions"],
        ]
          .filter(
            ([k]) =>
              JSON.stringify(was[k] ?? null) !== JSON.stringify(r[k] ?? null),
          )
          .map(([, label]) => label),
      };
    });
  const order = (list) => list.map((r) => r.id).filter((id) => old.has(id));
  const added = after.filter((r) => !old.has(r.id)).map((r) => r.name);
  const removed = before.filter((r) => !next.has(r.id)).map((r) => r.name);
  return {
    added,
    removed,
    changed,
    moved:
      !added.length &&
      !removed.length &&
      !changed.length &&
      JSON.stringify(order(after)) !==
        JSON.stringify(order(before).filter((id) => next.has(id))),
  };
};

const ruleRevisions = (sk) => {
  state.ruleRevisions ??= {};
  const live = structuredClone(state.rules[sk] ?? []);
  let revs = state.ruleRevisions[sk];
  if (!revs) {
    const now = Date.now();
    const { created } = findKey(sk);
    const older = live.map((r) =>
      r.name.startsWith("Challenge takeover")
        ? {
            ...r,
            conditions: r.conditions.map((c) => ({ ...c, value: 70 })),
          }
        : r,
    );
    const first = older.filter((r) => !r.name.startsWith("Challenge shared"));
    const start = first.filter((r) => r.id !== RULE_IDS.shell);
    revs = [
      { at: now - 41 * 86_400_000, by: null, rules: start },
      ...(start.length < first.length
        ? [{ at: now - 12.2 * 86_400_000, by: REV_ACTOR, rules: first }]
        : []),
      { at: now - 9 * 86_400_000, by: REV_ACTOR, rules: older },
      { at: now - 3 * 86_400_000, by: REV_ACTOR, rules: live },
    ]
      .filter(
        (rev, i, all) =>
          rev.at >= created &&
          JSON.stringify(rev.rules) !== JSON.stringify(all[i - 1]?.rules),
      )
      .map((rev, i) => ({ n: i + 1, ...rev }));
    if (!revs.length) revs = [{ n: 1, at: created, by: null, rules: live }];
    state.ruleRevisions[sk] = revs;
  }
  const last = revs.at(-1);
  if (JSON.stringify(last.rules) !== JSON.stringify(live)) {
    revs.push({ n: last.n + 1, at: Date.now(), by: REV_ACTOR, rules: live });
    save();
  }
  return revs;
};

const scopedRevisions = (sk, scope) => {
  const revs = ruleRevisions(scope === "project" ? ruleOwner(sk) : sk);
  return revs
    .map((rev, i) => ({
      ...rev,
      scope,
      rules: rulesIn(rev.rules, scope),
      changes: revDiff(
        rulesIn(revs[i - 1]?.rules ?? [], scope),
        rulesIn(rev.rules, scope),
      ),
    }))
    .filter(
      ({ changes: c }) =>
        c.added.length + c.removed.length + c.changed.length || c.moved,
    );
};

const scopeOfQuery = (query) =>
  query.get("scope") === "project" ? "project" : "key";

route(
  "GET",
  "/keys/:siteKey/rules/revisions",
  withKey(({ key, query }) => {
    const scope = scopeOfQuery(query);
    const revs = scopedRevisions(key.siteKey, scope);
    return {
      scope,
      current: revs.at(-1)?.n ?? 0,
      revisions: revs
        .map(({ rules, ...rev }) => ({ ...rev, count: rules.length }))
        .reverse(),
    };
  }),
);

route(
  "GET",
  "/keys/:siteKey/rules/revisions/:revision",
  withKey(({ key, params, query }) => {
    const scope = scopeOfQuery(query);
    const revs = scopedRevisions(key.siteKey, scope);
    const rev = revs.find((r) => r.n === Number(params.revision));
    if (!rev) return fail("Revision not found");
    const live = scopedRules(key.siteKey, scope);
    return {
      ...rev,
      current: revs.at(-1).n,
      live,
      diff: revDiff(rev.rules, live),
    };
  }),
);

route(
  "POST",
  "/keys/:siteKey/rules/revisions/:revision/restore",
  withKey(({ key, params, query }) => {
    const scope = scopeOfQuery(query);
    const rev = scopedRevisions(key.siteKey, scope).find(
      (r) => r.n === Number(params.revision),
    );
    if (!rev) return fail("Revision not found");
    setScopedRules(key.siteKey, scope, structuredClone(rev.rules));
    save();
    return {
      success: true,
      scope,
      revision: scopedRevisions(key.siteKey, scope).at(-1)?.n ?? 0,
      rules: rulesOut(rev.rules),
    };
  }),
);

const syncPolicies = (only) => {
  for (const key of state.keys.filter((k) => !only || k.siteKey === only))
    syncPolicy(key, ruleRevisions(key.siteKey));
};
syncPolicies();
