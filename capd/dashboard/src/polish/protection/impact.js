import { BOT_MARKS, botId, botName } from "../../../../src/policy/bots.js";
import {
  isAccountFlag,
  ruleConditions,
} from "../../../../src/policy/rule-order.js";
import { withSplit } from "../../../../src/policy/split-signals.js";
import { api, qs } from "../../lib/api.js";
import { catalog } from "../../lib/catalog.svelte.js";

const DAY = 86_400_000;
const TTL = 60_000;
const UNSUPPORTED = new Set([
  "header",
  "ip_velocity",
  "visitor_velocity",
  "connector_value",
  "site_fail_ratio_5m",
  "site_attempts_5m",
]);

const samples = new Map();
const listCache = new Map();

const RANGES = { 1: "24h", 7: "7d", 30: "30d", 90: "90d" };

async function readSample(siteKey, query) {
  const sample = await api("GET", `/keys/${siteKey}/events/sample${query}`);
  if (!Array.isArray(sample?.windows)) throw new Error("sample");
  return sample;
}

async function fetchSample(siteKey, type, days) {
  const now = Date.now();
  const query = qs({
    ...(RANGES[days]
      ? { range: RANGES[days] }
      : { from: now - days * DAY, to: now }),
    f: `type:${type}`,
  });
  const sample = await readSample(siteKey, query);
  return { type, ...sample };
}

const latest = new Map();

export const lastSample = (siteKey, type, days = 1) =>
  latest.get(`${siteKey}:${type}:${days}`) ?? null;

export function loadSample(siteKey, type, days = 1) {
  const id = `${siteKey}:${type}:${days}`;
  const hit = samples.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.promise;
  const promise = fetchSample(siteKey, type, days).then(
    (sample) => {
      latest.set(id, sample);
      return sample;
    },
    (e) => {
      samples.delete(id);
      throw e;
    },
  );
  samples.set(id, { at: Date.now(), promise });
  return promise;
}

export const warmImpact = (siteKey, rule) => {
  const stage = stageOf(rule);
  if (stage === "account") return;
  const bot = !rule.unless?.length && botOfRule(rule);
  const loads = bot
    ? [loadBotSample(siteKey, bot.id, { range: "7d" })]
    : [...new Set([stage, "redeem"])].map((type) => loadSample(siteKey, type));
  for (const load of loads) load.catch(() => {});
};

async function fetchBotSample(siteKey, id, period) {
  const query = `${qs(period)}&${new URLSearchParams([
    ["f", "type:redeem"],
    ["f", `bot:${id}`],
  ])}`;
  const { from, to, windows } = await readSample(siteKey, query);
  return {
    type: "redeem",
    from,
    to,
    total: windows.reduce((sum, w) => sum + w.total, 0),
    windows,
  };
}

export function loadBotSample(siteKey, id, period) {
  const key = `${siteKey}:${id}:${JSON.stringify(period)}`;
  const hit = samples.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.promise;
  const promise = fetchBotSample(siteKey, id, period).catch((e) => {
    samples.delete(key);
    throw e;
  });
  samples.set(key, { at: Date.now(), promise });
  return promise;
}

export function botOfRule(rule) {
  if (rule.match === "any" && rule.conditions.length > 1) return null;
  const marks = rule.conditions.map((c) =>
    c.field === "flag" && c.op === "has" && BOT_MARKS.includes(c.value)
      ? c.value
      : null,
  );
  if (marks.includes(null)) return null;
  const id = botId(marks);
  return id ? { id, name: botName(id) } : null;
}

export function loadLists(ids) {
  return Promise.all(
    [...new Set(ids)].map((id) => {
      if (!listCache.has(id))
        listCache.set(
          id,
          api("GET", `/lists/${encodeURIComponent(id)}`)
            .then((l) => (l?.items ? compileList(l.items) : null))
            .finally(() => listCache.delete(id)),
        );
      return listCache.get(id).then((m) => [id, m]);
    }),
  ).then(Object.fromEntries);
}

const parseIp = (s) => {
  if (!s) return null;
  let ip = String(s).toLowerCase();
  if (ip.startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7);
  if (ip.includes(".")) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !(n >= 0 && n <= 255)))
      return null;
    return {
      v: 4,
      n: parts.reduce((a, b) => (a << 8n) | BigInt(b), 0n),
      bits: 32,
    };
  }
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = tail == null ? [] : Array(8 - h.length - t.length).fill("0");
  const groups = [...h, ...fill, ...t];
  if (groups.length !== 8) return null;
  let n = 0n;
  for (const g of groups) {
    const x = Number.parseInt(g || "0", 16);
    if (Number.isNaN(x)) return null;
    n = (n << 16n) | BigInt(x);
  }
  return { v: 6, n, bits: 128 };
};

const parseCidr = (s) => {
  const [addr, len] = String(s).split("/");
  const ip = parseIp(addr);
  if (!ip) return null;
  const prefix = len == null ? ip.bits : Number(len);
  if (!(prefix >= 0 && prefix <= ip.bits)) return null;
  const shift = BigInt(ip.bits - prefix);
  return { v: ip.v, shift, base: ip.n >> shift };
};

const inCidr = (ip, cidr) =>
  !!ip && !!cidr && ip.v === cidr.v && ip.n >> cidr.shift === cidr.base;

function compileList(items) {
  const m = {
    ips: new Set(),
    cidrs: [],
    asns: new Set(),
    orgs: new Set(),
    countries: new Set(),
    uas: [],
    visitors: new Set(),
    accounts: new Set(),
  };
  for (const { kind, value } of items) {
    const v = String(value).toLowerCase();
    if (kind === "ip") m.ips.add(v);
    else if (kind === "cidr") {
      const c = parseCidr(v);
      if (c) m.cidrs.push(c);
    } else if (kind === "asn") m.asns.add(Number(v.replace(/^as/, "")));
    else if (kind === "org") m.orgs.add(v);
    else if (kind === "country") m.countries.add(String(value).toUpperCase());
    else if (kind === "ua") m.uas.push(v);
    else if (kind === "visitor") m.visitors.add(String(value));
    else if (kind === "account") m.accounts.add(v);
  }
  return m;
}

const onList = (m, e) => {
  if (!m) return false;
  const raw = e.ip
    ? String(e.ip)
        .toLowerCase()
        .replace(/^::ffff:/, "")
    : null;
  if (raw && m.ips.has(raw)) return true;
  if (raw && m.cidrs.length) {
    const ip = parseIp(raw);
    if (m.cidrs.some((c) => inCidr(ip, c))) return true;
  }
  if (e.asn && m.asns.has(Number(e.asn))) return true;
  if (e.asn_org && m.orgs.has(e.asn_org.toLowerCase())) return true;
  if (e.country && m.countries.has(e.country)) return true;
  if (e.ua && m.uas.length) {
    const ua = e.ua.toLowerCase();
    if (m.uas.some((n) => ua.includes(n))) return true;
  }
  if (e.fp && m.visitors.has(e.fp)) return true;
  return !!e.account && m.accounts.has(String(e.account).slice(0, 16));
};

const splitValues = (v) =>
  (Array.isArray(v) ? v : String(v ?? "").split(","))
    .map((x) => String(x).trim())
    .filter(Boolean);

function compileCondition(c, lists, strict) {
  if (UNSUPPORTED.has(c.field)) return null;
  const type = catalog.fields[c.field]?.type ?? "string";
  const get =
    c.field === "visitor"
      ? (e) => e.fp
      : c.field === "flag"
        ? (e) => withSplit(e.flags ?? [])
        : c.field === "asn"
          ? (e) => e.asn ?? 0
          : (e) => e[c.field];
  switch (c.op) {
    case "exists":
      return (e) => get(e) != null && get(e) !== "";
    case "not_exists":
      return (e) => get(e) == null || get(e) === "";
    case "is_true":
      return (e) => get(e) === true;
    case "is_false":
      return (e) => get(e) !== true && !(strict && get(e) == null);
    case "in_list":
    case "not_in_list": {
      if (!(c.value in lists)) return null;
      const m = lists[c.value];
      return c.op === "in_list" ? (e) => onList(m, e) : (e) => !onList(m, e);
    }
    case "has":
    case "not_has": {
      const v = String(c.value ?? "");
      const prefix = v.endsWith("*") ? v.slice(0, -1) : null;
      const found = (e) =>
        prefix != null
          ? get(e).some((f) => f.startsWith(prefix))
          : get(e).includes(v);
      return c.op === "has" ? found : (e) => !found(e);
    }
  }
  const empty = !strict && ["neq", "not_in", "not_contains"].includes(c.op);
  const guard = (test) => (e) => {
    const v = get(e);
    return v == null || v === "" ? empty : test(v);
  };
  if (type === "number") {
    const n = Number(c.value);
    if (!Number.isFinite(n)) return null;
    const cmp = {
      eq: (x) => x === n,
      neq: (x) => x !== n,
      gt: (x) => x > n,
      gte: (x) => x >= n,
      lt: (x) => x < n,
      lte: (x) => x <= n,
    }[c.op];
    return cmp ? guard((v) => cmp(Number(v))) : null;
  }
  if (c.op === "in" || c.op === "not_in") {
    const values = splitValues(c.value);
    const lower = new Set(values.map((x) => x.toLowerCase()));
    const cidrs =
      c.field === "ip"
        ? values
            .filter((x) => x.includes("/"))
            .map(parseCidr)
            .filter(Boolean)
        : [];
    const found = (v) =>
      lower.has(String(v).toLowerCase()) ||
      (cidrs.length > 0 && cidrs.some((p) => inCidr(parseIp(v), p)));
    return guard(c.op === "in" ? found : (v) => !found(v));
  }
  const needle = String(c.value ?? "").toLowerCase();
  if (c.op === "matches") {
    let re;
    try {
      re = new RegExp(String(c.value), "i");
    } catch {
      return null;
    }
    return guard((v) => re.test(String(v).slice(0, 512)));
  }
  const tests = {
    eq: (s) => s === needle,
    neq: (s) => s !== needle,
    contains: (s) => s.includes(needle),
    not_contains: (s) => !s.includes(needle),
    starts_with: (s) => s.startsWith(needle),
  };
  const test = tests[c.op];
  return test ? guard((v) => test(String(v).toLowerCase())) : null;
}

export const stageOf = (rule) =>
  rule.conditions.some(
    (c) =>
      c.field?.startsWith("metric:") ||
      isAccountFlag(c) ||
      catalog.fields[c.field]?.stage === "account",
  )
    ? "account"
    : rule.conditions.every((c) => catalog.fields[c.field]?.stage !== "result")
      ? "challenge"
      : "redeem";

export const isListField = (field) => catalog.fields[field]?.type === "list";

export const listIdsOf = (rule) =>
  ruleConditions(rule)
    .filter((c) => isListField(c.field) && c.value)
    .map((c) => c.value);

const afterSolve = (group) =>
  group.conditions.some((c) => catalog.fields[c.field]?.stage === "result");

export const appliesTo = (group, event) =>
  event.type !== "challenge" || !afterSolve(group);

function compileGroup({ match, conditions }, lists, strict) {
  const tests = conditions.map((c) => compileCondition(c, lists, strict));
  const live = tests.filter(Boolean);
  return {
    kept: conditions.filter((_, i) => tests[i]),
    skipped: conditions.filter((_, i) => !tests[i]),
    test: !live.length
      ? null
      : match === "any"
        ? (e) => live.some((t) => t(e))
        : (e) => live.every((t) => t(e)),
  };
}

export function compileRule(rule, lists = {}) {
  const main = compileGroup(rule, lists, rule.action === "allow");
  const groups = (rule.unless ?? []).map((group) => ({
    group,
    ...compileGroup(group, lists, rule.action !== "allow"),
  }));
  const exceptions = groups.filter(
    ({ group, skipped, test }) =>
      test && (group.match === "any" || !skipped.length),
  );
  const { kept, test } = main;
  return {
    skipped: [...main.skipped, ...groups.flatMap((g) => g.skipped)],
    replayed: {
      match: rule.match,
      conditions: kept,
      ...(exceptions.length && {
        unless: exceptions.map((x) => ({
          match: x.group.match,
          conditions: x.kept,
        })),
      }),
    },
    test:
      test &&
      ((e) =>
        test(e) && !exceptions.some((x) => appliesTo(x.group, e) && x.test(e))),
  };
}

export function estimate(sample, test) {
  let total = 0;
  let matched = 0;
  let sampled = 0;
  let hits = 0;
  const hitEvents = [];
  const bars = sample.windows.map((w) => {
    const n = w.events.length;
    const m = n ? w.events.filter(test) : [];
    for (const e of m) hitEvents.push(e);
    const est = n ? (m.length / n) * w.total : 0;
    total += w.total;
    matched += est;
    sampled += n;
    hits += m.length;
    return { total: w.total, matched: est };
  });
  return {
    total,
    matched: Math.round(matched),
    share: total ? matched / total : 0,
    exact: sampled >= total,
    sampled,
    hits,
    bars,
    events: hitEvents,
  };
}

export const passesOf = (sample, test) =>
  estimate(sample, (e) => e.outcome === "pass" && test(e)).matched;
