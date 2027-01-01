import {
  METRIC_FIELDS,
  METRIC_PRESETS,
  METRIC_WINDOWS,
  RULE_FIELDS,
  SIGNAL_CATALOG,
} from "virtual:cap-demo-server";
import { countryName } from "../../../capd/dashboard/src/lib/geo.js";
import {
  CONNECTOR_KINDS,
  CONNECTOR_SIGNALS,
  CONNECTORS,
} from "../../../capd/src/account/connector-catalog.js";
import {
  domainEnding,
  emailDomain,
  FREE_PROVIDERS,
  matchesLabel,
  relayDomain,
} from "../../../capd/src/account/email-names.js";
import { integrationPrompt } from "../../../capd/src/account/integration-prompt.js";
import { REASONS, SENSITIVE_EVENTS } from "../../../capd/src/account/policy.js";
import {
  BOT_WEIGHTS,
  covered,
  REASON_SIGNALS,
  riskScores,
  SCORE_WEIGHTS,
  SIGNAL_NAMES,
  splitScore,
  weakerIpTypes,
} from "../../../capd/src/account/risk.js";
import {
  EXPLORE_FIELDS,
  EXPLORE_GROUPS,
  EXPLORE_OPS,
  EXPLORE_SPLITS,
} from "../../../capd/src/events/queries.js";
import { ENUMS, SIGNALS } from "../../../capd/src/events/schema.js";
import { botId } from "../../../capd/src/policy/bots.js";
import { isIp, parseCidr } from "../../../capd/src/policy/ip.js";
import { pawName } from "../../../capd/src/policy/pawname.js";
import { SIGNAL_LABELS } from "../../../capd/src/policy/reasons.js";
import {
  isAccountFlag,
  laneOrder,
  orderRules,
  ruleConditions,
} from "../../../capd/src/policy/rule-order.js";
import {
  ACCOUNT_KEY,
  ACCOUNT_RULES,
  accountData,
  CUSTOM_PREFIX,
  EVENT_LABELS,
  RULE_NAMES,
  SIGNAL_CATEGORIES,
  signalId,
  signalInfo,
  stepOf,
  THRESHOLD,
} from "./accounts.js";
import { listEvents, parseFilters, resolveRange } from "./analytics.js";
import { eventStore } from "./event-store.js";
import { sourceOf } from "./handlers.js";
import { DAY, HOUR, h2 } from "./model.js";
import { panelRoutes } from "./panels.js";
import { isAccountRule } from "./policy.js";
import { reviewAgentRoutes } from "./review-agent.js";

const LIST_PREFIX = { user: "account", device: "visitor", ip: "ip" };
const ENTITY_FIELD = { user: "account", device: "fp", ip: "ip" };
const ENTRY_OF = {
  user: "account",
  device: "visitor",
  ip: "ip",
  cidr: "cidr",
  asn: "asn",
  country: "country",
};
const KIND_OF = { account: "user", visitor: "device", ip: "ip", cidr: "cidr" };
const LIST_FIELDS = new Set(["list", "account_list"]);
const OUTCOMES = ["allow", "challenge", "deny"];
const BACKTEST_TEXT = {
  ip: "ip",
  country: "country",
  asn_org: "asn_org",
  ua: "ua",
  browser: "browser",
  os: "os",
  platform: "platform",
  lang: "lang",
  visitor: "fp",
};
const BACKTEST_NUMBERS = { asn: false, risk_ato: true, risk_abuse: true };
const BACKTEST_SKIPS = {
  live: "needs counts or account state from the moment of the event",
  unstored: "isn't stored with account events",
  masked: "IPs are masked in stored events",
  pattern: "regular expressions don't run on this storage",
  range: "IP ranges that don't end on a whole byte can't be replayed",
  size: "the list is too large to replay",
  missing: "the list doesn't exist",
};
const BACKTEST_PARTIAL = {
  unstored: "Email domains on the list",
  masked: "IPs on the list",
  range: "IP ranges on the list",
};
const KEY_LISTS = {
  block: {
    prefix: "blk_",
    name: "Blocked on",
    description: "Created from this key's IP blocking rules",
    rule: "blocklist-account",
    ruleName: "Block users and devices on the block list",
  },
  challenge: {
    prefix: "chl_",
    name: "Challenged on",
    description: "Users, devices and IPs this key asks for a code",
    rule: "challengelist",
    ruleName: "Ask for a code from the challenge list",
  },
  allow: {
    prefix: "alw_",
    name: "Marked safe on",
    description: "Accounts you reviewed and let through every account rule",
    rule: "allowlist-account",
    ruleName: "Allow accounts marked safe",
  },
};
const MANAGED_RULES = new Set([
  "blocklist",
  "blocklist-account",
  "challengelist",
  "allowlist-account",
]);
const CHANGE_FLAGS = [
  "signal:new_device",
  "signal:new_country",
  "signal:new_isp",
  "signal:new_os",
  "signal:impossible_travel",
];
const SCORE_KEYS = [
  ["account_takeover", "risk_ato"],
  ["account_abuse", "risk_abuse"],
  ["bot", "bot"],
];

export function accountRoutes({
  route,
  fail,
  findKey,
  state,
  save,
  validateRules,
  projectOf,
  retention,
}) {
  state.accounts ??= {
    reviews: {},
    removed: [],
    metrics: [],
    customSignals: [],
  };
  const store = state.accounts;
  store.signalWeights ??= {};
  store.connectors ??= {
    ipqs: {
      enabled: true,
      secret: "set",
      options: { threshold: 85 },
      events: "all",
    },
    kickbox: { enabled: true, secret: "set", options: {}, events: ["signup"] },
    greynoise: {
      enabled: false,
      secret: "set",
      options: {},
      events: "all",
    },
  };
  state.rules[ACCOUNT_KEY] ??= [];
  for (const rule of ACCOUNT_RULES)
    if (!state.rules[ACCOUNT_KEY].some((x) => x.id === rule.id))
      state.rules[ACCOUNT_KEY].push(structuredClone(rule));
  state.rules[ACCOUNT_KEY] = laneOrder(state.rules[ACCOUNT_KEY]);

  const removed = () => new Set(store.removed);
  const observing = (sk) => findKey(sk)?.config?.account?.mode === "observe";
  const recordedAs = (e) =>
    e.outcome === "challenge" && e.flags.includes("signal:credential_stuffing")
      ? {
          ...e,
          outcome: "pass",
          rule: "",
          flags: [...e.flags, "account_observe:challenge"],
        }
      : e;
  const all = (sk) => {
    if (sk !== ACCOUNT_KEY) return [];
    const { events } = accountData();
    const list = store.removed.length
      ? events.filter((e) => !store.removed.includes(e.account))
      : events;
    return observing(sk) ? list.map(recordedAs) : list;
  };
  const rangeOf = (query, fallback = "7d") =>
    resolveRange(
      {
        range: query.get("range") ?? fallback,
        from: query.get("from") ?? undefined,
        to: query.get("to") ?? undefined,
      },
      90,
    );
  const firstAt = (list, ts) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].ts < ts) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const within = (sk, r) => {
    const list = all(sk);
    return list.slice(firstAt(list, r.from), firstAt(list, r.to));
  };
  const label = (id) =>
    store.removed.includes(id)
      ? null
      : (accountData().accounts.get(id)?.label ?? null);
  const labelsOf = (ids) =>
    Object.fromEntries(
      ids.filter((id) => label(id)).map((id) => [id, label(id)]),
    );
  const personOf = (id) => {
    if (removed().has(id)) return null;
    const a = accountData().accounts.get(id);
    return a && (a.label || a.name || a.avatar)
      ? {
          label: a.label ?? null,
          name: a.name ?? null,
          avatar: a.avatar ?? null,
        }
      : null;
  };
  const withKey = (fn) => (ctx) => {
    if (!findKey(ctx.params.siteKey)) return fail("Key not found");
    return fn(ctx);
  };

  const live = (i) => !i.expires || i.expires > Date.now();
  const projectId = (sk) => projectOf(sk)?.id ?? sk;
  const usable = (sk, l) => !!l.source || l.project === projectId(sk);
  const listsOf = (kind, value, sk = ACCOUNT_KEY) =>
    state.lists
      .filter((l) => usable(sk, l))
      .filter((l) =>
        l.items.some(
          (i) => i.kind === LIST_PREFIX[kind] && i.value === value && live(i),
        ),
      )
      .map((l) => ({ id: l.id, name: l.name }));
  const keyList = (sk, action) =>
    state.lists.find(
      (l) => l.id === `${KEY_LISTS[action].prefix}${projectId(sk)}`,
    );
  const blockState = (sk, kind, value, actions = ["block", "challenge"]) => {
    for (const action of actions) {
      const i = keyList(sk, action)?.items.find(
        (x) => x.kind === ENTRY_OF[kind] && x.value === value && live(x),
      );
      if (i)
        return {
          action,
          expiresAt: i.expires ?? null,
          note: i.note ?? "",
          by: i.by ?? null,
          addedAt: i.added ?? null,
        };
    }
    return null;
  };
  const blockOf = (kind, value) => blockState(ACCOUNT_KEY, kind, value);
  const markOf = (kind, value) =>
    blockState(ACCOUNT_KEY, kind, value, ["block", "challenge", "allow"]);
  const setBlock = (sk, kind, value, next) => {
    const entry = ENTRY_OF[kind];
    for (const action of Object.keys(KEY_LISTS)) {
      const l = keyList(sk, action);
      if (l)
        l.items = l.items.filter(
          (i) => !(i.kind === entry && i.value === value),
        );
    }
    if (!next) return;
    const spec = KEY_LISTS[next.action];
    const id = `${spec.prefix}${projectId(sk)}`;
    if (!keyList(sk, next.action))
      state.lists.push({
        id,
        project: projectId(sk),
        name: `${spec.name} ${projectOf(sk)?.name || sk}`,
        description: spec.description,
        created: Date.now(),
        items: [],
      });
    state.rules[sk] ??= [];
    if (
      !state.rules[sk].some(
        (r) =>
          r.action === next.action &&
          r.conditions.some((c) => LIST_FIELDS.has(c.field) && c.value === id),
      )
    )
      state.rules[sk] = orderRules(
        [
          {
            id: spec.rule,
            name: spec.ruleName,
            enabled: true,
            match: "all",
            conditions: [{ field: "account_list", op: "in_list", value: id }],
            action: next.action,
          },
          ...state.rules[sk],
        ],
        isAccountRule,
      );
    keyList(sk, next.action).items.push({
      kind: entry,
      value,
      note: next.note ?? "",
      added: Date.now(),
      expires: next.expiresAt ?? null,
      by: next.by ?? "dashboard",
    });
  };
  const logReview = (id, entry) => {
    store.reviewLog ??= {};
    store.reviewLog[id] = [entry, ...(store.reviewLog[id] ?? [])].slice(0, 20);
  };
  const seedLog = (id) => {
    store.reviewLog ??= {};
    store.reviewLog[id] ??= historyOf(id);
  };
  const historyOf = (id) => {
    const log = store.reviewLog?.[id];
    if (log?.length) return log;
    const v = reviewOf(id);
    return v ? [v] : [];
  };
  const reviewOf = (id) => {
    const v = store.reviews[id];
    if (!v) return null;
    return {
      verdict: v.verdict,
      decision: v.decision,
      by: v.by,
      at: v.at,
      note: v.note,
      expiresAt: v.expiresAt,
    };
  };

  const count = (list, fn) => list.reduce((n, e) => n + (fn(e) ? 1 : 0), 0);
  const distinct = (list, key) =>
    new Set(list.map((e) => e[key]).filter((v) => v != null && v !== "")).size;
  const failed = (e) => stepOf(e.action) === "failed";
  const succeeded = (e) => stepOf(e.action) === "succeeded";
  const isLogin = (e) => e.event === "login";
  const top = (list, key, n = 10, extra = () => ({})) => {
    const groups = new Map();
    for (const e of list) {
      const v = typeof key === "function" ? key(e) : e[key];
      if (v == null || v === "") continue;
      for (const one of Array.isArray(v) ? v : [v]) {
        if (!groups.has(one)) groups.set(one, []);
        groups.get(one).push(e);
      }
    }
    return [...groups]
      .map(([v, rows]) => ({ v, n: rows.length, ...extra(rows, v) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, n);
  };
  const series = (list, r, bucket, fields) => {
    const start = Math.floor(r.from / bucket) * bucket;
    const slots = Math.max(1, Math.ceil((r.to - start) / bucket));
    const out = Array.from({ length: slots }, (_, i) => ({
      b: start + i * bucket,
      ...Object.fromEntries(Object.keys(fields).map((k) => [k, 0])),
    }));
    for (const e of list) {
      const i = Math.floor((e.ts - start) / bucket);
      if (i < 0 || i >= slots) continue;
      for (const [k, fn] of Object.entries(fields)) if (fn(e)) out[i][k]++;
    }
    return out;
  };
  const daily = (r) => (r.to - r.from > 2 * DAY ? DAY : HOUR);
  const strengthOf = (id) =>
    Math.max(
      ...Object.values(
        signalInfo(id.startsWith("account:") ? id : `signal:${id}`).weights,
      ),
    );
  const signalsIn = (list) =>
    [
      ...new Set(
        list.flatMap((e) =>
          e.flags.filter((f) => !f.startsWith("method:")).map(signalId),
        ),
      ),
    ].sort((a, b) => strengthOf(b) - strengthOf(a));
  const latestBy = (list) =>
    list.reduce((a, b) => (b.ts > a.ts ? b : a), list[0]);
  const scoresOf = (e) =>
    e
      ? { ato: e.risk_ato, abuse: e.risk_abuse, bot: e.bot }
      : { ato: null, abuse: null, bot: null };
  const peakOf = (s) => Math.max(s.ato ?? 0, s.abuse ?? 0, s.bot ?? 0);
  const outcomes = (list) => ({
    pass: count(list, (e) => e.outcome === "pass"),
    challenge: count(list, (e) => e.outcome === "challenge"),
    block: count(list, (e) => e.outcome === "block"),
  });
  const short = (e) => ({
    ts: e.ts,
    account: e.account,
    ip: e.ip,
    asn: e.asn,
    org: e.asn_org,
    fp: e.fp,
    browser: e.browser,
    os: e.os,
    platform: e.platform,
    country: e.country,
    city: e.city,
  });
  const reviewEvent = (e) => ({
    ts: e.ts,
    event_action: e.action,
    event_outcome: e.outcome,
    rule: e.rule,
    country: e.country ?? "",
    city: e.city ?? "",
    ip: e.ip,
    org: e.asn_org ?? "",
    browser: e.browser,
    os: e.os,
    platform: e.platform,
    fp: e.fp,
    risk_ato: e.risk_ato,
    risk_abuse: e.risk_abuse,
  });
  const fullEvent = (sk, e) => ({
    id: e.id,
    ts: e.ts,
    site_key: sk,
    type: "account",
    outcome: e.outcome,
    reason: e.reason,
    ip: e.ip,
    country: e.country,
    asn: e.asn,
    asn_org: e.asn_org,
    ua: e.ua,
    browser: e.browser,
    os: e.os,
    platform: e.platform,
    origin: null,
    lang: e.lang,
    fp: e.fp,
    protocol: null,
    solve_ms: null,
    score: e.score,
    verdict: null,
    agent: null,
    agent_confidence: null,
    agent_verified: false,
    flags: e.flags,
    rule: e.rule || null,
    token_id: null,
    city: e.city,
    lat: e.lat,
    lon: e.lon,
    account: e.account,
    action: e.action,
    risk_ato: e.risk_ato,
    risk_abuse: e.risk_abuse,
    bot: e.bot,
    lists: [],
    label: label(e.account),
  });

  const passing = (list, field, f) => {
    const filters = parseFilters(f);
    if (!filters.length) return list;
    const groups = [
      ...Map.groupBy(filters, (x) => `${x.neg}${x.field}`).values(),
    ];
    const test = (g) => (e) =>
      matches(e, {
        field: g[0].field,
        op: "in",
        value: g.map((x) => x.value),
      });
    const wanted = groups.filter((g) => !g[0].neg).map(test);
    const unwanted = groups.filter((g) => g[0].neg).map(test);
    const found = new Set(
      list.filter((e) => wanted.every((t) => t(e))).map((e) => e[field]),
    );
    for (const e of list)
      if (unwanted.some((t) => t(e))) found.delete(e[field]);
    return list.filter((e) => found.has(e[field]));
  };

  const entityRows = (sk, kind, r, f) => {
    const field = ENTITY_FIELD[kind];
    const groups = new Map();
    for (const e of passing(within(sk, r), field, f)) {
      const v = e[field];
      if (!v) continue;
      if (!groups.has(v)) groups.set(v, []);
      groups.get(v).push(e);
    }
    const firstSeen = new Map();
    for (const e of all(sk))
      if (!firstSeen.has(e[field])) firstSeen.set(e[field], e.ts);
    return [...groups].map(([v, list]) => {
      const latest = latestBy(list);
      return {
        v,
        events: list.length,
        first: list[0].ts,
        last: latest.ts,
        scores: scoresOf(latest),
        users: distinct(list, "account"),
        devices: distinct(list, "fp"),
        ips: distinct(list, "ip"),
        countries: distinct(list, "country"),
        outcomes: outcomes(list),
        failed: count(list, failed),
        succeeded: count(list, succeeded),
        latest: short(latest),
        people: [...new Set(list.map((e) => e.account))].slice(0, 3),
        signals: signalsIn(list),
        ...(kind === "ip" && {
          kinds: accountData().ipInfo.get(v)?.kinds ?? [],
        }),
        fresh: firstSeen.get(v) >= r.from,
      };
    });
  };
  const PRESET_TEST = {
    all: () => true,
    risky: (row) => peakOf(row.scores) >= THRESHOLD,
    new: (row) => row.fresh,
    challenged: (row) => row.outcomes.challenge > 0,
    denied: (row) => row.outcomes.block > 0,
    failed: (row) => row.failed > 0,
  };
  const SORT_BY = {
    last: (row) => row.last,
    risk: (row) => peakOf(row.scores),
    ato: (row) => row.scores.ato ?? -1,
    abuse: (row) => row.scores.abuse ?? -1,
    bot: (row) => row.scores.bot ?? -1,
    events: (row) => row.events,
    devices: (row) => row.devices,
    ips: (row) => row.ips,
    users: (row) => row.users,
    first: (row) => row.first,
  };

  const directory = (sk, kind, query) => {
    const r = rangeOf(query);
    const preset = PRESET_TEST[query.get("preset")]
      ? query.get("preset")
      : "all";
    const needle = query.get("search")?.trim().toLowerCase();
    const list = query.get("list");
    let rows = entityRows(sk, kind, r, query.getAll("f"));
    if (list) {
      const members =
        list === "none"
          ? null
          : new Set(
              state.lists
                .find((l) => l.id === list)
                ?.items.filter((i) => i.kind === LIST_PREFIX[kind])
                .map((i) => i.value) ?? [],
            );
      const listed = new Set(
        state.lists.flatMap((l) =>
          (usable(sk, l) ? l.items : [])
            .filter((i) => i.kind === LIST_PREFIX[kind])
            .map((i) => i.value),
        ),
      );
      rows = rows.filter((row) =>
        members ? members.has(row.v) : !listed.has(row.v),
      );
    }
    if (needle)
      rows = rows.filter(
        (row) =>
          row.v.toLowerCase().startsWith(needle) ||
          (kind === "user" && matchesLabel(label(row.v), needle)) ||
          (kind === "device" && pawName(row.v) === needle),
      );
    const sort = SORT_BY[query.get("sort")] ?? SORT_BY.last;
    return {
      r,
      rows,
      picked: rows
        .filter(PRESET_TEST[preset])
        .sort((a, b) => sort(b) - sort(a) || b.last - a.last),
    };
  };

  route(
    "GET",
    "/keys/:siteKey/entities/:kind",
    withKey(({ params, query }) => {
      const kind = params.kind;
      if (!ENTITY_FIELD[kind])
        return fail("Pick an entity: user, device or ip");
      const limit = Math.min(
        Math.max(Number(query.get("limit")) || 50, 1),
        100,
      );
      const page = Math.max(Number(query.get("page")) || 1, 1);
      const { r, rows, picked } = directory(params.siteKey, kind, query);
      const counts = Object.fromEntries(
        Object.entries(PRESET_TEST).map(([id, test]) => [
          id,
          count(rows, test),
        ]),
      );
      const pageRows = picked.slice((page - 1) * limit, page * limit);
      const people = [
        ...new Set(
          pageRows.flatMap((row) => [
            ...(kind === "user" ? [row.v] : []),
            ...row.people,
            row.latest.account,
          ]),
        ),
      ];
      return {
        kind,
        range: { from: r.from, to: r.to },
        page,
        limit,
        total: picked.length,
        counts,
        threshold: THRESHOLD,
        rows: pageRows.map(({ fresh, ...row }) => ({
          ...row,
          lists: listsOf(kind, row.v),
          block: markOf(kind, row.v),
          ...(kind === "user" && { review: reviewOf(row.v) }),
        })),
        labels: labelsOf(people),
      };
    }),
  );

  const csvCell = (v) => {
    if (v == null) return "";
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const iso = (ts) => (ts ? new Date(ts).toISOString() : null);
  const ENTITY_CSV = [
    ["id", (r) => r.v],
    ["label", (r) => label(r.v), "user"],
    ["takeover", (r) => r.scores.ato],
    ["abuse", (r) => r.scores.abuse],
    ["bot", (r) => r.scores.bot],
    ["events", (r) => r.events],
    ["first_seen", (r) => iso(r.first)],
    ["last_seen", (r) => iso(r.last)],
    ["users", (r) => r.users],
    ["devices", (r) => r.devices],
    ["ips", (r) => r.ips],
    ["countries", (r) => r.countries],
    ["allowed", (r) => r.outcomes.pass],
    ["challenged", (r) => r.outcomes.challenge],
    ["denied", (r) => r.outcomes.block],
    ["failed_logins", (r) => r.failed],
    ["succeeded_logins", (r) => r.succeeded],
    ["country", (r) => r.latest.country],
    ["city", (r) => r.latest.city],
    ["network", (r) => r.latest.org],
    ["asn", (r) => r.latest.asn],
    ["ip", (r) => r.latest.ip],
    ["device", (r) => r.latest.fp],
    ["browser", (r) => r.latest.browser],
    ["os", (r) => r.latest.os],
    ["latest_user", (r) => r.latest.account],
    ["latest_user_label", (r) => label(r.latest.account)],
    [
      "lists",
      (r, kind) =>
        listsOf(kind, r.v)
          .map((l) => l.name)
          .join("; "),
    ],
    ["signals", (r) => r.signals.join("; ")],
  ];

  route(
    "GET",
    "/keys/:siteKey/entities/:kind/export",
    withKey(({ params, query }) => {
      const kind = params.kind;
      if (!ENTITY_FIELD[kind])
        return fail("Pick an entity: user, device or ip");
      const columns = ENTITY_CSV.filter(([, , only]) => !only || only === kind);
      const { picked } = directory(params.siteKey, kind, query);
      const lines = [
        columns.map(([name]) => name).join(","),
        ...picked
          .slice(0, 5000)
          .map((row) =>
            columns.map(([, get]) => csvCell(get(row, kind))).join(","),
          ),
      ];
      return {
        export: true,
        body: `${lines.join("\n")}\n`,
        type: "text/csv; charset=utf-8",
        filename: `cap-${params.siteKey}-${kind}s-${new Date().toISOString().slice(0, 10)}.csv`,
      };
    }),
  );

  const riskSummary = (list) => {
    const byUser = new Map();
    for (const e of list) byUser.set(e.account, e);
    const byDevice = new Map();
    for (const e of list) byDevice.set(e.fp, e);
    return {
      logins: count(list, (e) => isLogin(e) && e.action !== "login:attempt"),
      succeeded: count(list, (e) => isLogin(e) && succeeded(e)),
      failed: count(list, (e) => isLogin(e) && failed(e)),
      challenged: count(list, (e) => e.outcome === "challenge"),
      denied: count(list, (e) => e.outcome === "block"),
      users: byUser.size,
      risky: count(
        [...byUser.values()],
        (e) => peakOf(scoresOf(e)) >= THRESHOLD,
      ),
      riskyDevices: count(
        [...byDevice.values()],
        (e) => peakOf(scoresOf(e)) >= THRESHOLD,
      ),
      newUsers: count(list, (e) => e.action === "signup:succeeded"),
    };
  };

  route(
    "GET",
    "/keys/:siteKey/accounts/overview",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const r = rangeOf(query);
      const list = within(sk, r);
      const prev = all(sk).filter(
        (e) => e.ts >= r.from - (r.to - r.from) && e.ts < r.from,
      );
      const logins = list.filter(
        (e) => isLogin(e) && e.action !== "login:attempt",
      );
      const stepups = list.filter((e) => e.stepup === "ok");
      const byAccount = top(logins, "account", 8, (rows) => ({
        failed: count(rows, failed),
        succeeded: count(rows, succeeded),
        networks: distinct(rows, "asn"),
        ips: distinct(rows, "ip"),
        challenged: count(
          list.filter((e) => e.account === rows[0].account),
          (e) => e.outcome === "challenge",
        ),
        last: latestBy(rows).ts,
      })).sort((a, b) => b.failed - a.failed);
      const userRows = entityRows(sk, "user", r);
      const deviceRows = entityRows(sk, "device", r);
      const riskRow = (row, extra) => ({
        ...extra,
        risk_ato: row.scores.ato,
        risk_abuse: row.scores.abuse,
        peak: peakOf(row.scores),
        n: row.events,
        failed: row.failed,
        challenged: row.outcomes.challenge,
        blocked: row.outcomes.block,
        last: row.last,
        bot: row.scores.bot,
      });
      return {
        range: { from: r.from, to: r.to, bucket: r.bucket },
        totals: {
          logins: logins.length,
          failed: count(logins, failed),
          unknown: count(logins, (e) => e.reason === "unknown_account"),
          succeeded: count(logins, succeeded),
          signups: count(list, (e) => e.action === "signup:succeeded"),
          challenged: count(list, (e) => e.outcome === "challenge"),
          stepups: stepups.length,
          accounts: distinct(list, "account"),
        },
        accounts: byAccount.map(({ n, ...a }) => ({ ...a, label: label(a.v) })),
        networks: top(list, "asn", 8, (rows) => ({
          label: rows[0].asn_org ?? `AS${rows[0].asn}`,
          country: rows[0].country,
          accounts: distinct(rows, "account"),
          failed: count(rows, failed),
          unknown: count(rows, (e) => e.reason === "unknown_account"),
        })).map(({ n, ...x }) => x),
        series: series(list, r, r.bucket, {
          logins: (e) => isLogin(e) && e.action !== "login:attempt",
          unknown: (e) => e.reason === "unknown_account",
          stepups: (e) => e.stepup === "ok",
          failed: (e) => isLogin(e) && failed(e),
          succeeded: (e) => isLogin(e) && succeeded(e),
          signups: (e) => e.action === "signup:succeeded",
          challenged: (e) => e.outcome === "challenge",
        }),
        reasons: top(
          list.filter((e) => e.reason && !failed(e)),
          "reason",
          8,
          (rows) => ({
            accounts: distinct(rows, "account"),
          }),
        ),
        failures: top(logins.filter(failed), "reason", 8, (rows) => ({
          accounts: distinct(rows, "account"),
        })),
        countries: top(logins, "country", 10, (rows) => ({
          attempts: rows.length,
          failed: count(rows, failed),
          accounts: distinct(rows, "account"),
        })).map(({ n, ...x }) => x),
        ips: top(logins, "ip", 8, (rows) => ({
          country: rows[0].country,
          label: `AS${rows[0].asn}`,
          accounts: distinct(rows, "account"),
          failed: count(rows, failed),
          last: latestBy(rows).ts,
        }))
          .sort((a, b) => b.failed - a.failed)
          .map(({ n, ...x }) => x),
        verdicts: {
          allowed: count(list, (e) => e.outcome === "pass"),
          challenged: count(list, (e) => e.outcome === "challenge"),
          denied: count(list, (e) => e.outcome === "block"),
          observed: count(list, (e) =>
            e.flags.some((f) => f.startsWith("account_observe:")),
          ),
        },
        methods: top(logins, "method", 6, (rows) => ({
          attempts: rows.length,
          succeeded: count(rows, succeeded),
          failed: count(rows, failed),
          challenged: count(rows, (e) => e.outcome === "challenge"),
          accounts: distinct(rows, "account"),
        })).map(({ n, ...x }) => x),
        factors: [
          {
            v: "email",
            n: stepups.length,
            stepups: stepups.length,
            trusted: distinct(stepups, "account"),
            accounts: distinct(stepups, "account"),
          },
        ],
        recent: list
          .slice(-12)
          .reverse()
          .map((e) => ({
            id: e.id,
            ts: e.ts,
            account: e.account,
            action: e.action,
            outcome: e.outcome,
            reason: e.reason ?? "",
            country: e.country ?? "",
            asn: e.asn ?? 0,
            asn_org: e.asn_org ?? "",
            ip: e.ip,
            flags: e.flags,
          })),
        stepups: {
          issued: count(
            list,
            (e) => e.outcome === "challenge" && e.action.endsWith("attempt"),
          ),
          confirmed: stepups.length,
          wrong: Math.round(stepups.length * 0.08),
          locked: 0,
          trusted: distinct(stepups, "account"),
          devices: distinct(stepups, "fp"),
        },
        risk: {
          threshold: THRESHOLD,
          current: riskSummary(list),
          previous: riskSummary(prev),
          users: userRows
            .filter((row) => peakOf(row.scores) >= THRESHOLD)
            .sort((a, b) => peakOf(b.scores) - peakOf(a.scores))
            .slice(0, 8)
            .map((row) =>
              riskRow(row, {
                account: row.v,
                devices: row.devices,
                country:
                  row.latest && list.find((e) => e.account === row.v)?.country,
                label: label(row.v),
              }),
            ),
          devices: deviceRows
            .filter((row) => peakOf(row.scores) >= THRESHOLD)
            .sort((a, b) => b.users - a.users)
            .slice(0, 8)
            .map((row) =>
              riskRow(row, {
                fp: row.v,
                accounts: row.users,
                browser: row.latest.browser,
                os: row.latest.os,
                country: list.find((e) => e.fp === row.v)?.country ?? "",
                block: blockOf("device", row.v),
              }),
            ),
          series: series(list, r, r.bucket, {
            risky: (e) => peakOf(scoresOf(e)) >= THRESHOLD,
          }).map(({ b, risky }) => ({ b, risky })),
        },
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/accounts/insight",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const event = query.get("event") === "signup" ? "signup" : "login";
      const r = rangeOf(query);
      const pick = (from, to) =>
        all(sk).filter((e) => e.event === event && e.ts >= from && e.ts < to);
      const list = pick(r.from, r.to);
      const prev = pick(r.from - (r.to - r.from), r.from);
      const stats = (rows) => {
        const tries = rows.filter((e) => e.action.endsWith("attempt"));
        return {
          attempts: tries.length,
          failed: count(rows, failed),
          succeeded: count(rows, succeeded),
          allowed: count(tries, (e) => e.outcome === "pass"),
          challenged: count(tries, (e) => e.outcome === "challenge"),
          denied: count(tries, (e) => e.outcome === "block"),
          stepups: count(rows, (e) => e.stepup === "ok"),
          accounts: distinct(rows, "account"),
        };
      };
      const tries = list.filter((e) => e.action.endsWith("attempt"));
      const attack = list.filter((e) =>
        e.flags.includes("signal:credential_stuffing"),
      );
      return {
        event,
        range: { from: r.from, to: r.to, bucket: r.bucket },
        current: stats(list),
        previous: stats(prev),
        series: series(list, r, r.bucket, {
          attempts: (e) => e.action.endsWith("attempt"),
          failed,
          succeeded,
          allowed: (e) => e.action.endsWith("attempt") && e.outcome === "pass",
          challenged: (e) =>
            e.action.endsWith("attempt") && e.outcome === "challenge",
          denied: (e) => e.action.endsWith("attempt") && e.outcome === "block",
        }),
        actions: series(tries, r, r.bucket, {
          allowed: (e) => e.outcome === "pass",
          challenged: (e) => e.outcome === "challenge",
          denied: (e) => e.outcome === "block",
        }),
        rules: top(
          tries.filter((e) => e.rule),
          "rule",
          8,
          (rows) => ({
            allowed: count(rows, (e) => e.outcome === "pass"),
            challenged: count(rows, (e) => e.outcome === "challenge"),
            denied: count(rows, (e) => e.outcome === "block"),
            accounts: distinct(rows, "account"),
            last: latestBy(rows).ts,
          }),
        ),
        signals: top(
          tries,
          (e) => e.flags.filter((f) => !f.startsWith("method:")),
          10,
          (rows, v) => ({
            accounts: distinct(rows, "account"),
            kind: v.startsWith("signal:") ? "signal" : "account",
            id: signalId(v),
          }),
        ),
        reasons: top(list.filter(failed), "reason", 8, (rows) => ({
          accounts: distinct(rows, "account"),
        })),
        methods: top(list, "method", 6, (rows) => ({
          attempts: count(rows, (e) => e.action.endsWith("attempt")),
          succeeded: count(rows, succeeded),
          failed: count(rows, failed),
          accounts: distinct(rows, "account"),
        })).map(({ n, ...x }) => x),
        attack: {
          n: attack.length,
          previous: 0,
          now: count(attack, (e) => e.ts > Date.now() - 15 * 60_000),
          last: attack.at(-1)?.ts ?? null,
          series: attack.length
            ? series(attack, r, r.bucket, { n: () => true }).filter((p) => p.n)
            : [],
        },
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/accounts/integration",
    withKey(({ params }) => {
      const list = all(params.siteKey);
      const n = (fn) => count(list, fn);
      const sv = n(
        (e) => e.action.endsWith("attempt") || e.event === "transaction",
      );
      return {
        success: true,
        ready: list.length > 0,
        mode: observing(params.siteKey) ? "observe" : "enforce",
        counts: {
          bind: sv,
          bind_device: sv,
          sv,
          sv_label: sv,
          sv_ident: sv,
          sv_network: sv,
          ev_login: n((e) => e.event === "login"),
          ev_signup: n((e) => e.event === "signup"),
          ev_transaction: n((e) => e.event === "transaction"),
          ev_password_reset_request: n(
            (e) => e.event === "password_reset_request",
          ),
          rep_ok: n(succeeded),
          rep_fail: n(failed),
          stepup_ok: n((e) => e.stepup === "ok"),
        },
        checks: list.length
          ? [
              {
                id: "siteverify",
                status: "ok",
                title: `siteverify received an account ${sv} times`,
              },
              {
                id: "report",
                status: "ok",
                title: `Your server reported ${n(succeeded) + n(failed)} outcomes`,
              },
            ]
          : [],
        prompt: integrationPrompt({
          siteKey: params.siteKey,
          endpoint: location.origin,
          docs: "https://trycap.dev/guide/capd/accounts",
        }),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/accounts/labels",
    withKey(({ query }) => {
      const ids = (query.get("h") ?? "").split(",").filter(Boolean);
      if (!query.get("profile")) return labelsOf(ids);
      return Object.fromEntries(
        ids.map((id) => [id, personOf(id)]).filter(([, p]) => p),
      );
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/accounts/lookup",
    withKey(({ body }) => {
      const want = String(body?.identifier ?? body?.id ?? "")
        .normalize("NFKC")
        .trim()
        .toLowerCase();
      if (!want) return fail("Send an identifier or an id");
      const hit = [...accountData().accounts.values()].find(
        (a) => a.label?.toLowerCase() === want && !removed().has(a.id),
      );
      const account =
        hit?.id ??
        [...want]
          .reduce(
            ([a, b], c) => {
              const next = h2(a, c.codePointAt(0));
              return [next, h2(b, next)];
            },
            [0x2545f491, 0x9e3779b9],
          )
          .map((x) => (x >>> 0).toString(16).padStart(8, "0"))
          .join("");
      return {
        success: true,
        account,
        identifier: account,
        label: hit?.label ?? null,
        mapped: false,
      };
    }),
  );

  const profileEvents = (sk, list, query) => {
    const limit = Math.min(Number(query.get("limit")) || 25, 100);
    const cursor = query.get("cursor");
    const before = cursor
      ? Number(cursor.split(".")[0])
      : Number.POSITIVE_INFINITY;
    const narrow = (e) =>
      (!query.get("event") || e.event === query.get("event")) &&
      (!query.get("outcome") || e.outcome === query.get("outcome")) &&
      (!query.get("status") || stepOf(e.action) === query.get("status")) &&
      (query.get("changes") !== "1" ||
        CHANGE_FLAGS.some((f) => e.flags.includes(f)));
    const rows = list
      .filter((e) => e.ts < before && narrow(e))
      .sort((a, b) => b.ts - a.ts);
    const page = rows.slice(0, limit);
    return {
      next: rows.length > limit ? `${page.at(-1).ts}.${page.at(-1).id}` : null,
      events: page.map((e) => fullEvent(sk, e)),
    };
  };
  const weightsOf = (n) =>
    signalInfo(`${SIGNAL_NAMES.includes(n) ? "signal" : "account"}:${n}`);
  const factorsOf = (e, key) => {
    const field = { risk_ato: "takeover", risk_abuse: "abuse" }[key] ?? "bot";
    const skip =
      field === "bot"
        ? new Set()
        : covered(e.names, (n) => {
            const { takeover, abuse } = weightsOf(n).weights;
            return takeover > 0 || abuse > 0;
          });
    const less = weakerIpTypes(e.names, (n) => weightsOf(n).weights[field]);
    const factors = e.names
      .filter((n) => !skip.has(n) && !less.has(n))
      .map((n) => {
        const { flag, weights } = weightsOf(n);
        return { flag, weight: weights[field] };
      })
      .filter((f) => f.weight > 0)
      .sort((a, b) => b.weight - a.weight);
    const points = splitScore(
      factors.map((f) => f.weight),
      e.proof && field === "takeover" ? 100 : e[key],
    );
    return factors.map((f, i) => ({ ...f, points: points[i] }));
  };
  const cameFrom = (e) => {
    if (!e.names.includes("impossible_travel")) return null;
    const last = accountData().events.findLast(
      (x) =>
        x.account === e.account &&
        x.ts < e.ts &&
        x.country &&
        (x.city !== e.city || x.country !== e.country) &&
        x.action.includes(":succeeded"),
    );
    return last
      ? { ts: last.ts, city: last.city, country: last.country }
      : null;
  };
  const explainOf = (list) =>
    Object.fromEntries(
      SCORE_KEYS.map(([id, key]) => {
        if (!list.length) return [id, { latest: null, peak: null }];
        const pack = (e) => ({
          id: e.id,
          ts: e.ts,
          value: e[key],
          source: null,
          type: "account",
          action: e.action,
          outcome: e.outcome,
          rule: e.rule || null,
          account: e.account,
          fp: e.fp,
          ip: e.ip,
          country: e.country,
          city: e.city,
          org: e.asn_org,
          browser: e.browser,
          os: e.os,
          proof: e.proof,
          cameFrom: cameFrom(e),
          factors: factorsOf(e, key),
        });
        const peak = list.reduce((a, b) => (b[key] > a[key] ? b : a), list[0]);
        return [id, { latest: pack(latestBy(list)), peak: pack(peak) }];
      }),
    );
  const takeoverOf = (list) => {
    const rows = list.filter((e) => e.risk_ato >= THRESHOLD);
    if (!rows.length) return null;
    const tally = (key, extra = () => ({})) => {
      const seen = new Map();
      for (const row of rows) {
        if (!row[key]) continue;
        const hit = seen.get(row[key]) ?? { v: row[key], n: 0, ...extra(row) };
        hit.n++;
        hit.last = row.ts;
        seen.set(row[key], hit);
      }
      return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 50);
    };
    const attempts = rows.filter((e) => e.action.includes(":attempt"));
    const won = rows.filter((e) => e.action.includes(":succeeded"));
    const fps = new Set(rows.map((e) => e.fp));
    const at = (e) => e && { id: e.id, ts: e.ts };
    return {
      threshold: THRESHOLD,
      first: at(rows[0]),
      last: at(rows.at(-1)),
      attempts: attempts.length,
      challenged: count(attempts, (e) => e.outcome === "challenge"),
      denied: count(attempts, (e) => e.outcome === "block"),
      failed: count(rows, failed),
      succeeded: won.length,
      lastSuccess: at(won.at(-1)),
      proved: count(
        list,
        (e) => e.proof && e.ts >= rows[0].ts && fps.has(e.fp),
      ),
      countries: tally("country", (e) => ({ city: e.city || null })),
      networks: tally("asn_org"),
      devices: tally("fp", (e) => ({ browser: e.browser, os: e.os })),
      accounts: tally("account"),
      ips: tally("ip", (e) => ({ org: e.asn_org, country: e.country })),
    };
  };
  const scoreTotals = (list) =>
    Object.fromEntries(
      SCORE_KEYS.map(([id, key]) => [
        id,
        list.length
          ? {
              latest: latestBy(list)[key],
              max: Math.max(...list.map((e) => e[key])),
            }
          : { latest: null, max: null },
      ]),
    );
  const facets = (list) => ({
    events: top(list, "event", 10).map(({ v, n }) => ({
      id: v,
      label: EVENT_LABELS[v] ?? v,
      n,
    })),
    outcomes: Object.fromEntries(
      top(list, "outcome", 3).map(({ v, n }) => [v, n]),
    ),
    statuses: Object.fromEntries(
      top(list, (e) => stepOf(e.action), 5).map(({ v, n }) => [v, n]),
    ),
  });
  const totals = (list) => {
    const latest = list.length ? latestBy(list) : null;
    return {
      events: list.length,
      first: list[0]?.ts ?? null,
      last: latest?.ts ?? null,
      ips: distinct(list, "ip"),
      countries: distinct(list, "country"),
      networks: distinct(list, "asn"),
      devices: distinct(list, "fp"),
      accounts: distinct(list, "account"),
      failed: count(list, failed),
      challenged: count(list, (e) => e.outcome === "challenge"),
      blocked: count(list, (e) => e.outcome === "block"),
      browser: latest?.browser ?? null,
      os: latest?.os ?? null,
      platform: latest?.platform ?? null,
    };
  };
  const activity = (list, r) => {
    const bucket = daily(r);
    return {
      range: { from: r.from, to: r.to, bucket },
      series: series(list, r, bucket, {
        attempts: (e) => e.action.endsWith("attempt") || failed(e),
        failed,
        stepups: (e) => e.stepup === "ok",
      }).filter((p) => p.attempts || p.failed || p.stepups),
      reasons: top(
        list.filter((e) => e.reason && !failed(e)),
        "reason",
        6,
        (rows) => ({
          accounts: distinct(rows, "account"),
        }),
      ),
    };
  };
  const placeRows = (list) =>
    top(list, "country", 10, (rows) => ({
      failed: count(rows, failed),
      first: rows[0].ts,
      last: latestBy(rows).ts,
    }));
  const locations = (list) =>
    top(
      list.filter((e) => e.lat != null),
      (e) => `${e.city}|${e.country}`,
      12,
      (rows) => ({
        city: rows[0].city,
        country: rows[0].country,
        lat: rows[0].lat,
        lon: rows[0].lon,
        last: latestBy(rows).ts,
      }),
    ).map(({ v, ...x }) => x);
  const trustOf = (id) => {
    const t = accountData().trust.get(id) ?? { networks: [], browsers: [] };
    const revoked = store.revoked?.[id] ?? [];
    return {
      networks: t.networks
        .filter((n) => !revoked.includes(`network:${n.asn}:${n.country}`))
        .map((n) => ({
          id: `${n.asn}:${n.country}`,
          asn: n.asn,
          org: n.org,
          country: n.country,
          at: n.at,
        })),
      browsers: t.browsers
        .filter((b) => !revoked.includes(`browser:${b.fp}`))
        .map((b) => ({
          id: b.fp,
          fp: b.fp,
          browser: b.browser,
          os: b.os,
          at: b.at,
          factor: b.factor,
        })),
    };
  };
  const accountRows = (list, id) =>
    top(list, "account", 50, (rows) => {
      const t = trustOf(rows[0].account);
      const browsers = t.browsers.filter((b) => b.fp === id).map((b) => b.id);
      const networks = id
        ? t.networks
            .filter((n) =>
              rows.some((e) => e.asn === n.asn && e.country === n.country),
            )
            .map((n) => n.id)
        : [];
      return {
        attempts: count(rows, (e) => e.action.endsWith("attempt")),
        failed: count(rows, failed),
        succeeded: count(rows, succeeded),
        challenged: count(rows, (e) => e.outcome === "challenge"),
        blocked: count(rows, (e) => e.outcome === "block"),
        stepups: count(rows, (e) => e.stepup === "ok"),
        first: rows[0].ts,
        last: latestBy(rows).ts,
        label: label(rows[0].account),
        held: true,
        trusted: browsers.length > 0 || networks.length > 0,
        trust: { browsers, networks },
        lists: listsOf("user", rows[0].account),
        scores: scoresOf(latestBy(rows)),
        outcome: count(rows, (e) => e.outcome === "block")
          ? "denied"
          : count(rows, (e) => e.outcome === "challenge")
            ? "challenged"
            : count(rows, failed) && !count(rows, succeeded)
              ? "failed"
              : count(rows, succeeded)
                ? "succeeded"
                : "checked",
      };
    }).map(({ v, ...x }) => ({ account: v, ...x }));
  const deviceRows = (list) =>
    top(list, "fp", 20, (rows) => ({
      browser: rows[0].browser,
      os: rows[0].os,
      platform: rows[0].platform,
      failed: count(rows, failed),
      challenged: count(rows, (e) => e.outcome === "challenge"),
      blocked: count(rows, (e) => e.outcome === "block"),
      first: rows[0].ts,
      last: latestBy(rows).ts,
      lists: listsOf("device", rows[0].fp),
      scores: scoresOf(latestBy(rows)),
    })).map(({ v, ...x }) => ({ fp: v, ...x }));
  const ipRows = (list) =>
    top(list, "ip", 20, (rows) => ({
      asn: rows[0].asn,
      org: rows[0].asn_org,
      country: rows[0].country,
      failed: count(rows, failed),
      first: rows[0].ts,
      last: latestBy(rows).ts,
      lists: listsOf("ip", rows[0].ip),
    })).map(({ v, ...x }) => ({ ip: v, ...x }));
  const networkRows = (list) =>
    top(list, "asn", 10, (rows) => ({
      label: rows[0].asn_org ?? `AS${rows[0].asn}`,
      country: rows[0].country,
      failed: count(rows, failed),
      first: rows[0].ts,
      last: latestBy(rows).ts,
      lists: [],
    })).map(({ v, ...x }) => ({ asn: v, ...x }));

  route(
    "GET",
    "/keys/:siteKey/users/:account",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const id = params.account;
      const a = accountData().accounts.get(id);
      if (!a || removed().has(id) || sk !== ACCOUNT_KEY)
        return fail("Account not found");
      const r = rangeOf(query);
      const mine = all(sk).filter((e) => e.account === id);
      const list = mine.filter((e) => e.ts >= r.from && e.ts < r.to);
      if (query.get("only") === "events")
        return { events: profileEvents(sk, list, query) };
      const logins = mine.filter((e) => e.action === "login:succeeded");
      const domain = a.label?.split("@")[1] ?? null;
      return {
        account: id,
        held: true,
        label: a.label,
        name: a.name ?? null,
        avatar: a.avatar ?? null,
        range: { from: r.from, to: r.to, bucket: r.bucket },
        scores: scoreTotals(list),
        explain: explainOf(list),
        takeover: takeoverOf(list),
        facets: facets(list),
        traits: {
          emailDomain: domain,
          name: a.name ?? null,
          registeredAt: a.registered ? Math.round(a.registered) : null,
          firstSeen: mine[0]?.ts ?? null,
          lastSeen: mine.at(-1)?.ts ?? null,
          lastLogin: logins.at(-1)?.ts ?? null,
          lastActive: mine.at(-1)?.ts ?? null,
          mfa: a.mfa ?? null,
          factors: a.mfa ? [a.mfa] : [],
          emailVerified: a.verified ?? null,
          aliases: 1,
          custom: {},
        },
        totals: totals(list),
        countries: placeRows(list),
        linked: {
          devices: deviceRows(list).map((d) => ({
            ...d,
            trusted: trustOf(id).browsers.some((b) => b.fp === d.fp),
          })),
          ips: ipRows(list),
          networks: networkRows(list),
          phones: [],
          emails: [],
        },
        locations: locations(list),
        trust: trustOf(id),
        lists: listsOf("user", id),
        block: markOf("user", id),
        review: reviewOf(id),
        reviewHistory: historyOf(id),
        activity: activity(list, r),
        events: profileEvents(sk, list, query),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/users/:account/export",
    withKey(({ params }) => {
      const id = params.account;
      if (!accountData().accounts.has(id) || removed().has(id))
        return fail("Account not found");
      const list = all(params.siteKey).filter((e) => e.account === id);
      return {
        success: true,
        account: id,
        label: label(id),
        exported: Date.now(),
        events: list.map((e) => fullEvent(params.siteKey, e)),
        trust: trustOf(id),
      };
    }),
  );

  route(
    "DELETE",
    "/keys/:siteKey/users/:account",
    withKey(({ params }) => {
      const id = params.account;
      if (!accountData().accounts.has(id) || removed().has(id))
        return fail("Account not found");
      const n = count(all(params.siteKey), (e) => e.account === id);
      store.removed.push(id);
      save();
      return { success: true, events: n };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/devices/:fp",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const fp = params.fp;
      const r = rangeOf(query);
      const list = within(sk, r).filter((e) => e.fp === fp);
      if (query.get("only") === "events")
        return { events: profileEvents(sk, list, query) };
      if (!list.length) return fail("Device not found");
      const dev = accountData().devices.get(fp) ?? {};
      const accounts = accountRows(list, fp);
      return {
        fp,
        range: { from: r.from, to: r.to, bucket: r.bucket },
        device: {
          browser: dev.browser,
          os: dev.os,
          platform: dev.platform,
          first: list[0].ts,
          last: list.at(-1).ts,
        },
        scores: scoreTotals(list),
        explain: explainOf(list),
        takeover: takeoverOf(list),
        facets: facets(list),
        totals: totals(list),
        accounts,
        multipleAccounts: accounts.length > 1,
        trustedBy: accounts.filter((x) => x.trusted).map((x) => x.account),
        ips: ipRows(list).map((x) => ({ ...x, n: x.n })),
        networks: networkRows(list),
        countries: placeRows(list),
        locations: locations(list),
        lists: listsOf("device", fp),
        block: markOf("device", fp),
        activity: activity(list, r),
        events: profileEvents(sk, list, query),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/ips/:ip",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const ip = params.ip;
      const r = rangeOf(query);
      const list = within(sk, r).filter((e) => e.ip === ip);
      if (query.get("only") === "events")
        return { events: profileEvents(sk, list, query) };
      if (!list.length) {
        const feed = listEvents(sk, {
          range: query.get("range") ?? "30d",
          filters: parseFilters([`ip:${ip}`]),
          limit: 200,
        }).events;
        if (!feed.length) return fail("IP not found");
        const e = feed[0];
        return {
          ip,
          range: { from: r.from, to: r.to, bucket: r.bucket },
          network: {
            asn: e.asn ?? null,
            org: e.asn_org ?? null,
            country: e.country ?? null,
            city: e.city ?? null,
            lists: [],
          },
          intel: { kinds: [], residential: !!e.asn },
          scores: scoreTotals([]),
          explain: explainOf([]),
          totals: {
            events: feed.length,
            accounts: 0,
            devices: new Set(feed.map((x) => x.fp).filter(Boolean)).size,
            first: feed.at(-1).ts,
            last: e.ts,
          },
          accounts: [],
          sharedByUsers: false,
          devices: [],
          signals: [],
          countries: placeRows([]),
          locations: locations([]),
          lists: listsOf("ip", ip),
          block: markOf("ip", ip),
          activity: activity([], r),
          events: profileEvents(sk, [], query),
        };
      }
      const info = accountData().ipInfo.get(ip) ?? {};
      return {
        ip,
        range: { from: r.from, to: r.to, bucket: r.bucket },
        network: {
          asn: info.asn ?? null,
          org: info.org ?? null,
          country: info.country ?? null,
          city: info.city ?? null,
          lists: [],
        },
        intel: {
          kinds: info.kinds ?? [],
          residential: !(info.kinds ?? []).length,
        },
        scores: scoreTotals(list),
        explain: explainOf(list),
        totals: totals(list),
        accounts: accountRows(list, null).map(({ trust, ...x }) => ({
          ...x,
          trusted: trustOf(x.account).networks.some(
            (n) => n.id === `${info.asn}:${info.country}`,
          ),
        })),
        sharedByUsers: distinct(list, "account") > 1,
        devices: deviceRows(list),
        signals: top(
          list,
          (e) => e.flags.filter((f) => !f.startsWith("method:")),
          10,
          (rows, v) => ({
            name: signalInfo(v).name,
            users: distinct(rows, "account"),
            last: latestBy(rows).ts,
          }),
        ).map(({ v, n, ...x }) => ({ flag: v, events: n, ...x })),
        countries: placeRows(list),
        locations: locations(list),
        lists: listsOf("ip", ip),
        block: markOf("ip", ip),
        activity: activity(list, r),
        events: profileEvents(sk, list, query),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/accounts/network",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const ip = query.get("ip");
      const asn = Number(query.get("asn"));
      const list = within(params.siteKey, r).filter((e) =>
        ip ? e.ip === ip : e.asn === asn,
      );
      const bucket = daily(r);
      return {
        ...(ip ? { ip } : { asn }),
        range: { from: r.from, to: r.to, bucket },
        totals: {
          events: list.length,
          attempts: count(
            list,
            (e) => e.action.endsWith("attempt") || failed(e),
          ),
          failed: count(list, failed),
          succeeded: count(list, succeeded),
          allowed: count(list, (e) => e.outcome === "pass"),
          signups: count(list, (e) => e.action === "signup:succeeded"),
          challenged: count(list, (e) => e.outcome === "challenge"),
          blocked: count(list, (e) => e.outcome === "block"),
          stepups: count(list, (e) => e.stepup === "ok"),
          unknown: count(list, (e) => e.reason === "unknown_account"),
          accounts: distinct(list, "account"),
          ips: distinct(list, "ip"),
          networks: distinct(list, "asn"),
          first: list[0]?.ts ?? null,
          last: list.at(-1)?.ts ?? null,
        },
        series: series(list, r, bucket, {
          attempts: (e) => e.action.endsWith("attempt") || failed(e),
          failed,
          stepups: (e) => e.stepup === "ok",
        }).filter((p) => p.attempts || p.failed),
        accounts: top(list, "account", 20, (rows) => ({
          attempts: count(
            rows,
            (e) => e.action.endsWith("attempt") || failed(e),
          ),
          failed: count(rows, failed),
          succeeded: count(rows, succeeded),
          allowed: count(rows, (e) => e.outcome === "pass"),
          signups: count(rows, (e) => e.action === "signup:succeeded"),
          challenged: count(rows, (e) => e.outcome === "challenge"),
          blocked: count(rows, (e) => e.outcome === "block"),
          stepups: count(rows, (e) => e.stepup === "ok"),
          unknown: count(rows, (e) => e.reason === "unknown_account"),
          last: latestBy(rows).ts,
        })).map(({ n, ...x }) => x),
        countries: top(list, "country", 8, (rows) => ({
          failed: count(rows, failed),
          accounts: distinct(rows, "account"),
        })),
        networks: top(list, "asn", 8, (rows) => ({
          label: rows[0].asn_org,
          country: rows[0].country,
          failed: count(rows, failed),
          accounts: distinct(rows, "account"),
        })),
        ips: top(list, "ip", 10, (rows) => ({
          country: rows[0].country,
          failed: count(rows, failed),
          accounts: distinct(rows, "account"),
        })),
        agents: top(list, "ua", 6, (rows) => ({
          browser: rows[0].browser,
          os: rows[0].os,
          accounts: distinct(rows, "account"),
        })),
        reasons: top(
          list,
          (e) =>
            e.flags
              .filter((f) => f.startsWith("account:") && f !== "account:proof")
              .map((f) => f.slice(8)),
          20,
          (rows) => ({ accounts: distinct(rows, "account") }),
        ),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/accounts/:account/trust",
    withKey(({ params }) => ({
      account: params.account,
      ...trustOf(params.account),
      lists: listsOf("user", params.account),
    })),
  );

  route(
    "DELETE",
    "/keys/:siteKey/accounts/:account/trust",
    withKey(({ params, body }) => {
      store.revoked ??= {};
      store.revoked[params.account] ??= [];
      const gone = store.revoked[params.account];
      const kind = body?.kind;
      if (!["network", "browser", "all"].includes(kind))
        return fail("kind is network, browser or all");
      if (kind !== "all" && !body?.value)
        return fail(
          kind === "network"
            ? "Send the network as asn:country"
            : "Send the browser id from the trust list",
        );
      const t = trustOf(params.account);
      let n = 0;
      for (const each of kind === "all" ? ["browser", "network"] : [kind])
        for (const item of each === "browser" ? t.browsers : t.networks)
          if (kind === "all" || body.value === item.id) {
            gone.push(`${each}:${item.id}`);
            n++;
          }
      save();
      return { success: true, removed: n, aliases: 0 };
    }),
  );

  route(
    "DELETE",
    "/keys/:siteKey/accounts/data",
    withKey(({ params }) => {
      if (params.siteKey === ACCOUNT_KEY)
        store.removed = [...accountData().accounts.keys()];
      save();
      return { success: true };
    }),
  );

  const decidedIds = () =>
    Object.entries(store.reviews)
      .filter(([, v]) => !v.expiresAt || v.expiresAt > Date.now())
      .map(([account]) => account);

  const suggest = reviewAgentRoutes({
    state,
    route,
    withKey,
    save,
    fail,
    queue: (sk) => {
      const decided = new Set(decidedIds());
      return entityRows(sk, "user", rangeOf(new URLSearchParams("range=all")))
        .filter((r) => peakOf(r.scores) >= THRESHOLD && !decided.has(r.v))
        .sort((a, b) => peakOf(b.scores) - peakOf(a.scores) || b.last - a.last)
        .map((r) => ({
          ...r,
          account: r.v,
          label: label(r.v),
          name: label(r.v),
          domain: String(label(r.v)).split("@")[1],
          signals: r.signals.map((s) => SIGNAL_LABELS[s] ?? s),
          counts: { devices: r.devices, ips: r.ips, countries: r.countries },
        }));
    },
  });

  route(
    "GET",
    "/keys/:siteKey/review",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const r = rangeOf(query);
      const limit = Math.min(Number(query.get("limit") ?? 20), 100);
      const decided = decidedIds();
      const gone = new Set([
        ...(query.get("skip") ?? "").split(",").filter(Boolean),
        ...decided,
        ...Object.keys(KEY_LISTS).flatMap(
          (a) =>
            keyList(sk, a)
              ?.items.filter((i) => i.kind === "account" && live(i))
              .map((i) => i.value) ?? [],
        ),
      ]);
      const rows = entityRows(sk, "user", r)
        .filter((row) => peakOf(row.scores) >= THRESHOLD && !gone.has(row.v))
        .sort((a, b) => peakOf(b.scores) - peakOf(a.scores) || b.last - a.last);
      const list = within(sk, r);
      return {
        range: { from: r.from, to: r.to },
        page: 1,
        limit,
        total: rows.length,
        threshold: THRESHOLD,
        decided: decided.length,
        rows: rows.slice(0, limit).map((row) => {
          const mine = list.filter((e) => e.account === row.v);
          return {
            account: row.v,
            label: label(row.v),
            scores: row.scores,
            events: row.events,
            first: row.first,
            last: row.last,
            outcomes: row.outcomes,
            failed: row.failed,
            succeeded: row.succeeded,
            counts: {
              devices: row.devices,
              ips: row.ips,
              countries: row.countries,
            },
            agent: suggest({ account: row.v }, sk),
            signals: row.signals.slice(0, 6),
            rules: top(
              mine.filter((e) => e.rule && !MANAGED_RULES.has(e.rule)),
              "rule",
              4,
            ).map(({ v, n }) => ({
              id: v,
              name: RULE_NAMES[v]?.name ?? v,
              action: RULE_NAMES[v]?.action ?? "challenge",
              n,
            })),
            latest: reviewEvent(latestBy(mine)),
            recent: mine.slice(-5).reverse().map(reviewEvent),
            devices: deviceRows(mine)
              .slice(0, 7)
              .map(({ fp, browser, os, platform, n, last }) => ({
                fp,
                browser,
                os,
                platform,
                n,
                last,
              })),
            ips: ipRows(mine)
              .slice(0, 7)
              .map(({ ip, country, org, n, last }) => ({
                ip,
                country: country ?? "",
                org: org ?? "",
                n,
                last,
              })),
            countries: top(mine, "country", 4).map(({ v, n }) => ({
              country: v,
              n,
            })),
            block: blockOf("user", row.v),
          };
        }),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/review/quality",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const r = rangeOf(query, "90d");
      const verdicts = Object.entries(store.reviews)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, 2000);
      const verdictOf = new Map(verdicts.map(([a, v]) => [a, v.verdict]));
      const seen = new Set();
      const signals = {};
      const ruleHits = {};
      for (const e of within(sk, r)) {
        const verdict = verdictOf.get(e.account);
        if (verdict !== "fraud" && verdict !== "legit") continue;
        for (const f of [
          ...e.flags.filter(
            (x) => /^(signal|account|rule):/.test(x) && x !== "account:proof",
          ),
          ...(e.rule ? [`rule:${e.rule}`] : []),
        ]) {
          const pair = `${e.account}|${f}`;
          if (seen.has(pair)) continue;
          seen.add(pair);
          const isRule = f.startsWith("rule:");
          const id = isRule ? f.slice(5) : f;
          if (isRule && MANAGED_RULES.has(id)) continue;
          const into = isRule ? ruleHits : signals;
          into[id] ??= { fraud: 0, legit: 0 };
          into[id][verdict]++;
        }
      }
      const ruleOf = new Map((state.rules[sk] ?? []).map((x) => [x.id, x]));
      return {
        range: { from: r.from, to: r.to },
        fraud: count(verdicts, ([, v]) => v.verdict === "fraud"),
        legit: count(verdicts, ([, v]) => v.verdict === "legit"),
        capped: verdicts.length >= 2000,
        signals,
        rules: Object.entries(ruleHits)
          .map(([id, c]) => ({
            id,
            name: ruleOf.get(id)?.name ?? id,
            action: ruleOf.get(id)?.action ?? null,
            removed: !ruleOf.has(id),
            ...c,
          }))
          .sort((a, b) => b.fraud + b.legit - (a.fraud + a.legit)),
      };
    }),
  );

  const VERDICT = { block: "fraud", challenge: "suspect", allow: "legit" };
  const decideOne = (sk, account, body) => {
    const decision = body?.decision;
    if (!VERDICT[decision]) return fail("Unknown decision");
    const now = Date.now();
    const previous = store.reviews[account] ?? null;
    seedLog(account);
    const before = blockState(sk, "user", account, [
      "block",
      "challenge",
      "allow",
    ]);
    const note = String(body.note ?? "")
      .trim()
      .slice(0, 200);
    const expiresAt = body.expires ? now + body.expires * 1000 : null;
    setBlock(sk, "user", account, {
      action: decision,
      expiresAt,
      note,
    });
    const verdict = {
      verdict: VERDICT[decision],
      decision,
      by: "dashboard",
      at: now,
      note,
      expiresAt,
    };
    store.reviews[account] = {
      ...verdict,
      undo: { previous, block: before },
    };
    logReview(account, verdict);
    return { success: true, account, review: verdict };
  };
  const undoOne = (sk, account) => {
    const current = store.reviews[account];
    if (!current) return fail("Nothing to undo");
    seedLog(account);
    setBlock(sk, "user", account, current.undo?.block ?? null);
    if (current.undo?.previous) store.reviews[account] = current.undo.previous;
    else delete store.reviews[account];
    logReview(account, {
      verdict: current.undo?.previous?.verdict ?? null,
      undo: current.verdict,
      by: "dashboard",
      at: Date.now(),
    });
    return { success: true, account };
  };

  route(
    "POST",
    "/keys/:siteKey/review",
    withKey(({ params, body }) => {
      if (!VERDICT[body?.decision]) return fail("Unknown decision");
      const decided = body.accounts.map(({ account, note }) =>
        decideOne(params.siteKey, account, {
          ...body,
          note: note ?? body.note,
        }),
      );
      save();
      return {
        success: true,
        decided: decided.map(({ success, ...row }) => row),
      };
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/review/undo",
    withKey(({ params, body }) => {
      const undone = [];
      const failed = [];
      for (const account of body.accounts) {
        if (!store.reviews[account]) {
          failed.push({ account, error: "Nothing to undo" });
          continue;
        }
        undoOne(params.siteKey, account);
        undone.push({ account, review: store.reviews[account] ?? null });
      }
      save();
      return { success: true, undone, failed };
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/review/:account",
    withKey(({ params, body }) => {
      const res = decideOne(params.siteKey, params.account, body);
      save();
      return res;
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/review/:account/undo",
    withKey(({ params }) => {
      const res = undoOne(params.siteKey, params.account);
      save();
      return res;
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/email-domains",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const by = query.get("by") === "ending" ? "ending" : "domain";
      const page = Math.max(Number(query.get("page")) || 1, 1);
      const limit = Math.min(Number(query.get("limit")) || 50, 100);
      const sort = query.get("sort") ?? "users";
      const needle = query
        .get("search")
        ?.trim()
        .toLowerCase()
        .replace(/^@/, "");
      const users = Map.groupBy(
        passing(within(params.siteKey, r), "account", query.getAll("f")),
        (e) => e.account,
      );
      const groups = new Map();
      for (const [id, events] of users) {
        const domain = emailDomain(label(id));
        if (!domain) continue;
        const name = by === "ending" ? `.${domainEnding(domain)}` : domain;
        const row = groups.get(name) ?? {
          name,
          users: 0,
          signups: 0,
          logins: 0,
          blocked: 0,
          last: 0,
          ...(by === "domain" && {
            kind: FREE_PROVIDERS.has(domain)
              ? "free"
              : relayDomain(domain)
                ? "relay"
                : null,
          }),
        };
        row.users += 1;
        row.signups += count(events, (e) => e.action === "signup:succeeded");
        row.logins += count(events, (e) => e.action === "login:succeeded");
        row.blocked += events.some((e) => e.outcome === "block") ? 1 : 0;
        row.last = Math.max(row.last, latestBy(events).ts);
        if (
          by === "domain" &&
          events.some((e) => e.flags.includes("signal:disposable_email_domain"))
        )
          row.kind = "disposable";
        groups.set(name, row);
      }
      const rank = (row) =>
        sort === "blocked" ? row.blocked / row.users : row[sort];
      const rows = [...groups.values()]
        .filter((row) => !needle || row.name.includes(needle))
        .sort(
          (a, b) =>
            rank(b) - rank(a) ||
            b.users - a.users ||
            a.name.localeCompare(b.name),
        );
      return {
        range: { from: r.from, to: r.to, bucket: r.bucket },
        by,
        page,
        limit,
        total: rows.length,
        accounts: users.size,
        truncated: false,
        rows: rows.slice((page - 1) * limit, page * limit),
      };
    }),
  );

  const GROUP_FIELD = {
    network: "asn",
    country: "country",
    browser: "browser",
    os: "os",
  };
  const TREND = 24;

  route(
    "GET",
    "/keys/:siteKey/user-groups",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const by = GROUP_FIELD[query.get("by")] ? query.get("by") : "network";
      const field = GROUP_FIELD[by];
      const page = Math.max(Number(query.get("page")) || 1, 1);
      const limit = Math.min(Number(query.get("limit")) || 50, 100);
      const sort = query.get("sort") ?? "users";
      const needle = query.get("search")?.trim().toLowerCase();
      const events = passing(
        within(params.siteKey, r),
        "account",
        query.getAll("f"),
      ).filter((e) => e[field]);
      const slot = (r.to - r.from) / TREND;
      const rank = (row) =>
        sort === "blocked" ? row.blocked / row.users : row[sort];
      const rows = [...Map.groupBy(events, (e) => String(e[field]))]
        .map(([value, list]) => {
          const seen = Array.from({ length: TREND }, () => new Set());
          for (const e of list)
            seen[Math.min(TREND - 1, Math.floor((e.ts - r.from) / slot))].add(
              e.account,
            );
          return {
            value,
            name:
              by === "country"
                ? countryName(value)
                : by === "network"
                  ? list[0].asn_org
                  : value,
            users: distinct(list, "account"),
            last: latestBy(list).ts,
            signups: count(list, (e) => e.action === "signup:succeeded"),
            logins: count(list, (e) => e.action === "login:succeeded"),
            blocked: distinct(
              list.filter((e) => e.outcome === "block"),
              "account",
            ),
            trend: seen.map((s) => s.size),
          };
        })
        .filter(
          (row) =>
            !needle ||
            row.name.toLowerCase().includes(needle) ||
            row.value.toLowerCase() === needle ||
            (by === "network" && `as${row.value}` === needle),
        )
        .sort((a, b) => rank(b) - rank(a) || b.users - a.users);
      return {
        by,
        page,
        limit,
        total: rows.length,
        range: { from: r.from, to: r.to, bucket: r.bucket },
        rows: rows.slice((page - 1) * limit, page * limit),
      };
    }),
  );

  const clusters = (sk, r) => {
    const list = within(sk, r);
    const byDevice = new Map();
    for (const e of list) {
      if (!byDevice.has(e.fp)) byDevice.set(e.fp, new Set());
      byDevice.get(e.fp).add(e.account);
    }
    return [...byDevice]
      .filter(([, accounts]) => accounts.size >= 3)
      .map(([fp, accounts]) => {
        const rows = list.filter((e) => accounts.has(e.account));
        const users = entityRows(sk, "user", r).filter((row) =>
          accounts.has(row.v),
        );
        const signups = count(rows, (e) => e.action === "signup:succeeded");
        const risky = count(users, (row) => peakOf(row.scores) >= THRESHOLD);
        const shared = [
          ...new Set(rows.filter((e) => e.fp === fp).map((e) => e.ip)),
        ];
        const infra = count(
          shared,
          (ip) => accountData().ipInfo.get(ip)?.kinds?.length,
        );
        const burst = Math.round(signups * 0.85);
        const score = Math.round(
          100 *
            (0.2 * Math.min(1, Math.log2(accounts.size) / Math.log2(50)) +
              (0.3 * risky + 0.2 * signups + 0.15 * (burst >= 3 ? burst : 0)) /
                accounts.size +
              (0.15 * infra) / shared.length),
        );
        return {
          id: fp,
          size: accounts.size,
          devices: distinct(
            rows.filter((e) => e.fp === fp),
            "fp",
          ),
          ips: distinct(
            rows.filter((e) => e.fp === fp),
            "ip",
          ),
          links: {
            device: 1,
            ip: distinct(
              rows.filter((e) => e.fp === fp),
              "ip",
            ),
            email: 0,
            pattern:
              count(users, (u) => /\d{4}/.test(label(u.v) ?? "")) > 3 ? 1 : 0,
          },
          score,
          risky,
          fresh: signups,
          signups,
          burst,
          infra,
          formed: rows[0].ts,
          last: latestBy(rows).ts,
          ring: accounts.size >= 5 && score >= 50,
          sample: users
            .toSorted((a, b) => peakOf(b.scores) - peakOf(a.scores))
            .slice(0, 3)
            .map(({ v: account }) => ({ account, label: label(account) })),
          _rows: rows,
          _users: users,
          _fp: fp,
        };
      })
      .sort((a, b) => b.score - a.score || b.size - a.size);
  };
  const strip = ({ _rows, _users, _fp, ...c }) => c;

  route(
    "GET",
    "/keys/:siteKey/clusters",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const limit = Number(query.get("limit")) || 20;
      const offset = Number(query.get("offset")) || 0;
      const sort = query.get("sort");
      const found = clusters(params.siteKey, r);
      if (sort === "size") found.sort((a, b) => b.size - a.size);
      if (sort === "recent") found.sort((a, b) => b.last - a.last);
      return {
        range: { from: r.from, to: r.to, bucket: r.bucket },
        total: found.length,
        rings: count(found, (c) => c.ring),
        accounts: found.reduce((n, c) => n + c.size, 0),
        rows: found.slice(offset, offset + limit).map((c) => {
          const states = c._users.map((u) => blockOf("user", u.v));
          return {
            ...strip(c),
            block: states.every((b) => b?.action === "block")
              ? states[0]
              : null,
          };
        }),
        skipped: { devices: 0, ips: 0 },
        capped: false,
        truncated: 0,
        took: 12,
        caps: {
          device: 100,
          ip: 40,
          infra: 1000,
          window: 21_600_000,
          members: 3000,
        },
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/clusters/:id",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const found = clusters(params.siteKey, r);
      const c =
        found.find((x) => x.id === params.id) ??
        found.find(
          (x) =>
            x.sample.some((s) => s.account === params.id) ||
            x._users.some((u) => u.v === params.id),
        );
      if (!c) return fail("Cluster not found");
      const rows = c._rows;
      const ips = top(
        rows.filter((e) => e.fp === c._fp),
        "ip",
        20,
        (list) => {
          const info = accountData().ipInfo.get(list[0].ip) ?? {};
          return {
            asn: info.asn,
            org: info.org,
            country: info.country,
            city: info.city ?? null,
            kinds: info.kinds ?? [],
            hosting: (info.kinds ?? []).includes("datacenter"),
            accounts: distinct(list, "account"),
            last: latestBy(list).ts,
            block: blockOf("ip", list[0].ip),
          };
        },
      );
      const dev = accountData().devices.get(c._fp) ?? {};
      return {
        ...strip(c),
        range: { from: r.from, to: r.to, bucket: r.bucket },
        nodes: {
          users: c._users.map((u) => ({
            account: u.v,
            label: label(u.v),
            scores: u.scores,
            peak: peakOf(u.scores),
            first: u.first,
            last: u.last,
            signup:
              rows.find(
                (e) => e.account === u.v && e.action === "signup:succeeded",
              )?.ts ?? null,
            new: u.fresh,
            events: u.events,
            challenged: u.outcomes.challenge,
            blocked: u.outcomes.block,
            failed: u.failed,
            devices: u.devices,
            ips: u.ips,
            emails: 0,
            block: blockOf("user", u.v),
          })),
          devices: [
            {
              fp: c._fp,
              browser: dev.browser,
              os: dev.os,
              platform: dev.platform,
              accounts: c.size,
              events: count(rows, (e) => e.fp === c._fp),
              last: c.last,
              block: blockOf("device", c._fp),
            },
          ],
          ips: ips.map(({ v, n, ...x }) => ({ ip: v, events: n, ...x })),
          emails: [],
        },
        edges: [
          ...top(
            rows.filter((e) => e.fp === c._fp),
            "account",
            200,
            (list) => ({ first: list[0].ts, last: latestBy(list).ts }),
          ).map(({ v, n, ...x }) => ({
            account: v,
            kind: "device",
            value: c._fp,
            n,
            ...x,
          })),
          ...top(
            rows.filter((e) => e.fp === c._fp),
            (e) => `${e.account}|${e.ip}`,
            400,
            (list) => ({ first: list[0].ts, last: latestBy(list).ts }),
          ).map(({ v, n, ...x }) => ({
            account: v.split("|")[0],
            kind: "ip",
            value: v.split("|")[1],
            n,
            ...x,
          })),
        ],
        timeline: series(rows, r, r.bucket, {
          signups: (e) => e.action === "signup:succeeded",
          logins: (e) => e.action === "login:succeeded",
          failed,
        }).filter((p) => p.signups || p.logins || p.failed),
      };
    }),
  );

  const signalCatalog = (sk, r) => {
    const list = within(sk, r);
    const prev = all(sk).filter(
      (e) => e.ts >= r.from - (r.to - r.from) && e.ts < r.from,
    );
    const bucket = daily(r);
    const flags = [
      ...SIGNAL_NAMES.map((n) => `signal:${n}`),
      ...store.customSignals.map((x) => `signal:${CUSTOM_PREFIX}${x.id}`),
      ...Object.keys(signalCatalogAccounts()).map((n) => `account:${n}`),
    ];
    return flags.map((flag) => {
      const rows = list.filter((e) => e.flags.includes(flag));
      const info = signalInfo(flag, store.customSignals);
      return {
        ...info,
        ...tuning(info),
        rules: ACCOUNT_RULES.filter((x) =>
          ruleConditions(x).some((c) => c.value === info.id),
        ).map((x) => ({
          id: x.id,
          name: x.name,
          action: x.action,
          enabled: x.enabled,
        })),
        events: rows.length,
        previous: count(prev, (e) => e.flags.includes(flag)),
        users: distinct(rows, "account"),
        devices: distinct(rows, "fp"),
        last: rows.at(-1)?.ts ?? null,
        series: series(rows, r, bucket, { n: () => true }).map((p) => p.n),
        _rows: rows,
      };
    });
  };
  const tunable = (id) =>
    Object.hasOwn(SCORE_WEIGHTS, id) || Object.hasOwn(BOT_WEIGHTS, id);
  const botOf = (id) => Math.round((BOT_WEIGHTS[id] ?? 0) * 100);
  const effective = (id) => {
    const [takeover = 0, abuse = 0] = SCORE_WEIGHTS[id] ?? [];
    const bot = botOf(id);
    const o = store.signalWeights[id];
    if (!o) return { takeover, abuse, bot };
    if (o.off) return { takeover: 0, abuse: 0, bot: 0 };
    return {
      takeover: o.takeover ?? takeover,
      abuse: o.abuse ?? abuse,
      bot: o.bot ?? bot,
    };
  };
  const tuning = (info) => {
    if (info.custom !== undefined || !tunable(info.id))
      return { tunable: false };
    const [takeover = 0, abuse = 0] = SCORE_WEIGHTS[info.id] ?? [];
    return {
      tunable: true,
      defaults: { takeover, abuse, bot: botOf(info.id) },
      override: store.signalWeights[info.id] ?? null,
      weights: { ...info.weights, ...effective(info.id) },
    };
  };
  const overrideTable = () =>
    Object.fromEntries(
      Object.keys(store.signalWeights).map((id) => {
        const { takeover, abuse } = effective(id);
        return [id, [takeover, abuse]];
      }),
    );
  const flagOf = (name) => {
    if (!/^[a-z0-9_]{1,64}$/.test(name ?? "")) return null;
    if (SIGNAL_NAMES.includes(name) || name.startsWith(CUSTOM_PREFIX))
      return `signal:${name}`;
    if (SIGNAL_CATALOG[name] || SCORE_WEIGHTS[name] || REASON_SIGNALS[name])
      return `account:${name}`;
    return null;
  };
  const signalCatalogAccounts = () =>
    Object.fromEntries(
      accountData()
        .events.flatMap((e) => e.flags)
        .filter((f) => f.startsWith("account:"))
        .map((f) => [f.slice(8), true]),
    );

  route(
    "GET",
    "/keys/:siteKey/signals",
    withKey(({ params, query }) => {
      const r = rangeOf(query);
      const bucket = daily(r);
      const list = within(params.siteKey, r);
      const order = SIGNAL_CATEGORIES.map(([id]) => id);
      const sets = new Map();
      for (const e of list) {
        const f = e.flags.filter((x) => x.startsWith("signal:")).sort();
        if (f.length < 2) continue;
        for (let i = 0; i < f.length; i++)
          for (let j = i + 1; j < f.length; j++) {
            const k = `${f[i]}|${f[j]}`;
            if (!sets.has(k)) sets.set(k, []);
            sets.get(k).push(e);
          }
      }
      return {
        range: {
          from: r.from,
          to: r.to,
          bucket,
          start: Math.floor(r.from / bucket) * bucket,
        },
        previous: { from: r.from - (r.to - r.from), to: r.from },
        categories: SIGNAL_CATEGORIES.map(([id, labelText]) => ({
          id,
          label: labelText,
        })),
        patterns: [...sets]
          .sort((a, b) => b[1].length - a[1].length)
          .slice(0, 6)
          .map(([k, rows]) => {
            const flags = k.split("|");
            const first = list.filter((e) => e.flags.includes(flags[0])).length;
            return {
              flags,
              names: flags.map((f) => signalInfo(f).name),
              events: rows.length,
              users: distinct(rows, "account"),
              share: first ? rows.length / first : 0,
            };
          }),
        signals: signalCatalog(params.siteKey, r)
          .map(({ _rows, ...s }) => s)
          .sort(
            (a, b) =>
              order.indexOf(a.category) - order.indexOf(b.category) ||
              b.events - a.events ||
              a.name.localeCompare(b.name),
          ),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/signals/:name",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const r = rangeOf(query);
      const flag = params.name.includes(":")
        ? params.name
        : flagOf(params.name);
      const s = flag && signalCatalog(sk, r).find((x) => x.flag === flag);
      if (!s) return fail("Signal not found");
      const rows = s._rows;
      const query2 = new URLSearchParams(query);
      if (query.get("only") === "events")
        return { events: profileEvents(sk, rows, query2) };
      const avg = (key) =>
        rows.length
          ? Math.round(rows.reduce((n, e) => n + e[key], 0) / rows.length)
          : null;
      const { _rows, series: _spark, rules, ...info } = s;
      return {
        ...info,
        range: { from: r.from, to: r.to, bucket: daily(r) },
        countries: top(rows, "country", 8, (list) => ({
          users: distinct(list, "account"),
          last: latestBy(list).ts,
        })),
        networks: top(rows, "asn", 8, (list) => ({
          org: list[0].asn_org,
          country: list[0].country,
          users: distinct(list, "account"),
          ips: distinct(list, "ip"),
          last: latestBy(list).ts,
        })).map(({ v, ...x }) => ({ asn: v, ...x })),
        totals: {
          events: rows.length,
          previous: s.previous,
          users: s.users,
          devices: s.devices,
          ips: distinct(rows, "ip"),
          allowed: count(rows, (e) => e.outcome === "pass"),
          challenged: count(rows, (e) => e.outcome === "challenge"),
          denied: count(rows, (e) => e.outcome === "block"),
          failed: count(rows, failed),
          first: rows[0]?.ts ?? null,
          last: rows.at(-1)?.ts ?? null,
        },
        average: {
          ato: avg("risk_ato"),
          abuse: avg("risk_abuse"),
          bot: avg("bot"),
        },
        turnsOn: s.adds ? signalInfo(`signal:${s.adds}`) : null,
        turnedOnBy: [],
        together: top(
          rows,
          (e) => e.flags.filter((f) => f !== flag && !f.startsWith("method:")),
          6,
        ).map(({ v, n }) => ({ ...signalInfo(v), events: n })),
        policies: {
          using: rules,
          matched: top(
            rows.filter((e) => e.rule),
            "rule",
            6,
            (list) => ({
              challenged: count(list, (e) => e.outcome === "challenge"),
              denied: count(list, (e) => e.outcome === "block"),
            }),
          ).map(({ v, ...x }) => ({
            id: v,
            name: RULE_NAMES[v]?.name ?? v,
            action: RULE_NAMES[v]?.action ?? "challenge",
            removed: false,
            ...x,
          })),
        },
        eventTypes: top(rows, "event", 6).map(({ v, n }) => ({
          event: v,
          name: EVENT_LABELS[v] ?? v,
          n,
        })),
        series: series(rows, r, daily(r), {
          allowed: (e) => e.outcome === "pass",
          challenged: (e) => e.outcome === "challenge",
          denied: (e) => e.outcome === "block",
        }).filter((p) => p.allowed || p.challenged || p.denied),
        users: top(rows, "account", 10, (list) => ({
          failed: count(list, failed),
          challenged: count(list, (e) => e.outcome === "challenge"),
          blocked: count(list, (e) => e.outcome === "block"),
          last: latestBy(list).ts,
          label: label(list[0].account),
          lists: listsOf("user", list[0].account),
          scores: scoresOf(latestBy(list)),
        })).map(({ v, ...x }) => ({ account: v, ...x })),
        devices: top(rows, "fp", 10, (list) => ({
          browser: list[0].browser,
          os: list[0].os,
          users: distinct(list, "account"),
          last: latestBy(list).ts,
          lists: listsOf("device", list[0].fp),
          scores: scoresOf(latestBy(list)),
        })).map(({ v, ...x }) => ({ fp: v, ...x })),
        ips: top(rows, "ip", 10, (list) => ({
          org: list[0].asn_org,
          country: list[0].country,
          failed: count(list, failed),
          users: distinct(list, "account"),
          last: latestBy(list).ts,
          lists: listsOf("ip", list[0].ip),
        })).map(({ v, ...x }) => ({ ip: v, ...x })),
        events: profileEvents(sk, rows, query2),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/signals/:name/backtest",
    withKey(({ params, query }) => {
      const flag = flagOf(params.name);
      if (!flag) return fail("Signal not found");
      const r = rangeOf(query);
      const id = flag.slice(flag.indexOf(":") + 1);
      const custom = Object.fromEntries(
        store.customSignals.map((x) => [
          `${CUSTOM_PREFIX}${x.id}`,
          [x.weights?.takeover ?? 0, x.weights?.abuse ?? 0],
        ]),
      );
      const before = overrideTable();
      const [a0 = 0, b0 = 0] =
        before[id] ?? SCORE_WEIGHTS[id] ?? custom[id] ?? [];
      const clamp = (v) =>
        Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
      const after = {
        ...before,
        [id]:
          query.get("off") === "true"
            ? [0, 0]
            : [query.get("takeover") ?? a0, query.get("abuse") ?? b0].map(
                clamp,
              ),
      };
      const rows = within(params.siteKey, r).filter((e) =>
        e.flags.includes(flag),
      );
      const peaks = new Map();
      for (const e of rows) {
        const was = riskScores(e.names, {
          proof: e.proof,
          weights: custom,
          overrides: before,
        });
        const now = riskScores(e.names, {
          proof: e.proof,
          weights: custom,
          overrides: after,
        });
        const p = peaks.get(e.account) ?? [0, 0, 0, 0];
        peaks.set(e.account, [
          Math.max(p[0], was.ato),
          Math.max(p[1], was.abuse),
          Math.max(p[2], now.ato),
          Math.max(p[3], now.abuse),
        ]);
      }
      const tally = (test) => count([...peaks.values()], test);
      const risky = (ato, abuse) => ato >= THRESHOLD || abuse >= THRESHOLD;
      return {
        flag,
        range: { from: r.from, to: r.to },
        threshold: THRESHOLD,
        events: rows.length,
        accounts: peaks.size,
        capped: false,
        weights: { before: [a0, b0], after: after[id] },
        takeover: {
          before: tally((p) => p[0] >= THRESHOLD),
          after: tally((p) => p[2] >= THRESHOLD),
        },
        abuse: {
          before: tally((p) => p[1] >= THRESHOLD),
          after: tally((p) => p[3] >= THRESHOLD),
        },
        risky: {
          before: tally((p) => risky(p[0], p[1])),
          after: tally((p) => risky(p[2], p[3])),
          added: tally((p) => !risky(p[0], p[1]) && risky(p[2], p[3])),
          removed: tally((p) => risky(p[0], p[1]) && !risky(p[2], p[3])),
        },
      };
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/rules/backtest",
    withKey(({ params, body }) => {
      const started = performance.now();
      const { rules, error } = validateRules(body?.rules);
      if (error) return fail(error);
      const range = body?.range ?? "7d";
      if (!["24h", "7d", "30d", "90d"].includes(range))
        return fail("Range must be 24h, 7d, 30d or 90d");
      const lists = new Map(
        state.lists
          .filter((l) => usable(params.siteKey, l))
          .map((l) => [l.id, l]),
      );
      const missing = rules.find((x) =>
        ruleConditions(x).some(
          (c) => LIST_FIELDS.has(c.field) && !lists.has(c.value),
        ),
      );
      if (missing)
        return fail(
          `Rule "${missing.name}" points at a list that doesn't exist`,
        );
      const r = resolveRange({ range }, 90);
      const ipMasked = state.settings.analytics.ipMode !== "full";
      const lower = (v) => String(v ?? "").toLowerCase();
      const head = (e) => e.action.split(":")[0];
      const octet = (cidr) => {
        const m =
          /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr);
        const bits = Number(m?.[5]);
        if (!m || bits % 8 || bits > 32) return null;
        if (bits === 32) return { exact: m.slice(1, 5).join(".") };
        return { prefix: bits ? `${m.slice(1, 1 + bits / 8).join(".")}.` : "" };
      };
      const ipHit = (ips, prefixes) => (e) =>
        ips.includes(lower(e.ip)) ||
        prefixes.some((p) => !!e.ip && e.ip.startsWith(p));
      const compile = (c) => {
        if (LIST_FIELDS.has(c.field)) {
          const items = lists.get(c.value).items.filter(live);
          const kept = items.filter(
            (i) => !["email_domain", "origin"].includes(i.kind),
          );
          const emails = items.length - kept.length;
          if (!kept.length && emails) return { skip: "unstored" };
          const by = {};
          for (const { kind, value } of kept) {
            by[kind] ??= [];
            by[kind].push(String(value));
          }
          const partial = [];
          const tests = [];
          const ips = (by.ip ?? []).map(lower);
          const prefixes = [];
          for (const cidr of by.cidr ?? []) {
            const p = octet(cidr);
            if (!p) {
              if (!partial.includes("range")) partial.push("range");
              continue;
            }
            if (p.exact) ips.push(p.exact);
            else prefixes.push(p.prefix);
          }
          if ((ips.length || prefixes.length) && ipMasked)
            partial.push("masked");
          else if (ips.length || prefixes.length)
            tests.push(ipHit(ips, prefixes));
          const asns = (by.asn ?? []).map(Number).filter(Number.isFinite);
          if (asns.length) tests.push((e) => asns.includes(e.asn));
          const orgs = (by.org ?? []).map(lower);
          if (orgs.length) tests.push((e) => orgs.includes(lower(e.asn_org)));
          const countries = (by.country ?? []).map((v) => v.toUpperCase());
          if (countries.length)
            tests.push((e) =>
              countries.includes(String(e.country ?? "").toUpperCase()),
            );
          const uas = (by.ua ?? []).slice(0, 50).map(lower);
          if (uas.length)
            tests.push((e) => uas.some((ua) => lower(e.ua).includes(ua)));
          const visitors = by.visitor ?? [];
          if (visitors.length) tests.push((e) => visitors.includes(e.fp));
          const accounts = (by.account ?? []).map((a) => a.slice(0, 16));
          if (accounts.length) tests.push((e) => accounts.includes(e.account));
          if (emails) partial.push("unstored");
          const any = (e) => tests.some((t) => t(e));
          return {
            test: c.op === "not_in_list" ? (e) => !any(e) : any,
            partial,
          };
        }
        if (c.field === "ip" && ipMasked) return { skip: "masked" };
        if (c.field in BACKTEST_TEXT || c.field === "account_event") {
          const of = (e) =>
            c.field === "account_event"
              ? head(e)
              : String(e[BACKTEST_TEXT[c.field]] ?? "");
          const want = lower(c.value);
          if (c.op === "eq") return { test: (e) => lower(of(e)) === want };
          if (c.op === "neq") return { test: (e) => lower(of(e)) !== want };
          if (c.op === "contains")
            return { test: (e) => lower(of(e)).includes(want) };
          if (c.op === "not_contains")
            return { test: (e) => !lower(of(e)).includes(want) };
          if (c.op === "starts_with")
            return {
              test: (e) => of(e) !== "" && lower(of(e)).startsWith(want),
            };
          if (c.op === "matches") {
            const re = new RegExp(c.value, "i");
            return { test: (e) => of(e) !== "" && re.test(of(e)) };
          }
          if (c.op === "in" || c.op === "not_in") {
            const values = [];
            const prefixes = [];
            for (const v of c.value) {
              if (c.field !== "ip" || !v.includes("/")) {
                values.push(lower(v));
                continue;
              }
              const p = octet(v);
              if (!p) return { skip: "range" };
              if (p.exact) values.push(p.exact);
              else prefixes.push(p.prefix);
            }
            const any = (e) =>
              values.includes(lower(of(e))) ||
              prefixes.some((p) => !!e.ip && e.ip.startsWith(p));
            return { test: c.op === "in" ? any : (e) => !any(e) };
          }
          return { skip: "unstored" };
        }
        if (c.field in BACKTEST_NUMBERS) {
          const n = Number(c.value);
          if (!Number.isFinite(n)) return { skip: "unstored" };
          const gap = (e) =>
            BACKTEST_NUMBERS[c.field] ? e[c.field] == null : !e[c.field];
          if (c.op === "neq")
            return { test: (e) => gap(e) || e[c.field] !== n };
          const cmp = {
            eq: (v) => v === n,
            gt: (v) => v > n,
            gte: (v) => v >= n,
            lt: (v) => v < n,
            lte: (v) => v <= n,
          }[c.op];
          if (!cmp) return { skip: "unstored" };
          return { test: (e) => !gap(e) && cmp(e[c.field]) };
        }
        if (c.field === "account_signal" || isAccountFlag(c)) {
          const v = c.field === "flag" ? String(c.value) : `signal:${c.value}`;
          const hit = v.endsWith("*")
            ? (e) => e.flags.some((f) => f.startsWith(v.slice(0, -1)))
            : (e) => e.flags.includes(v);
          return { test: c.op === "has" ? hit : (e) => !hit(e) };
        }
        if (c.field === "account_method") {
          const one = (v) => (e) => e.flags.includes(`method:${lower(v)}`);
          if (c.op === "eq") return { test: one(c.value) };
          if (c.op === "neq") return { test: (e) => !one(c.value)(e) };
          if (c.op === "in" || c.op === "not_in") {
            const any = (e) => c.value.some((v) => one(v)(e));
            return { test: c.op === "in" ? any : (e) => !any(e) };
          }
          const want = lower(c.value);
          if (c.op === "starts_with")
            return {
              test: (e) => e.flags.some((f) => f.startsWith(`method:${want}`)),
            };
          if (c.op === "contains" || c.op === "not_contains") {
            const hit = (e) =>
              e.flags.some(
                (f) => f.startsWith("method:") && lower(f).includes(want),
              );
            return { test: c.op === "contains" ? hit : (e) => !hit(e) };
          }
          return { skip: "pattern" };
        }
        if (c.field === "account_sensitive") {
          const hit = (e) => SENSITIVE_EVENTS.includes(head(e));
          return { test: c.op === "is_true" ? hit : (e) => !hit(e) };
        }
        if (c.field === "account_new_device") {
          const hit = (e) => e.flags.includes("signal:new_device");
          return { test: c.op === "is_true" ? hit : (e) => !hit(e) };
        }
        return {
          skip:
            c.field.startsWith("metric:") ||
            ["number", "bool"].includes(RULE_FIELDS[c.field]?.type)
              ? "live"
              : "unstored",
        };
      };
      const prep = (set) =>
        set.filter(isAccountRule).map((rule, i) => {
          const skipped = [];
          const testOf = (c) => {
            const out = compile(c);
            for (const why of out.partial ?? [])
              skipped.push({
                field: c.field,
                label: BACKTEST_PARTIAL[why],
                why,
                partial: true,
              });
            if (!out.skip) return out.test;
            skipped.push({
              field: c.field,
              label: c.field.startsWith("metric:")
                ? `The ${c.field.slice(7).replaceAll("_", " ")} metric`
                : (RULE_FIELDS[c.field]?.label ?? c.field),
              why: out.skip,
            });
            return null;
          };
          const hits = (match, tests) => (e) =>
            match === "any"
              ? tests.some((t) => t(e))
              : tests.every((t) => t(e));
          const parts = rule.conditions.map(testOf).filter(Boolean);
          const main = parts.length ? hits(rule.match, parts) : null;
          const exceptions = (rule.unless ?? []).flatMap((group) => {
            const tests = group.conditions.map(testOf);
            const usable = tests.filter(Boolean);
            return usable.length &&
              (group.match === "any" || usable.length === tests.length)
              ? [hits(group.match, usable)]
              : [];
          });
          return {
            rule,
            i,
            test: main && ((e) => main(e) && !exceptions.some((x) => x(e))),
            skipped: skipped.map((s) => ({
              ...s,
              reason: BACKTEST_SKIPS[s.why],
            })),
          };
        });
      const draftSet = prep(rules);
      const savedSet = prep(state.rules[params.siteKey] ?? []);
      const terminal = (x) =>
        x.rule.action === "block" || x.rule.action === "allow";
      const outcome = (set, m, base) => {
        const on = set.filter((x) => x.rule.enabled && m[x.i]);
        const end = on.find(terminal);
        if (end) return end.rule.action === "block" ? 2 : 0;
        return on.some((x) => x.rule.action === "challenge") ? 1 : base;
      };
      const decider = (set, m) => {
        const on = set.filter((x) => x.rule.enabled && m[x.i]);
        return (
          (
            on.find(terminal) ??
            on.find((x) => x.rule.action === "challenge") ??
            on.find((x) => x.rule.action === "flag")
          )?.i ?? -1
        );
      };
      const reasons = new Set(Object.keys(REASONS).map((k) => `account:${k}`));
      const empty = () => ({ allow: 0, challenge: 0, deny: 0 });
      const before = empty();
      const after = empty();
      const byDay = new Map();
      const moves = new Map();
      const stats = draftSet.map(() => ({
        matched: 0,
        decided: 0,
        changed: 0,
      }));
      const was = savedSet.map(() => 0);
      const users = new Map();
      const moved = [];
      const rows = within(params.siteKey, r).filter(
        (e) => e.action.endsWith(":attempt") || e.action.endsWith(":succeeded"),
      );
      for (const e of rows) {
        const base = !e.rule
          ? Number(e.outcome === "challenge")
          : e.flags.some((f) => f.startsWith("account_observe:"))
            ? 0
            : Number(e.flags.some((f) => reasons.has(f)));
        const dm = draftSet.map((x) => !!x.test?.(e));
        const sm = savedSet.map((x) => !!x.test?.(e));
        const b4 = outcome(savedSet, sm, base);
        const af = outcome(draftSet, dm, base);
        const dr = decider(draftSet, dm);
        const sr = decider(savedSet, sm);
        const t = Math.floor(e.ts / DAY) * DAY;
        if (!byDay.has(t))
          byDay.set(t, { day: t, before: empty(), after: empty(), changed: 0 });
        const day = byDay.get(t);
        day.before[OUTCOMES[b4]]++;
        day.after[OUTCOMES[af]]++;
        before[OUTCOMES[b4]]++;
        after[OUTCOMES[af]]++;
        dm.forEach((hit, k) => {
          if (hit) stats[k].matched++;
        });
        if (dr >= 0) stats[dr].decided++;
        if (sr >= 0) was[sr]++;
        if (b4 === af) continue;
        day.changed++;
        moves.set(`${b4}${af}`, (moves.get(`${b4}${af}`) ?? 0) + 1);
        if (dr >= 0) stats[dr].changed++;
        moved.push({ e, b4, af, dr });
        if (!e.account) continue;
        const u = users.get(e.account) ?? {
          account: e.account,
          n: 0,
          last: 0,
          hb: 0,
          ha: 0,
        };
        u.n++;
        u.last = Math.max(u.last, e.ts);
        u.hb = Math.max(u.hb, b4);
        u.ha = Math.max(u.ha, af);
        users.set(e.account, u);
      }
      const series = [];
      for (let t = Math.floor(r.from / DAY) * DAY; t < r.to; t += DAY)
        series.push(
          byDay.get(t) ?? {
            day: t,
            before: empty(),
            after: empty(),
            changed: 0,
          },
        );
      const savedById = new Map(savedSet.map((x) => [x.rule.id, x]));
      const draftIds = new Set(draftSet.map((x) => x.rule.id));
      const present = (x) => ({
        id: x.rule.id,
        name: x.rule.name,
        action: x.rule.action,
        enabled: x.rule.enabled,
        replayed: !!x.test,
        skipped: x.skipped,
      });
      const named = (x) =>
        label(x.account) ? { ...x, label: label(x.account) } : x;
      return {
        range: { from: r.from, to: r.to },
        events: rows.length,
        changed: moved.length,
        users: users.size,
        before,
        after,
        moves: [...moves]
          .map(([key, n]) => ({
            from: OUTCOMES[key[0]],
            to: OUTCOMES[key[1]],
            n,
          }))
          .sort((a, b) => b.n - a.n),
        series,
        rules: draftSet.map((x) => ({
          ...present(x),
          ...stats[x.i],
          was: savedById.has(x.rule.id)
            ? was[savedById.get(x.rule.id).i]
            : null,
        })),
        removed: savedSet
          .filter((x) => !draftIds.has(x.rule.id))
          .map((x) => ({ ...present(x), was: was[x.i] })),
        samples: {
          users: [...users.values()]
            .sort((a, b) => b.n - a.n || b.last - a.last)
            .slice(0, 12)
            .map((u) =>
              named({
                account: u.account,
                n: u.n,
                last: u.last,
                from: OUTCOMES[u.hb],
                to: OUTCOMES[u.ha],
              }),
            ),
          events: moved
            .sort((a, b) => b.e.ts - a.e.ts)
            .slice(0, 20)
            .map(({ e, b4, af, dr }) =>
              named({
                id: e.id,
                ts: e.ts,
                account: e.account,
                ip: e.ip,
                country: e.country,
                asn_org: e.asn_org,
                action: e.action,
                from: OUTCOMES[b4],
                to: OUTCOMES[af],
                rule: draftSet[dr]?.rule.id ?? null,
              }),
            ),
        },
        ipMasked,
        ms: Math.round(performance.now() - started),
      };
    }),
  );

  const untunable = (name) =>
    fail(
      name.startsWith(CUSTOM_PREFIX)
        ? "Change a custom signal's weights on the signal itself"
        : "Signal not found or it adds no takeover or abuse score",
    );
  route(
    "GET",
    "/keys/:siteKey/signal-weights",
    withKey(() => ({ overrides: store.signalWeights })),
  );
  route(
    "PUT",
    "/keys/:siteKey/signal-weights/:name",
    withKey(({ params, body }) => {
      if (!tunable(params.name)) return untunable(params.name);
      const weight = (v) =>
        v == null
          ? null
          : Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
      const takeover = weight(body?.takeover);
      const abuse = weight(body?.abuse);
      const bot = weight(body?.bot);
      const clean = {
        ...(takeover != null && { takeover }),
        ...(abuse != null && { abuse }),
        ...(bot != null && { bot }),
        ...(body?.off && { off: true }),
      };
      if (Object.keys(clean).length) store.signalWeights[params.name] = clean;
      else delete store.signalWeights[params.name];
      save();
      return {
        success: true,
        override: store.signalWeights[params.name] ?? null,
      };
    }),
  );
  route(
    "DELETE",
    "/keys/:siteKey/signal-weights/:name",
    withKey(({ params }) => {
      if (!tunable(params.name)) return untunable(params.name);
      delete store.signalWeights[params.name];
      save();
      return { success: true };
    }),
  );

  panelRoutes({
    state,
    route,
    withKey,
    save,
    fail,
    gone: (id) => removed().has(id),
  });

  const connectorView = () =>
    Object.keys(CONNECTORS).map((id) => {
      const c = store.connectors[id] ?? {};
      const day = Math.floor(Date.now() / 86_400_000);
      return {
        id,
        enabled: !!c.enabled,
        configured: !!c.secret || !!c.options?.url,
        secret: c.secret ? "set" : null,
        options: { ...c.options },
        events: c.events ?? CONNECTORS[id].events,
        status:
          id === "ipqs"
            ? { day, ok: 1284, failed: 3, lastOk: Date.now() - 40_000 }
            : id === "kickbox"
              ? { day, ok: 212, failed: 0, lastOk: Date.now() - 600_000 }
              : id === "greynoise"
                ? {
                    day,
                    ok: 0,
                    failed: 14,
                    lastError: "The service rejected the key",
                    lastErrorAt: Date.now() - 3 * 3_600_000,
                  }
                : null,
      };
    });
  route(
    "GET",
    "/keys/:siteKey/connectors",
    withKey(() => ({
      kinds: CONNECTOR_KINDS,
      catalog: Object.entries(CONNECTORS).map(([id, c]) => ({
        id,
        ...c,
        signals: c.signals.map((s) => ({
          id: s,
          label: CONNECTOR_SIGNALS[s]?.label ?? SIGNAL_LABELS[s],
        })),
      })),
      connectors: connectorView(),
    })),
  );
  route(
    "PUT",
    "/keys/:siteKey/connectors/:id",
    withKey(({ params, body }) => {
      const def = CONNECTORS[params.id];
      if (!def) return fail("Connector not found");
      const prev = store.connectors[params.id] ?? {};
      const next = {
        enabled: body?.enabled ?? prev.enabled ?? false,
        secret:
          typeof body?.secret === "string"
            ? body.secret.trim()
              ? "set"
              : null
            : (prev.secret ?? null),
        options: { ...prev.options, ...body?.options },
        events: body?.events ?? prev.events ?? def.events,
      };
      if (next.enabled && params.id !== "webhook" && !next.secret)
        return fail("Add the API key first");
      if (next.enabled && params.id === "webhook" && !next.options.url)
        return fail("Add the URL first");
      store.connectors[params.id] = next;
      save();
      return { success: true };
    }),
  );
  route(
    "DELETE",
    "/keys/:siteKey/connectors/:id",
    withKey(({ params }) => {
      delete store.connectors[params.id];
      save();
      return { success: true };
    }),
  );
  route(
    "POST",
    "/keys/:siteKey/connectors/:id/test",
    withKey(({ params, body }) => {
      const def = CONNECTORS[params.id];
      if (!def) return fail("Connector not found");
      if (
        def.fields?.some((f) => f.secret && !f.optional) &&
        !body?.secret &&
        !store.connectors[params.id]?.secret
      )
        return fail("Add a key to test the connector");
      if (def.kind === "device" && !body?.device_token)
        return fail("Send a device token from a real page load to test");
      const sample = {
        fingerprint: [
          ["private_browsing"],
          { suspect_score: 4, confidence: 99 },
        ],
        stytch: [[], { verdict: "allow", reasons: "" }],
        seon: [["private_browsing"], { fraud_score: 12, state: "approve" }],
        verisoul: [[], { decision: "real", account_score: 8 }],
        ipqs: [["vpn_access"], { fraud_score: 75 }],
        abuseipdb: [[], { score: 0, reports: 0 }],
        ipqs_email: [[], { fraud_score: 0 }],
        kickbox: [[], { sendex: 87 }],
        webhook: [["hook_known_fraudster"], { score: 12 }],
      }[params.id] ?? [[], {}];
      return {
        ok: true,
        ms: 180 + Math.round(Math.random() * 200),
        signals: sample[0],
        values: sample[1],
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/custom-signals",
    withKey(() => ({ signals: store.customSignals })),
  );
  route(
    "POST",
    "/keys/:siteKey/custom-signals",
    withKey(({ body }) => {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const signal = { ...body, id, created: Date.now() };
      store.customSignals.push(signal);
      save();
      return { success: true, signal };
    }),
  );
  route(
    "PUT",
    "/keys/:siteKey/custom-signals/:id",
    withKey(({ params, body }) => {
      const s = store.customSignals.find((x) => x.id === params.id);
      if (!s) return fail("Signal not found");
      Object.assign(s, body, { id: s.id });
      save();
      return { success: true, signal: s };
    }),
  );
  route(
    "DELETE",
    "/keys/:siteKey/custom-signals/:id",
    withKey(({ params }) => {
      store.customSignals = store.customSignals.filter(
        (x) => x.id !== params.id,
      );
      save();
      return { success: true };
    }),
  );

  const metricTop = (sk, m, n) => {
    const span =
      { "5m": 5 * 60_000, "1h": HOUR, "24h": DAY, "7d": 7 * DAY }[m.window] ??
      DAY;
    const end = accountData().events.at(-1)?.ts ?? Date.now();
    const list = all(sk).filter(
      (e) =>
        e.ts > end - span * 4 && (!m.event || e.action.startsWith(m.event)),
    );
    return top(list, m.per, n, (rows) => ({
      count: m.count === "distinct" ? distinct(rows, m.of) : rows.length,
    }))
      .map(({ v, count: c }) => ({
        value: String(v),
        count: c,
        ...(m.per === "account" && label(v) && { label: label(v) }),
      }))
      .sort((a, b) => b.count - a.count);
  };
  const usedBy = (sk, id) =>
    (state.rules[sk] ?? [])
      .filter((r) => ruleConditions(r).some((c) => c.field === `metric:${id}`))
      .map((r) => ({ id: r.id, name: r.name, enabled: r.enabled }));
  const presentMetric = (sk, m) => ({
    ...m,
    rev: undefined,
    builtin: !!m.builtin,
    rules: usedBy(sk, m.id),
  });
  const metricOf = (input, id) => {
    const name = String(input?.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: "The metric needs a name" };
    if (!["events", "distinct"].includes(input.count))
      return { error: "count must be events or distinct" };
    const fields = Object.keys(METRIC_FIELDS).join(", ");
    if (!METRIC_FIELDS[input.per])
      return { error: `per must be one of ${fields}` };
    const isDistinct = input.count === "distinct";
    if (isDistinct && !METRIC_FIELDS[input.of])
      return { error: `A distinct metric needs of, one of ${fields}` };
    if (isDistinct && input.of === input.per)
      return { error: "of and per must be different fields" };
    if (!METRIC_WINDOWS[input.window])
      return {
        error: `window must be one of ${Object.keys(METRIC_WINDOWS).join(", ")}`,
      };
    const event = String(input.event ?? "")
      .trim()
      .toLowerCase();
    if (event && !/^[a-z_]{1,40}(?::[a-z0-9_.-]{1,40}){0,3}$/.test(event))
      return {
        error: "event is an account action such as login:failed or signup",
      };
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40) || "metric";
    const taken = new Set(
      [...METRIC_PRESETS, ...store.metrics].map((m) => m.id),
    );
    let next = id ?? base;
    for (let n = 2; !id && taken.has(next); n++) next = `${base}_${n}`;
    return {
      metric: {
        id: next,
        name,
        count: input.count,
        ...(isDistinct && { of: input.of }),
        per: input.per,
        ...(event && { event }),
        window: input.window,
      },
    };
  };
  route(
    "GET",
    "/keys/:siteKey/metrics",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const n = Math.min(Math.max(Number(query.get("top") ?? 10) || 0, 0), 50);
      return {
        metrics: [...METRIC_PRESETS, ...store.metrics].map((m) => ({
          ...presentMetric(sk, m),
          ...(n && { top: metricTop(sk, m, n), saturated: false }),
        })),
        fields: METRIC_FIELDS,
        windows: Object.fromEntries(
          Object.entries(METRIC_WINDOWS).map(([k, w]) => [k, w.label]),
        ),
      };
    }),
  );
  route(
    "POST",
    "/keys/:siteKey/metrics",
    withKey(({ params, body }) => {
      if (store.metrics.length >= 20)
        return fail("A key holds at most 20 custom metrics");
      const { metric, error } = metricOf(body);
      if (error) return fail(error);
      store.metrics.push(metric);
      save();
      return { success: true, metric: presentMetric(params.siteKey, metric) };
    }),
  );
  route(
    "PUT",
    "/keys/:siteKey/metrics/:id",
    withKey(({ params, body }) => {
      if (METRIC_PRESETS.some((m) => m.id === params.id))
        return fail("Built-in metrics can't be changed");
      const at = store.metrics.findIndex((x) => x.id === params.id);
      if (at < 0) return fail("Metric not found");
      const { metric, error } = metricOf(body, params.id);
      if (error) return fail(error);
      store.metrics[at] = metric;
      save();
      return { success: true, metric: presentMetric(params.siteKey, metric) };
    }),
  );
  route(
    "DELETE",
    "/keys/:siteKey/metrics/:id",
    withKey(({ params }) => {
      if (METRIC_PRESETS.some((m) => m.id === params.id))
        return fail("Built-in metrics can't be deleted");
      if (!store.metrics.some((x) => x.id === params.id))
        return fail("Metric not found");
      const users = usedBy(params.siteKey, params.id);
      if (users.length)
        return fail(
          `Rules still use this metric: ${users.map((r) => r.name).join(", ")}`,
        );
      store.metrics = store.metrics.filter((x) => x.id !== params.id);
      save();
      return { success: true };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/blocks",
    withKey(({ params, query }) => {
      const action = query.get("action");
      const kind = query.get("kind");
      const search = query.get("search")?.trim().toLowerCase();
      const page = Math.max(Number(query.get("page")) || 1, 1);
      const rows = (action === "allow" ? ["allow"] : ["block", "challenge"])
        .flatMap((a) =>
          (keyList(params.siteKey, a)?.items ?? []).filter(live).map((i) => ({
            kind: KIND_OF[i.kind] ?? i.kind,
            value: i.value,
            label: KIND_OF[i.kind] === "user" ? label(i.value) : null,
            action: a,
            expiresAt: i.expires ?? null,
            note: i.note ?? "",
            by: i.by ?? null,
            addedAt: i.added ?? null,
          })),
        )
        .filter(
          (b) =>
            (!action || b.action === action) &&
            (!kind || b.kind === kind) &&
            (!search ||
              b.value.toLowerCase().includes(search) ||
              b.label?.toLowerCase().includes(search) ||
              b.note.toLowerCase().includes(search)),
        )
        .sort((a, b) => b.addedAt - a.addedAt);
      return {
        total: rows.length,
        page,
        limit: 50,
        rows: rows.slice((page - 1) * 50, page * 50),
      };
    }),
  );

  const matches = (e, n) => {
    if (n == null || n.off) return true;
    if (Array.isArray(n.$and)) return n.$and.every((k) => matches(e, k));
    if (Array.isArray(n.$or)) {
      const kids = n.$or.filter((k) => k && !k.off);
      return !kids.length || kids.some((k) => matches(e, k));
    }
    const { field, op, value } = n;
    const values = (Array.isArray(value) ? value : [value]).map(String);
    if (field === "flag" || field === "signal") {
      const prefix = field === "signal" ? "signal:" : "";
      const has = (v) => e.flags.includes(`${prefix}${v}`);
      if (op === "eq") return has(value);
      if (op === "neq") return !has(value);
      if (op === "in") return values.some(has);
      if (op === "nin") return !values.some(has);
      if (op === "starts")
        return e.flags.some((f) => f.startsWith(`${prefix}${value}`));
      if (op === "contains")
        return e.flags.some(
          (f) => f.startsWith(prefix) && f.includes(String(value)),
        );
      return (value === false) !== e.flags.some((f) => f.startsWith(prefix));
    }
    if (field === "list") {
      const cols = {
        ip: e.ip,
        visitor: e.fp,
        account: e.account,
        country: e.country,
        asn: String(e.asn),
        org: e.asn_org?.toLowerCase(),
      };
      const on = !!state.lists
        .find((l) => l.id === String(value))
        ?.items.some(
          (i) =>
            live(i) &&
            (cols[i.kind] === i.value ||
              (i.kind === "ua" && e.ua?.includes(i.value))),
        );
      return op === "noton" ? !on : on;
    }
    const raw = field === "type" ? "account" : e[field];
    if (op === "exists")
      return (value === false) === (raw == null || raw === "" || raw === 0);
    if (
      ["gt", "gte", "lt", "lte", "between"].includes(op) ||
      typeof raw === "number"
    ) {
      const x = Number(raw);
      if (op === "eq") return x === Number(value);
      if (op === "neq") return x !== Number(value);
      if (op === "gt") return x > Number(value);
      if (op === "gte") return x >= Number(value);
      if (op === "lt") return x < Number(value);
      if (op === "lte") return x <= Number(value);
      if (op === "between")
        return x >= Number(value?.[0]) && x <= Number(value?.[1]);
      if (op === "in") return values.map(Number).includes(x);
      if (op === "nin") return !values.map(Number).includes(x);
      return false;
    }
    const x = String(raw ?? "");
    const lower = x.toLowerCase();
    const needle = String(value ?? "").toLowerCase();
    if (op === "eq") return x === String(value);
    if (op === "neq") return x !== String(value);
    if (op === "in") return values.includes(x);
    if (op === "nin") return !values.includes(x);
    if (op === "contains") return lower.includes(needle);
    if (op === "ncontains") return !lower.includes(needle);
    if (op === "starts") return lower.startsWith(needle);
    if (op === "ends") return lower.endsWith(needle);
    if (op === "regex") {
      try {
        return new RegExp(String(value)).test(x);
      } catch {
        return false;
      }
    }
    return false;
  };

  route(
    "POST",
    "/keys/:siteKey/blocks",
    withKey(({ params, body }) => {
      const sk = params.siteKey;
      const action = body?.action;
      if (!["block", "challenge", "allow", "unblock"].includes(action))
        return fail("Unknown action");
      const known = [...accountData().accounts.values()];
      const resolve = (t) => {
        const raw = String(t.value ?? "").trim();
        const lower = raw.toLowerCase();
        if (!raw || raw.length > 512) return null;
        if (t.kind === "email") {
          const a = known.find((x) => x.label?.toLowerCase() === lower);
          return a ? { kind: "user", value: a.id } : null;
        }
        if (t.kind === "user") {
          if (/^[0-9a-f]{16}(?:[0-9a-f]{16})?$/.test(lower))
            return { kind: "user", value: lower.slice(0, 16) };
          const a = known.find((x) => x.label?.toLowerCase() === lower);
          return a ? { kind: "user", value: a.id } : null;
        }
        if (t.kind === "device")
          return /^[0-9a-f]{16}$/.test(lower)
            ? { kind: "device", value: lower }
            : null;
        if (t.kind === "ip") {
          const ip = lower.replace(/^::ffff:/, "");
          return isIp(ip) ? { kind: "ip", value: ip } : null;
        }
        if (t.kind === "asn") {
          const asn = lower.replace(/^as/, "");
          return /^\d{1,10}$/.test(asn) ? { kind: "asn", value: asn } : null;
        }
        if (t.kind === "country")
          return /^[a-z]{2}$/.test(lower)
            ? { kind: "country", value: lower.toUpperCase() }
            : null;
        return parseCidr(lower) ? { kind: "cidr", value: lower } : null;
      };
      const targets = [...(body.targets ?? [])];
      let matched = null;
      if (body.filter != null || body.entity) {
        const field = ENTITY_FIELD[body.entity];
        if (!field) return fail("Pick an entity: user, device or ip");
        const r = resolveRange(
          typeof body.range === "object"
            ? { from: body.range.from, to: body.range.to }
            : { range: body.range ?? "24h" },
          90,
        );
        const values = [
          ...new Set(
            within(sk, r)
              .filter((e) => matches(e, body.filter))
              .map((e) => e[field])
              .filter(Boolean),
          ),
        ];
        matched = { count: values.length, values: values.slice(0, 10_000) };
        targets.push(
          ...matched.values.map((value) => ({ kind: body.entity, value })),
        );
      }
      if (body.dryRun)
        return {
          count: (matched?.count ?? 0) + (body.targets?.length ?? 0),
          sample: targets.slice(0, 20).map((t) => ({
            kind: t.kind,
            value: t.value,
            label: t.kind === "user" ? label(t.value) : null,
          })),
          ...(matched && { capped: matched.count > 10_000 }),
        };
      if (!targets.length) return fail("Nothing matched");
      const now = Date.now();
      const note = String(body.note ?? "")
        .trim()
        .slice(0, 200);
      const changed = [];
      const skipped = [];
      const seen = new Set();
      for (const t of targets) {
        if (
          !["user", "email", "device", "ip", "cidr", "asn", "country"].includes(
            t?.kind,
          )
        ) {
          skipped.push({ value: t?.value, reason: "unknown_kind" });
          continue;
        }
        const hit = resolve(t);
        if (!hit) {
          skipped.push({ value: t.value, reason: "invalid" });
          continue;
        }
        if (seen.has(`${hit.kind}:${hit.value}`)) continue;
        seen.add(`${hit.kind}:${hit.value}`);
        const lasts = t.expires === undefined ? body.expires : t.expires;
        const expiresAt = lasts ? now + lasts * 1000 : null;
        const before = blockState(sk, hit.kind, hit.value, [
          "block",
          "challenge",
          "allow",
        ]);
        const same =
          before?.action === action &&
          before.note === note &&
          before.by === "dashboard" &&
          (before.expiresAt && expiresAt
            ? Math.abs(before.expiresAt - expiresAt) < 60_000
            : before.expiresAt === expiresAt);
        if (
          hit.kind === "user" &&
          store.reviews[hit.value] &&
          store.reviews[hit.value].verdict !== VERDICT[action]
        )
          delete store.reviews[hit.value];
        if (action === "unblock" ? !before : same) continue;
        setBlock(
          sk,
          hit.kind,
          hit.value,
          action === "unblock" ? null : { action, expiresAt, note },
        );
        changed.push({
          ...hit,
          previous: before && {
            action: before.action,
            expiresAt: before.expiresAt,
            note: before.note,
          },
        });
      }
      save();
      return {
        success: true,
        applied: seen.size,
        changed,
        skipped,
        ...(matched && {
          matched: matched.count,
          capped: matched.count > 10_000,
        }),
      };
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/flags",
    withKey(({ params, body }) => {
      const project = projectId(params.siteKey);
      let list = state.lists.find(
        (l) => l.project === project && l.id.startsWith("flg_"),
      );
      if (!list && body.flagged) {
        list = {
          id: `flg_${project}`,
          name: "Flagged",
          description: "",
          kind: "mixed",
          project,
          created: Date.now(),
          items: [],
        };
        state.lists.push(list);
      }
      if (!list) return { success: true, changed: [], list: null };
      const at = (t) =>
        list.items.findIndex(
          (i) => i.kind === ENTRY_OF[t.kind] && i.value === t.value && live(i),
        );
      const changed = body.targets.filter((t) => at(t) >= 0 !== body.flagged);
      for (const t of changed) {
        if (!body.flagged) {
          list.items.splice(at(t), 1);
          continue;
        }
        list.items.push({
          kind: ENTRY_OF[t.kind],
          value: t.value,
          added: Date.now(),
          expires: null,
          note: "",
          by: "dashboard",
        });
      }
      save();
      return { success: true, changed, list: { id: list.id, name: list.name } };
    }),
  );

  const ENTITY_OF = { account: "user", visitor: "device", ip: "ip" };
  const isKeyList = (id) => /^(blk|chl|alw|frd)_/.test(id);
  const usage = (sk, id) => {
    const on = (rules = []) =>
      rules.filter((x) =>
        ruleConditions(x).some(
          (c) => LIST_FIELDS.has(c.field) && c.value === id,
        ),
      );
    return {
      rules: on(state.rules[sk]).map((x) => ({
        id: x.id,
        name: x.name,
        action: x.action,
        enabled: x.enabled !== false,
        op: ruleConditions(x).find(
          (c) => LIST_FIELDS.has(c.field) && c.value === id,
        ).op,
      })),
      otherKeys: count(
        Object.entries(state.rules),
        ([key, rules]) =>
          key !== sk &&
          projectId(key) === projectId(sk) &&
          on(rules).length > 0,
      ),
    };
  };
  const listHead = (sk, l, items) => {
    const counts = {};
    for (const i of items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
    const most = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      id: l.id,
      name: l.name,
      description: l.description ?? "",
      created: l.created,
      ...(l.kind && { kind: l.kind }),
      ...(!l.source && { project: l.project }),
      ...sourceOf(l),
      ...(l.id.startsWith("blk_") && { blocklist: true }),
      ...(l.id.startsWith("chl_") && { challengelist: true }),
      ...(l.id.startsWith("alw_") && { allowlist: true }),
      holds: l.kind ?? (most ? (ENTITY_OF[most] ?? most) : "user"),
      count: items.length,
      counts,
      latest: items
        .toSorted((a, b) => (b.added ?? 0) - (a.added ?? 0))
        .slice(0, 3)
        .map(({ kind, value }) => ({
          kind,
          value,
          ...(kind === "account" && label(value) && { label: label(value) }),
        })),
      ...usage(sk, l.id),
    };
  };

  route(
    "GET",
    "/keys/:siteKey/lists",
    withKey(({ params }) => ({
      keys: projectOf(params.siteKey)?.keys.length || 1,
      lists: state.lists
        .filter((l) => usable(params.siteKey, l))
        .map((l) => listHead(params.siteKey, l, l.items.filter(live)))
        .sort((a, b) => a.name.localeCompare(b.name) || a.created - b.created),
    })),
  );

  route(
    "GET",
    "/keys/:siteKey/lists/:id",
    withKey(({ params, query }) => {
      const sk = params.siteKey;
      const l = state.lists.find((x) => x.id === params.id && usable(sk, x));
      if (!l) return fail("List not found");
      const r = rangeOf(query);
      const limit = Math.min(Number(query.get("limit")) || 50, 100);
      const page = Math.max(Number(query.get("page")) || 1, 1);
      const kind = query.get("kind");
      const search = query.get("search")?.trim().toLowerCase();
      const items = l.items
        .filter(live)
        .toSorted((a, b) => (b.added ?? 0) - (a.added ?? 0));
      const matching = items.filter(
        (i) =>
          (!kind || i.kind === kind || ENTITY_OF[i.kind] === kind) &&
          (!search ||
            `${i.value} ${i.note ?? ""} ${(i.kind === "account" && label(i.value)) || ""}`
              .toLowerCase()
              .includes(search)),
      );
      const slice = matching.slice((page - 1) * limit, page * limit);
      const profiles = new Map(
        Object.entries(ENTITY_OF)
          .filter(([entry]) => slice.some((i) => i.kind === entry))
          .flatMap(([entry, entity]) =>
            entityRows(sk, entity, r)
              .filter((row) =>
                slice.some((i) => i.kind === entry && i.value === row.v),
              )
              .map((row) => [
                `${entry}:${row.v}`,
                {
                  events: row.events,
                  first: row.first,
                  last: row.last,
                  scores: row.scores,
                  latest: row.latest,
                  people: row.people,
                },
              ]),
          ),
      );
      const BY = {
        dashboard: { type: "dashboard", name: "Dashboard" },
        mcp: { type: "mcp", name: "MCP" },
      };
      return {
        ...listHead(sk, l, items),
        range: { from: r.from, to: r.to },
        page,
        limit,
        total: matching.length,
        rows: slice.map((i) => {
          const profile = profiles.get(`${i.kind}:${i.value}`);
          return {
            kind: i.kind,
            entity: ENTITY_OF[i.kind] ?? null,
            value: i.value,
            note: i.note ?? "",
            added: i.added,
            expires: i.expires ?? null,
            ...(i.downloaded && { downloaded: true }),
            by: i.by ? (BY[i.by] ?? { type: "other", name: i.by }) : null,
            ...(i.kind === "account" &&
              label(i.value) && { label: label(i.value) }),
            ...(profile && { profile }),
          };
        }),
        labels: labelsOf([
          ...slice.filter((i) => i.kind === "account").map((i) => i.value),
          ...[...profiles.values()].flatMap((p) => p.people),
        ]),
      };
    }),
  );

  route(
    "GET",
    "/keys/:siteKey/entity-lists",
    withKey(({ params }) =>
      state.lists
        .filter(
          (l) => l.project === projectId(params.siteKey) && !isKeyList(l.id),
        )
        .map((l) => {
          const items = l.items.filter(live);
          const counts = {
            user: count(items, (i) => i.kind === "account"),
            device: count(items, (i) => i.kind === "visitor"),
            ip: count(items, (i) => i.kind === "ip"),
          };
          const total = counts.user + counts.device + counts.ip;
          const own = Object.hasOwn(counts, l.kind) ? l.kind : null;
          if (!total && (l.items.length || (l.kind && !own))) return null;
          return {
            id: l.id,
            name: l.name,
            kind:
              own ??
              (total
                ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
                : "user"),
            count: total,
            counts,
          };
        })
        .filter(Boolean),
    ),
  );

  const exploreValue = (e, field) =>
    field === "score"
      ? e.score == null
        ? null
        : Math.round(e.score * 1000) / 10
      : e[field];
  const exploreLeaf = (e, { field, op, value }) => {
    const many = (v) => (Array.isArray(v) ? v : [v]).map(String);
    if (field === "list") {
      const l = state.lists.find((x) => x.id === value);
      const hit = !!l?.items.some(
        (i) =>
          live(i) &&
          ((i.kind === "account" && i.value === e.account) ||
            (i.kind === "visitor" && i.value === e.fp) ||
            (i.kind === "ip" && i.value === e.ip) ||
            (i.kind === "country" && i.value === e.country) ||
            (i.kind === "asn" && Number(i.value) === e.asn)),
      );
      return op === "noton" ? !hit : hit;
    }
    if (field === "flag" || field === "signal") {
      const pre = field === "signal" ? "signal:" : "";
      const has = (v) => e.flags.includes(`${pre}${v}`);
      if (op === "eq") return has(value);
      if (op === "neq") return !has(value);
      if (op === "in") return many(value).some(has);
      if (op === "nin") return !many(value).some(has);
      if (op === "starts")
        return e.flags.some((f) => f.startsWith(`${pre}${value}`));
      if (op === "contains")
        return e.flags.some(
          (f) => f.startsWith(pre) && f.includes(String(value)),
        );
      const some = pre
        ? e.flags.some((f) => f.startsWith(pre))
        : !!e.flags.length;
      return value === false ? !some : some;
    }
    if (field === "bot") return (botId(e.flags) === value) === (op !== "neq");
    if (field === "outcome" && (value === "flagged" || value === "allowed"))
      return (
        (e.type === "redeem" &&
          e.outcome === "pass" &&
          !!e.flags.length === (value === "flagged")) ===
        (op !== "neq")
      );
    const v = exploreValue(e, field);
    const s = v == null ? "" : String(v);
    if (op === "eq") return s === String(value);
    if (op === "neq") return s !== String(value);
    if (op === "in") return many(value).includes(s);
    if (op === "nin") return !many(value).includes(s);
    if (op === "contains")
      return s.toLowerCase().includes(String(value).toLowerCase());
    if (op === "ncontains")
      return !s.toLowerCase().includes(String(value).toLowerCase());
    if (op === "starts") return s.startsWith(String(value));
    if (op === "ends") return s.endsWith(String(value));
    if (op === "gt") return Number(v) > Number(value);
    if (op === "lt") return Number(v) < Number(value);
    if (op === "between")
      return Number(v) >= Number(value[0]) && Number(v) <= Number(value[1]);
    if (op === "regex") {
      try {
        return new RegExp(String(value)).test(s);
      } catch {
        return false;
      }
    }
    const some = v != null && v !== "" && v !== 0;
    return value === false ? !some : some;
  };
  const exploreMatch = (e, n) => {
    if (!n || n.off) return true;
    if (n.$not) return !exploreMatch(e, n.$not);
    const kids = n.$and ?? n.$or;
    if (!kids) return exploreLeaf(e, n);
    const on = kids.filter((k) => k && !k.off);
    if (!on.length) return true;
    return n.$and
      ? on.every((k) => exploreMatch(e, k))
      : on.some((k) => exploreMatch(e, k));
  };
  const events = eventStore({
    keysOf: (sk) => (projectOf(sk)?.keys ?? []).map((k) => k.siteKey),
    retention,
    match: exploreMatch,
    accountRows: (sk, r) => within(sk, r).map((e) => fullEvent(sk, e)),
  });
  const withLists = (e) => ({
    ...e,
    lists: Object.entries({ account: "user", fp: "device", ip: "ip" })
      .flatMap(([field, kind]) =>
        e[field] ? listsOf(kind, e[field], e.site_key) : [],
      )
      .filter((l, i, found) => found.findIndex((x) => x.id === l.id) === i),
  });
  const weigh = (rows) => Math.round(rows.reduce((n, e) => n + e.weight, 0));
  const ranked = (rows, values, limit) => {
    const found = new Map();
    for (const e of rows)
      for (const v of values(e)) found.set(v, (found.get(v) ?? 0) + e.weight);
    return [...found]
      .map(([v, n]) => ({ v, n: Math.round(n) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, limit);
  };
  const latestScore = (rows, key) => {
    const hit = rows
      .filter((e) => e[key] != null)
      .reduce((a, b) => (!a || b.ts > a.ts ? b : a), null);
    return hit ? hit[key] : null;
  };

  route(
    "GET",
    "/keys/:siteKey/explore/schema",
    withKey(({ params }) => {
      const lists = state.lists.filter((l) => usable(params.siteKey, l));
      const customs = store.customSignals;
      return {
        fields: Object.entries(EXPLORE_FIELDS).map(([id, def]) => ({
          id,
          type: def.kind,
          ops: EXPLORE_OPS[def.kind],
          groupable: EXPLORE_GROUPS.includes(id),
          splittable: EXPLORE_SPLITS.includes(id),
          ...(ENUMS[id] && { values: ENUMS[id] }),
          ...(id === "signal" && {
            values: [
              ...SIGNALS,
              ...customs.map((x) => `${CUSTOM_PREFIX}${x.id}`),
            ],
            labels: Object.fromEntries(
              customs.map((x) => [`${CUSTOM_PREFIX}${x.id}`, x.name]),
            ),
          }),
          ...(id === "list" && {
            values: lists.map((l) => l.id),
            labels: Object.fromEntries(lists.map((l) => [l.id, l.name])),
          }),
        })),
        groups: EXPLORE_GROUPS,
        splits: EXPLORE_SPLITS,
        ranges: ["1h", "24h", "7d", "30d", "90d", "1y", "all"],
      };
    }),
  );

  route(
    "POST",
    "/keys/:siteKey/explore",
    withKey(({ params, body = {} }) => {
      const sk = params.siteKey;
      const span =
        typeof body.range === "string"
          ? { range: body.range }
          : { from: body.range?.from, to: body.range?.to };
      const r = resolveRange(span, 90);
      const list = events.gather(sk, body.range ?? "7d", body.filters);
      const pageSize = body.pageSize ?? 50;
      const page = body.page ?? 0;
      const groupBy =
        body.groupBy && body.groupBy !== "none" ? body.groupBy : null;
      if (body.chart === null) return fail("chart can't be null");
      const chart =
        body.chart === false
          ? "none"
          : typeof body.chart === "string"
            ? body.chart
            : "series";
      const totals = {
        events: weigh(list),
        users: distinct(list, "account"),
        devices: distinct(list, "fp"),
        ips: distinct(list, "ip"),
        countries: distinct(list, "country"),
      };
      const out = { totals, series: null, rows: [], total: 0 };
      if (groupBy) {
        const groups = new Map();
        for (const e of list) {
          const v = e[groupBy];
          if (v == null || v === "" || v === 0) continue;
          if (!groups.has(v)) groups.set(v, []);
          groups.get(v).push(e);
        }
        const rows = [...groups].map(([v, rows]) => {
          const o = Object.fromEntries(
            ["pass", "fail", "block", "limit", "challenge"].map((k) => [
              k,
              weigh(rows.filter((e) => e.outcome === k)),
            ]),
          );
          const lead = Object.entries(o).sort((a, b) => b[1] - a[1])[0];
          const first = rows.at(-1);
          return {
            value: v,
            events: weigh(rows),
            users: distinct(rows, "account"),
            devices: distinct(rows, "fp"),
            ips: distinct(rows, "ip"),
            first: first.ts,
            last: rows[0].ts,
            outcomes: o,
            outcome: lead?.[1] ? lead[0] : null,
            scores: {
              bot: latestScore(rows, "bot"),
              ato: latestScore(rows, "risk_ato"),
              abuse: latestScore(rows, "risk_abuse"),
            },
            ...((groupBy === "asn" || groupBy === "ip") && {
              label: rows[0].asn_org,
            }),
            ...(groupBy !== "country" && { country: rows[0].country }),
            ...(groupBy === "fp" && {
              browser: rows[0].browser,
              os: rows[0].os,
            }),
          };
        });
        const sort = body.sort ?? "events";
        const key = (x) =>
          sort === "ato" || sort === "abuse"
            ? (x.scores[sort] ?? -1)
            : (x[sort] ?? 0);
        rows.sort((a, b) => key(b) - key(a) || b.events - a.events);
        out.total = rows.length;
        out.rows = rows.slice(page * pageSize, (page + 1) * pageSize);
      } else {
        out.total = weigh(list);
        out.rows = list
          .slice(page * pageSize, (page + 1) * pageSize)
          .map(({ weight, spot, ...e }) => withLists(e));
      }
      if (chart === "series") {
        const field = body.split?.field;
        const values = (e) =>
          field === "flag"
            ? e.flags
            : field === "signal"
              ? e.flags.filter((f) => f.startsWith("signal:"))
              : [e[field]].filter((v) => v != null && v !== "");
        const keys = field
          ? ranked(list, values, Math.min(10, body.split.limit || 5)).map(
              (x) => x.v,
            )
          : [];
        const start = Math.floor(r.from / r.bucket) * r.bucket;
        const points = [];
        for (let t = start; t < r.to && points.length < 2000; t += r.bucket)
          points.push({ b: t, n: 0, parts: {}, other: 0 });
        for (const e of list) {
          const p = points[Math.floor(((e.spot ?? e.ts) - start) / r.bucket)];
          if (!p) continue;
          p.n += e.weight;
          if (!field) continue;
          let hit = false;
          for (const v of values(e))
            if (keys.includes(v)) {
              p.parts[v] = (p.parts[v] ?? 0) + e.weight;
              hit = true;
            }
          if (!hit && field !== "flag" && field !== "signal")
            p.other += e.weight;
        }
        for (const p of points) {
          p.n = Math.round(p.n);
          p.other = Math.round(p.other);
          for (const v of Object.keys(p.parts))
            p.parts[v] = Math.round(p.parts[v]);
        }
        out.series = { bucket: r.bucket, keys, points };
      }
      if (chart === "top") {
        const field = body.split?.field || groupBy || "action";
        const values = (e) =>
          field === "flag"
            ? e.flags
            : field === "signal"
              ? e.flags.filter((f) => f.startsWith("signal:"))
              : [e[field]].filter((v) => v != null && v !== "");
        const rows = ranked(list, values, 12).map((x) => ({
          value: x.v,
          n: x.n,
        }));
        out.chart = {
          kind: "top",
          field,
          rows,
          other:
            field === "flag" || field === "signal"
              ? 0
              : Math.max(0, weigh(list) - rows.reduce((a, x) => a + x.n, 0)),
        };
      }
      if (chart === "geo")
        out.chart = {
          kind: "geo",
          countries: ranked(
            list,
            (e) => (e.country ? [e.country] : []),
            300,
          ).map((x) => ({
            v: x.v,
            n: x.n,
          })),
        };
      if (chart === "heatmap") {
        const cells = Array(168).fill(0);
        const zone = new Intl.DateTimeFormat("en-US", {
          timeZone: body.tz || "UTC",
          weekday: "short",
          hour: "numeric",
          hourCycle: "h23",
        });
        const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        for (const e of list) {
          const parts = Object.fromEntries(
            zone.formatToParts(new Date(e.ts)).map((x) => [x.type, x.value]),
          );
          cells[days.indexOf(parts.weekday) * 24 + (Number(parts.hour) % 24)] +=
            Math.round(e.weight);
        }
        out.chart = {
          kind: "heatmap",
          tz: zone.resolvedOptions().timeZone,
          cells,
        };
      }
      return {
        ...out,
        page,
        pageSize,
        range: { from: r.from, to: r.to, bucket: r.bucket },
      };
    }),
  );

  return {
    events,
    withLists,
    eventDetail: (sk, id) => {
      const list = all(sk);
      const e = list.find((x) => x.id === id);
      if (!e) return null;
      return {
        event: fullEvent(sk, e),
        related: {
          ip: list
            .filter(
              (x) =>
                x.ip === e.ip && x.id !== e.id && Math.abs(x.ts - e.ts) < DAY,
            )
            .slice(-25)
            .reverse()
            .map((x) => fullEvent(sk, x)),
          visitor: null,
          chain: [],
          challenge: null,
        },
      };
    },
  };
}
