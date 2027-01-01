import { db, hgetall } from "#db";
import { resolveRange } from "../events/analytics.js";
import { getQueries, getStore } from "../events/index.js";
import { D1_KEYS, profileQueries } from "../events/profile-queries.js";
import { IP_KINDS, ipKinds } from "../ipintel.js";
import { unmapIpv4 } from "../policy/address.js";
import { isIp } from "../policy/ip.js";
import { liveEntries, projectLists } from "../policy/lists.js";
import { pawPattern } from "../policy/pawname.js";
import { EVENT_LABELS, REASONS, SIGNAL_LABELS } from "../policy/reasons.js";
import { ruleConditions } from "../policy/rule-order.js";
import { getRules } from "../policy/rules.js";
import { blockState } from "./blocking.js";
import { CONNECTOR_SIGNALS } from "./connector-catalog.js";
import { CUSTOM_PREFIX, listCustomSignals } from "./custom-signals.js";
import { matchesLabel } from "./email-names.js";
import { DORMANT_DAYS, splitAction } from "./policy.js";
import { labels, people } from "./profiles.js";
import { reviewHistory, reviewVerdicts } from "./review.js";
import {
  BOT_WEIGHTS,
  covered,
  REASON_SIGNALS,
  riskScores,
  SCORE_WEIGHTS,
  SIGNAL_NAMES,
  splitScore,
  TRAVEL_KM,
  TRAVEL_KMH,
  weakerIpTypes,
} from "./risk.js";
import { keysOf, projectSettings } from "./scope.js";
import {
  effectiveWeights,
  listSignalWeights,
  rankSignals,
  scoreTable,
  tunable,
} from "./signal-weights.js";

const DAY = 86_400_000;
const SEARCH_CAP = 5_000;
const MATCH_CAP = 500;
const LABEL_CHUNK = 500;
const PAGE_MAX = 100;
const EXPORT_MAX = 10_000;
const EXPORT_PAGE = 2_000;
const SESSION_MAX = 60;
const STEPUP_WINDOW = 15 * 60_000;
const SHORT = /^[0-9a-f]{16}$/;
const NETWORK = /^\d{1,10}:[A-Z]{0,2}$/;
const DEVICE = /^[A-Za-z0-9_-]{1,64}$/;

export const SORTS = [
  "last",
  "login",
  "failed",
  "attempts",
  "challenged",
  "networks",
];

const fullHash = (sk, short) =>
  SHORT.test(short ?? "") ? db.get(`ach:${sk}:${short}`) : null;

const fieldsOf = (record, prefix) =>
  Object.entries(record).filter(([f]) => f.startsWith(prefix));

const chunksOf = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

const allLabels = async (sk, ids) =>
  Object.assign(
    {},
    ...(await Promise.all(
      chunksOf(ids, LABEL_CHUNK).map((part) => labels(sk, part)),
    )),
  );

const onD1 = () => getStore()?.kind === "d1";

const riskOf = (row, now) => {
  const recent = now - DAY;
  if (row.last_block > recent) return "denied";
  if (row.last_challenge > recent) return "asked_code";
  if (row.last_observed > recent) return "would_ask";
  if (row.failed_24h >= 3) return "failing";
  return "quiet";
};

export async function accountDirectory(
  sk,
  { range = "30d", from, to, search, sort, dir, page = 1, limit = 50 } = {},
  most = PAGE_MAX,
) {
  const queries = getQueries();
  if (!queries?.accountDirectory) return null;
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const now = Date.now();
  const size = Math.min(Math.max(Number(limit) || 50, 1), most);
  const current = Math.max(Number(page) || 1, 1);
  const needle = search?.trim().toLowerCase();
  let accounts;
  let truncated = false;
  if (needle) {
    const ids = await queries.accountIds(ctx, SEARCH_CAP);
    truncated = ids.length >= SEARCH_CAP;
    const names = await allLabels(sk, ids);
    const matches = ids.filter(
      (h) => h.startsWith(needle) || matchesLabel(names[h], needle),
    );
    const cap = onD1() ? D1_KEYS : MATCH_CAP;
    truncated ||= matches.length > cap;
    accounts = matches.slice(0, cap);
    if (!accounts.length)
      return {
        range: { from: r.from, to: r.to },
        page: current,
        limit: size,
        total: 0,
        truncated,
        rows: [],
      };
  }
  const { rows, total } = await queries.accountDirectory(ctx, {
    sort: SORTS.includes(sort) ? sort : "last",
    dir: dir === "asc" ? "asc" : "desc",
    limit: size,
    offset: (current - 1) * size,
    accounts,
    since: now - DAY,
  });
  const shorts = rows.map((row) => row.v);
  const [{ fulls, records }, flags] = await Promise.all([
    recordsOf(sk, shorts),
    Promise.all(
      chunksOf(shorts, onD1() ? D1_KEYS : most).map((part) =>
        queries.accountFlags(ctx, part),
      ),
    ),
  ]);
  const byAccount = new Map();
  for (const f of flags.flat()) {
    const entry = byAccount.get(f.a) ?? { methods: [], factors: [] };
    if (f.v.startsWith("method:")) entry.methods.push([f.v.slice(7), f.n]);
    else entry.factors.push([f.v.slice(7), f.n]);
    byAccount.set(f.a, entry);
  }
  const top = (list) => list.sort((a, b) => b[1] - a[1]).map(([v]) => v);
  return {
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    total,
    truncated,
    rows: rows.map((row, i) => {
      const record = records[i];
      const seen = byAccount.get(row.v);
      return {
        account: row.v,
        label: record.lb ?? null,
        name: record.nm ?? null,
        avatar: record.av ?? null,
        held: !!fulls[i],
        lastSeen: row.last || null,
        lastLogin: Number(record.ok) || row.last_ok || null,
        lastActive: Number(record.la) || null,
        attempts: row.attempts,
        failed: row.failed,
        failed24h: row.failed_24h,
        succeeded: row.succeeded,
        confirmed: row.confirmed,
        networks: row.networks,
        countries: row.countries,
        lastChallenge: row.last_challenge || null,
        trustedNetworks: fieldsOf(record, "n:").length,
        trustedBrowsers: fieldsOf(record, "d:").length,
        mfa: record.mfa ? record.mfa === "1" : null,
        methods: top(seen?.methods ?? []),
        factors: top(seen?.factors ?? []),
        risk: riskOf(row, now),
      };
    }),
  };
}

const csvCell = (v) => {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join(" ") : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",;\t\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const CSV_COLUMNS = [
  ["account", (r) => r.account],
  ["label", (r) => r.label],
  ["risk", (r) => r.risk],
  ["last_seen", (r) => r.lastSeen],
  ["last_login", (r) => r.lastLogin],
  ["last_active", (r) => r.lastActive],
  ["attempts", (r) => r.attempts],
  ["failed", (r) => r.failed],
  ["failed_24h", (r) => r.failed24h],
  ["succeeded", (r) => r.succeeded],
  ["codes_confirmed", (r) => r.confirmed],
  ["networks", (r) => r.networks],
  ["countries", (r) => r.countries],
  ["trusted_networks", (r) => r.trustedNetworks],
  ["trusted_browsers", (r) => r.trustedBrowsers],
  ["mfa", (r) => r.mfa],
  ["methods", (r) => r.methods],
  ["factors", (r) => r.factors],
];

const iso = (v) => (typeof v === "number" ? new Date(v).toISOString() : v);

export async function accountDirectoryCsv(sk, opts) {
  const lines = [CSV_COLUMNS.map(([name]) => name).join(",")];
  const size = onD1() ? PAGE_MAX : EXPORT_PAGE;
  let total = 0;
  for (let page = 1; total < EXPORT_MAX; page++) {
    const res = await accountDirectory(
      sk,
      { ...opts, page, limit: size },
      size,
    );
    if (!res) return null;
    for (const row of res.rows)
      lines.push(
        CSV_COLUMNS.map(([name, get]) =>
          csvCell(
            name.startsWith("last_") ? iso(get(row)) : (get(row) ?? null),
          ),
        ).join(","),
      );
    total += res.rows.length;
    if (res.rows.length < size || page * size >= res.total) break;
  }
  return `${lines.join("\n")}\n`;
}

export async function accountTrust(sk, short) {
  const full = await fullHash(sk, short);
  if (!full) return null;
  const record = await hgetall(`acct:${sk}:${full}`);
  const lists = await projectLists(sk);
  const hits = await Promise.all(
    lists.map((l) => db.hget(`list:${l.id}:items`, `account:${short}`)),
  );
  return {
    account: short,
    networks: fieldsOf(record, "n:")
      .map(([f, v]) => {
        const [, asn, country] = f.split(":");
        return {
          id: f.slice(2),
          asn: Number(asn) || 0,
          country: country || "",
          at: Number(v) || null,
          ...(record[`nf:${f.slice(2)}`] && {
            first: Number(record[`nf:${f.slice(2)}`]),
          }),
        };
      })
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    browsers: fieldsOf(record, "d:")
      .map(([f, v]) => ({
        id: f.slice(2),
        at: Number(v) || null,
        ...(record[`df:${f.slice(2)}`] && {
          first: Number(record[`df:${f.slice(2)}`]),
        }),
      }))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    lists: lists
      .filter((_, i) => hits[i] != null)
      .map(({ id, name }) => ({ id, name })),
  };
}

export async function revokeTrust(sk, short, { kind, value } = {}) {
  const full = await fullHash(sk, short);
  if (!full) return { status: 404, error: "Account not found" };
  if (kind === "network" && !NETWORK.test(value ?? ""))
    return { status: 400, error: "Send the network as asn:country" };
  if (kind === "browser" && !DEVICE.test(value ?? ""))
    return { status: 400, error: "Send the browser id from the trust list" };
  if (!["network", "browser", "all"].includes(kind))
    return { status: 400, error: "kind is network, browser or all" };
  const record = await hgetall(`acct:${sk}:${full}`);
  const owners = [
    full,
    ...Object.keys(record)
      .filter((f) => f.startsWith("al:"))
      .map((f) => f.slice(3))
      .filter((h) => h !== full),
  ];
  const removed = await Promise.all(
    owners.map(async (owner) => {
      const key = `acct:${sk}:${owner}`;
      const all =
        kind === "all"
          ? Object.keys(owner === full ? record : await hgetall(key))
          : [];
      const fields =
        kind === "all"
          ? all.filter((f) => f.startsWith("n:") || f.startsWith("d:"))
          : [`${kind === "network" ? "n" : "d"}:${value}`];
      const seen = all.filter(
        (f) => f.startsWith("ds:") || f.startsWith("dn:"),
      );
      if (!fields.length && !seen.length) return 0;
      const [count] = await Promise.all([
        fields.length ? db.send("HDEL", [key, ...fields]) : 0,
        seen.length && db.send("HDEL", [key, ...seen]),
        fields.length &&
          db.send("HDEL", [
            key,
            ...fields.flatMap((f) => [
              `${f[0]}f${f.slice(1)}`,
              ...(f.startsWith("d:")
                ? [`dk:${f.slice(2)}`, `ds:${f.slice(2)}`, `fd:${f.slice(2)}`]
                : []),
            ]),
          ]),
      ]);
      return Number(count) || 0;
    }),
  );
  return {
    removed: removed[0],
    aliases: removed.slice(1).reduce((a, n) => a + n, 0),
  };
}

export async function accountTimeline(
  sk,
  short,
  { range = "30d", from, to } = {},
) {
  const queries = getQueries();
  if (!queries?.accountTimeline) return null;
  if (!SHORT.test(short ?? "")) return { sessions: [] };
  const r = resolveRange({ range, from, to });
  const { events, clients } = await queries.accountTimeline(
    { siteKey: await keysOf(sk), from: r.from, to: r.to },
    short,
  );
  const sessions = [];
  const byToken = new Map();
  for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
    const { event, name, step, detail } = splitAction(e.action);
    let s = e.token_id ? byToken.get(e.token_id) : null;
    if (!s && !e.token_id && step === "stepup") {
      s = sessions.findLast(
        (x) => x.code.asked && e.ts - x.end <= STEPUP_WINDOW,
      );
    }
    if (!s) {
      s = {
        id: e.token_id || e.id,
        token: e.token_id || null,
        event: name ? `custom:${name}` : event,
        start: e.ts,
        end: e.ts,
        decision: null,
        observed: null,
        reasons: [],
        rule: null,
        result: null,
        failure: null,
        code: { asked: false, result: null },
        trusted: false,
        leaked: null,
        methods: [],
        factors: [],
        network: null,
        client: null,
        events: 0,
      };
      sessions.push(s);
      if (e.token_id) byToken.set(e.token_id, s);
    }
    s.end = Math.max(s.end, e.ts);
    s.events++;
    if (e.ip || e.asn || e.country)
      s.network ??= {
        ip: e.ip || null,
        asn: e.asn || 0,
        org: e.asn_org || null,
        country: e.country || null,
        city: e.city || null,
      };
    if (e.rule) s.rule ??= e.rule;
    if (e.outcome === "challenge") s.code.asked = true;
    for (const f of e.flags) {
      if (f.startsWith("account:")) {
        const id = f.slice(8);
        if (!s.reasons.includes(id)) s.reasons.push(id);
      } else if (f.startsWith("account_observe:")) s.observed = f.slice(16);
      else if (f.startsWith("leaked:")) s.leaked = f.slice(7);
      else if (f.startsWith("method:") && !s.methods.includes(f.slice(7)))
        s.methods.push(f.slice(7));
      else if (f.startsWith("factor:") && !s.factors.includes(f.slice(7)))
        s.factors.push(f.slice(7));
    }
    if (step === "attempt") {
      s.decision = e.outcome;
    } else if (step === "succeeded" || step === "failed") {
      s.result = step;
      if (step === "failed") s.failure = detail || e.reason || null;
      if (!s.decision && e.outcome !== "pass") s.decision = e.outcome;
    } else if (step === "stepup") {
      s.code.asked = true;
      s.code.result =
        e.outcome === "pass"
          ? "confirmed"
          : e.reason === "too_many_attempts"
            ? "locked"
            : "wrong";
    } else if (step === "trusted") s.trusted = true;
    if (e.token_id && clients[e.token_id]) {
      const c = clients[e.token_id];
      s.client ??= {
        browser: c.browser || null,
        os: c.os || null,
        platform: c.platform || null,
      };
    }
  }
  return {
    range: { from: r.from, to: r.to },
    truncated: events.length >= 400,
    sessions: sessions.reverse().slice(0, SESSION_MAX),
  };
}

const PROOF_WINDOW = 120_000;
const FP = /^[0-9a-f]{16}$/;
const EMAIL = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/;

const liveMeta = (raw, now) => {
  if (raw == null) return false;
  if (/^\d+$/.test(raw)) return raw === "0" || Number(raw) > now;
  try {
    const e = JSON.parse(raw).e;
    return !e || e > now;
  } catch {
    return true;
  }
};

export async function listsFor(sk, entries) {
  const wanted = [...new Set(entries.filter(Boolean))];
  const out = Object.fromEntries(wanted.map((e) => [e, []]));
  if (!wanted.length) return out;
  const lists = await projectLists(sk);
  const now = Date.now();
  const hits = await Promise.all(
    lists.map((l) => db.send("HMGET", [`list:${l.id}:items`, ...wanted])),
  );
  lists.forEach((l, i) => {
    wanted.forEach((entry, j) => {
      if (liveMeta(hits[i]?.[j], now))
        out[entry].push({ id: l.id, name: l.name });
    });
  });
  return out;
}

const parseCursor = (cursor) => {
  const i = cursor?.indexOf(".") ?? -1;
  if (i < 1) return null;
  const c = { ts: Number(cursor.slice(0, i)), id: cursor.slice(i + 1) };
  return Number.isFinite(c.ts) ? c : null;
};

const pct = (v) => (v == null ? null : Math.round(Number(v) * 100));

const scorePair = (scores, key, scale) => ({
  latest: scale(scores.latest[key]),
  max: scale(scores.max[key]),
});

const scoreTriple = (s) => ({
  ato: s?.risk_ato ?? null,
  abuse: s?.risk_abuse ?? null,
  bot: pct(s?.score ?? null),
});

const scoresOf = (scores) => ({
  account_takeover: scorePair(scores, "risk_ato", (v) => v ?? null),
  account_abuse: scorePair(scores, "risk_abuse", (v) => v ?? null),
  bot: scorePair(scores, "score", pct),
});

async function eventPage(
  sk,
  r,
  field,
  value,
  { cursor, limit, ...narrow },
  known = {},
) {
  const queries = getQueries();
  const size = Math.min(Math.max(Number(limit) || 25, 1), PAGE_MAX);
  const page = await queries.list(
    {
      siteKey: await keysOf(sk),
      from: r.from,
      to: r.to,
      filters: [
        { field, neg: false, value },
        ...(await timelineFilters(sk, r, field, value, narrow)),
      ],
    },
    { cursor: parseCursor(cursor), limit: size },
  );
  const pq = profileQueries(getStore());
  const missing = [
    ...new Set(
      page.events
        .filter((e) => e.score == null)
        .map((e) => e.token_id)
        .filter((t) => t && known[t] === undefined),
    ),
  ];
  const scores = {
    ...known,
    ...(missing.length && pq
      ? await pq.tokenScores(
          await keysOf(sk),
          missing,
          Math.min(...page.events.map((e) => e.ts)) - DAY,
        )
      : {}),
  };
  const accounts = [
    ...new Set(page.events.map((e) => e.account).filter(Boolean)),
  ];
  const entriesOf = (e) =>
    [
      e.account && `account:${e.account}`,
      e.fp && `visitor:${e.fp}`,
      e.ip && `ip:${e.ip}`,
      e.asn && `asn:${e.asn}`,
    ].filter(Boolean);
  const [names, lists, orgs] = await Promise.all([
    accounts.length ? labels(sk, accounts) : {},
    listsFor(sk, page.events.flatMap(entriesOf)),
    pq?.asnNames(
      { siteKey: await keysOf(sk), to: r.to },
      page.events
        .filter((e) => e.asn && /^AS\d+$/i.test(e.asn_org ?? ""))
        .map((e) => e.asn),
    ) ?? {},
  ]);
  for (const e of page.events)
    if (orgs[Number(e.asn)] && /^AS\d+$/i.test(e.asn_org ?? ""))
      e.asn_org = orgs[Number(e.asn)];
  return {
    next: page.next,
    events: page.events.map((e) => {
      const score = e.score ?? scores[e.token_id] ?? null;
      const seen = new Map(
        entriesOf(e)
          .flatMap((x) => lists[x] ?? [])
          .map((l) => [l.id, l]),
      );
      return {
        ...e,
        score,
        bot: pct(score),
        lists: [...seen.values()],
        ...(e.account && names[e.account] && { label: names[e.account] }),
      };
    }),
  };
}

const recordsOf = async (sk, shorts) => {
  const fulls = shorts.length
    ? await db.mget(...shorts.map((h) => `ach:${sk}:${h}`))
    : [];
  const records = await Promise.all(
    fulls.map((f) => (f ? hgetall(`acct:${sk}:${f}`) : {})),
  );
  return { fulls, records };
};

const trustedAt = (record, prefix) =>
  fieldsOf(record, prefix).map(([f, v]) => ({
    id: f.slice(prefix.length),
    at: Number(v) || null,
    first: Number(record[`${prefix[0]}f:${f.slice(prefix.length)}`]) || null,
  }));

const provedAt = (proofs, at) =>
  at != null
    ? proofs.find((p) => Math.abs(p.ts - at) <= PROOF_WINDOW)
    : undefined;

const HOUR = 3_600_000;
const bucketOf = (span) =>
  span <= DAY
    ? HOUR
    : span <= 7 * DAY
      ? 6 * HOUR
      : span <= 90 * DAY
        ? DAY
        : 7 * DAY;

const seriesOf = async (sk, r, field, value) => {
  const bucket = bucketOf(r.span);
  const scope = await getQueries().accountScope?.(
    {
      siteKey: await keysOf(sk),
      from: r.from,
      to: r.to,
      filters: [{ field, neg: false, value }],
    },
    bucket,
    { accounts: false, brief: true },
  );
  return {
    range: { from: r.from, to: r.to, bucket },
    series: scope?.series ?? [],
    reasons: scope?.reasons ?? [],
  };
};

export async function userProfile(
  sk,
  short,
  { range = "30d", from, to, cursor, limit, only, ...narrow } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq || !getQueries()?.accountScope) return { unsupported: true };
  if (!SHORT.test(short ?? "")) return null;
  const r = resolveRange({ range, from, to });
  if (only === "events")
    return {
      account: short,
      events: await eventPage(sk, r, "account", short, {
        cursor,
        limit,
        ...narrow,
      }),
    };
  const full = await fullHash(sk, short);
  const record = full ? await hgetall(`acct:${sk}:${full}`) : {};
  const ctx = {
    siteKey: await keysOf(sk),
    from: r.from,
    to: r.to,
    field: "account",
    value: short,
  };
  const found = pq.entity(ctx);
  const [
    entity,
    activity,
    events,
    names,
    deviceScores,
    story,
    facets,
    lists,
    blocks,
    verdicts,
    history,
  ] = await Promise.all([
    found,
    seriesOf(sk, r, "account", short),
    found.then((e) =>
      eventPage(
        sk,
        r,
        "account",
        short,
        { cursor, limit, ...narrow },
        e.tokenScores,
      ),
    ),
    labels(sk, [short]),
    found.then((e) =>
      pq.latestScores(
        ctx,
        "fp",
        e.devices.map((d) => d.fp),
      ),
    ),
    found.then((e) => scoreStory(sk, ctx, e, Object.keys(e.tokenScores))),
    pq.eventFacets(ctx),
    found.then((e) =>
      listsFor(sk, [
        `account:${short}`,
        ...e.devices.map((d) => `visitor:${d.fp}`),
        ...e.ips.map((i) => `ip:${i.ip}`),
        ...e.networks.map((n) => `asn:${Number(n.v)}`),
      ]),
    ),
    blockState(sk, [`account:${short}`], { allow: true }),
    reviewVerdicts(sk, [short]),
    reviewHistory(sk, short),
  ]);
  if (!full && !entity.totals.events) return null;
  const browsers = trustedAt(record, "d:").map((b) => ({
    ...b,
    fp: provedAt(entity.proofs, b.at)?.fp || null,
  }));
  const networks = trustedAt(record, "n:").map((n) => {
    const [asn, country] = n.id.split(":");
    return { ...n, asn: Number(asn) || 0, country: country || "" };
  });
  const trustedFps = new Set(browsers.map((b) => b.fp).filter(Boolean));
  const label = record.lb ?? names[short] ?? null;
  let custom = {};
  try {
    custom = JSON.parse(record.tr ?? "{}") ?? {};
  } catch {}
  return {
    account: short,
    held: !!full,
    label,
    name: record.nm ?? null,
    avatar: record.av ?? null,
    range: { from: r.from, to: r.to, bucket: r.bucket },
    scores: scoresOf(entity.scores),
    ...story,
    facets: facetsOf(facets),
    traits: {
      emailDomain: EMAIL.exec(label ?? "")?.[1]?.toLowerCase() ?? null,
      name:
        record.nm ??
        (typeof custom.name === "string"
          ? custom.name
          : label && !EMAIL.test(label)
            ? label
            : null),
      registeredAt: Number(record.ca) || null,
      firstSeen: Number(record.first) || entity.totals.first || null,
      lastSeen: entity.totals.last || null,
      lastLogin: Number(record.ok) || null,
      lastActive: Number(record.la) || null,
      mfa: record.mfa ? record.mfa === "1" : null,
      factors: record.fa ? record.fa.split(",").filter(Boolean) : [],
      emailVerified: record.evf ? record.evf === "1" : null,
      aliases: fieldsOf(record, "al:").length,
      custom,
    },
    totals: entity.totals,
    countries: entity.countries,
    linked: {
      devices: entity.devices.map((d) => ({
        ...d,
        trusted: trustedFps.has(d.fp),
        lists: lists[`visitor:${d.fp}`] ?? [],
        scores: scoreTriple(deviceScores[d.fp]),
      })),
      ips: entity.ips.map((i) => ({ ...i, lists: lists[`ip:${i.ip}`] ?? [] })),
      networks: entity.networks.map((n) => ({
        asn: Number(n.v),
        label: n.label,
        country: n.country,
        n: n.n,
        failed: n.failed,
        first: n.first,
        last: n.last,
        lists: lists[`asn:${Number(n.v)}`] ?? [],
      })),
      phones: [],
      emails: [],
    },
    locations: entity.locations.filter(
      (l) => Number.isFinite(l.lat) && Number.isFinite(l.lon),
    ),
    trust: { networks, browsers },
    lists: lists[`account:${short}`] ?? [],
    block: blocks[`account:${short}`] ?? null,
    review: verdicts[short] ?? null,
    reviewHistory: history,
    activity,
    events,
  };
}

export async function deviceProfile(
  sk,
  fp,
  { range = "30d", from, to, cursor, limit, only, ...narrow } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq || !getQueries()?.accountScope) return { unsupported: true };
  if (!FP.test(fp ?? "")) return null;
  const r = resolveRange({ range, from, to });
  if (only === "events")
    return {
      fp,
      events: await eventPage(sk, r, "fp", fp, { cursor, limit, ...narrow }),
    };
  const ctx = {
    siteKey: await keysOf(sk),
    from: r.from,
    to: r.to,
    field: "fp",
    value: fp,
  };
  const found = pq.entity(ctx);
  const owners = found.then((e) => e.accounts.map((a) => a.account));
  const [
    entity,
    activity,
    events,
    names,
    { fulls, records },
    lists,
    accountScores,
    story,
    facets,
    blocks,
  ] = await Promise.all([
    found,
    seriesOf(sk, r, "fp", fp),
    eventPage(sk, r, "fp", fp, { cursor, limit, ...narrow }),
    owners.then((shorts) => labels(sk, shorts)),
    owners.then((shorts) => recordsOf(sk, shorts)),
    found.then((e) =>
      listsFor(sk, [
        `visitor:${fp}`,
        ...e.accounts.map((a) => `account:${a.account}`),
        ...e.ips.map((i) => `ip:${i.ip}`),
      ]),
    ),
    owners.then((shorts) => pq.latestScores(ctx, "account", shorts)),
    scoreStory(sk, ctx, found, null),
    pq.eventFacets(ctx),
    blockState(sk, [`visitor:${fp}`], { allow: true }),
  ]);
  if (!entity.totals.events) return null;
  const accounts = entity.accounts.map((a, i) => {
    const proofs = entity.proofs.filter((p) => p.account === a.account);
    const browsers = trustedAt(records[i], "d:").filter((b) =>
      provedAt(proofs, b.at),
    );
    const nets = trustedAt(records[i], "n:").filter((n) =>
      provedAt(proofs, n.at),
    );
    const trusted = browsers.length > 0 || nets.length > 0;
    return {
      ...a,
      label: records[i].lb ?? names[a.account] ?? null,
      name: records[i].nm ?? null,
      avatar: records[i].av ?? null,
      held: !!fulls[i],
      trusted,
      trust: {
        browsers: browsers.map((b) => b.id),
        networks: nets.map((n) => n.id),
      },
      lists: lists[`account:${a.account}`] ?? [],
      scores: scoreTriple(accountScores[a.account]),
      outcome:
        a.blocked > 0
          ? "denied"
          : a.challenged > 0
            ? "challenged"
            : a.failed > 0 && !a.succeeded
              ? "failed"
              : a.succeeded > 0
                ? "succeeded"
                : "checked",
    };
  });
  const { totals } = entity;
  return {
    fp,
    range: { from: r.from, to: r.to, bucket: r.bucket },
    device: {
      browser: totals.browser || null,
      os: totals.os || null,
      platform: totals.platform || null,
      first: totals.first || null,
      last: totals.last || null,
    },
    scores: scoresOf(entity.scores),
    ...story,
    facets: facetsOf(facets),
    totals,
    accounts,
    multipleAccounts: accounts.length > 1,
    trustedBy: accounts.filter((a) => a.trusted).map((a) => a.account),
    ips: entity.ips.map((i) => ({ ...i, lists: lists[`ip:${i.ip}`] ?? [] })),
    networks: entity.networks.map((n) => ({
      asn: Number(n.v),
      label: n.label,
      country: n.country,
      n: n.n,
      failed: n.failed,
      last: n.last,
    })),
    countries: entity.countries,
    locations: entity.locations.filter(
      (l) => Number.isFinite(l.lat) && Number.isFinite(l.lon),
    ),
    lists: lists[`visitor:${fp}`] ?? [],
    block: blocks[`visitor:${fp}`] ?? null,
    activity,
    events,
  };
}

export const INSIGHT_EVENTS = ["login", "signup"];

export async function accountInsight(
  sk,
  { range = "24h", from, to, event = "login" } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const data = await pq.insight(
    { siteKey: await keysOf(sk), from: r.from, to: r.to },
    INSIGHT_EVENTS.includes(event) ? event : "login",
    r.bucket,
  );
  return {
    event,
    range: { from: r.from, to: r.to, bucket: r.bucket },
    ...data,
    signals: data.signals.map((s) => ({
      ...s,
      kind: s.v.startsWith("signal:") ? "signal" : "account",
      id: s.v.slice(s.v.indexOf(":") + 1),
    })),
  };
}

export async function accountRisk(sk, { range = "24h", from, to } = {}) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const scope = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const { riskyScore } = await projectSettings(sk);
  const data = await pq.risk(scope, {
    bucketMs: r.bucket,
    threshold: riskyScore,
  });
  const [names, userScores, deviceScores, blocks] = await Promise.all([
    labels(
      sk,
      data.users.map((u) => u.account),
    ),
    pq.latestScores(
      scope,
      "account",
      data.users.map((u) => u.account),
    ),
    pq.latestScores(
      scope,
      "fp",
      data.devices.map((d) => d.fp),
    ),
    blockState(
      sk,
      data.devices.map((d) => `visitor:${d.fp}`),
    ),
  ]);
  return {
    ...data,
    users: data.users.map((u) => ({
      ...u,
      label: names[u.account] ?? null,
      bot: scoreTriple(userScores[u.account]).bot,
    })),
    devices: data.devices.map((d) => ({
      ...d,
      bot: scoreTriple(deviceScores[d.fp]).bot,
      block: blocks[`visitor:${d.fp}`] ?? null,
    })),
  };
}

const ENTITY_LIST_KEY = {
  user: (v) => `account:${v.toLowerCase()}`,
  device: (v) => `visitor:${v}`,
  ip: (v) => `ip:${v.toLowerCase()}`,
};

export async function entityDirectory(
  sk,
  {
    kind = "user",
    range = "7d",
    from,
    to,
    preset = "all",
    search,
    sort = "last",
    page = 1,
    limit = 50,
    list,
    filters,
  } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const size = Math.min(Math.max(Number(limit) || 50, 1), PAGE_MAX);
  const current = Math.max(Number(page) || 1, 1);
  const needle = search?.trim().toLowerCase();
  const nothing = () => ({
    kind,
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    total: 0,
    counts: null,
    rows: [],
  });
  let keys;
  let prefix;
  let exclude;
  if (list) {
    const lead = ENTITY_LIST_KEY[kind]("");
    const of = (entries) =>
      entries
        .filter((e) => e.startsWith(lead))
        .map((e) => e.slice(lead.length));
    if (list === "none") {
      const all = await Promise.all(
        (await projectLists(sk))
          .filter((l) => !l.source)
          .map((l) => liveEntries(l.id)),
      );
      exclude = [...new Set(of(all.flat()))].slice(0, SEARCH_CAP);
    } else {
      if (!(await projectLists(sk)).some((l) => l.id === list))
        return nothing();
      keys = of(await liveEntries(list)).slice(0, SEARCH_CAP);
      if (!keys.length) return nothing();
    }
  }
  if (needle && kind === "user") {
    const ids = await getQueries().accountIds(ctx, SEARCH_CAP);
    const names = await allLabels(sk, ids);
    const listed = keys && new Set(keys);
    keys = ids
      .filter(
        (h) =>
          (!listed || listed.has(h)) &&
          (h.startsWith(needle) || matchesLabel(names[h], needle)),
      )
      .slice(0, MATCH_CAP);
    if (!keys.length) return nothing();
  }
  const paw = kind === "device" && needle ? pawPattern(needle) : null;
  if (needle && kind !== "user" && !paw) prefix = search.trim();
  const data = await pq.entities(ctx, {
    kind,
    preset,
    sort,
    limit: size,
    offset: (current - 1) * size,
    keys,
    exclude,
    prefix,
    paw,
    filters,
    threshold: (await projectSettings(sk)).riskyScore,
  });
  const accounts = [
    ...new Set(
      data.rows.flatMap((row) => [
        ...(kind === "user" ? [row.v] : []),
        ...row.people,
        row.latest.account,
      ]),
    ),
  ].filter(Boolean);
  const [names, lists, blocks, verdicts, faces, tuned] = await Promise.all([
    labels(sk, accounts),
    listsFor(
      sk,
      data.rows.map((row) => ENTITY_LIST_KEY[kind](row.v)),
    ),
    blockState(
      sk,
      data.rows.map((row) => ENTITY_LIST_KEY[kind](row.v)),
      { allow: true },
    ),
    kind === "user"
      ? reviewVerdicts(
          sk,
          data.rows.map((row) => row.v),
        )
      : {},
    kind === "user"
      ? people(
          sk,
          data.rows.map((row) => row.v),
        )
      : {},
    listSignalWeights(sk),
  ]);
  return {
    kind,
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    ...data,
    labels: Object.fromEntries(
      accounts.filter((a) => names[a]).map((a) => [a, names[a]]),
    ),
    rows: data.rows.map((row) => ({
      ...row,
      scores: { ...row.scores, bot: pct(row.scores.bot) },
      signals: rankSignals(row.signals, tuned),
      ...(kind === "ip" && {
        kinds: kindsOf(
          { ip: row.v, asn: row.latest.asn, asn_org: row.latest.org },
          row.signals.map((name) => `signal:${name}`),
        ),
      }),
      lists: lists[ENTITY_LIST_KEY[kind](row.v)] ?? [],
      block: blocks[ENTITY_LIST_KEY[kind](row.v)] ?? null,
      ...(kind === "user" && {
        review: verdicts[row.v] ?? null,
        name: faces[row.v]?.name ?? null,
        avatar: faces[row.v]?.avatar ?? null,
      }),
    })),
  };
}

export const SIGNAL_CATEGORIES = [
  ["device", "Device"],
  ["network", "Network"],
  ["behavior", "Behavior"],
  ["email", "Email"],
  ["history", "Account history"],
  ["custom", "Custom"],
];

const SIGNAL_CATALOG = {
  headless_browser: [
    "device",
    "The browser ran without a window, which usually means automation",
  ],
  http_client_library: [
    "device",
    "The request came from a script or HTTP library, not a browser",
  ],
  spoofed_device: [
    "device",
    "The browser misreported its engine, operating system or hardware",
  ],
  emulated_device: ["device", "The viewport or window size was faked"],
  replayed_device_data: [
    "device",
    "The interaction trace was recorded earlier and sent again",
  ],
  missing_device_data: [
    "device",
    "The browser check or interaction trace never arrived",
  ],
  invalid_device_data: ["device", "The interaction trace was malformed"],
  multiple_accounts_per_device: [
    "device",
    "Three or more accounts used this device within 24 hours",
  ],
  high_activity_device: [
    "device",
    "The device made 20 or more attempts within an hour",
  ],
  busy_network_browser: [
    "device",
    "Ten or more accounts logged in from one IP with the same browser version and language within 24 hours, when the browser gave no pawprint",
  ],
  account_ring: [
    "behavior",
    "The account shares devices, IPs or email aliases with a cluster of 5 or more accounts that scored as a ring",
  ],
  signup_surge: [
    "network",
    "Signups across the site jumped to 5 or more times their usual rate",
  ],
  datacenter_ip: ["network", "The IP belongs to a hosting or cloud provider"],
  tor_ip: ["network", "The IP is a Tor exit node"],
  vpn_access: ["network", "The IP belongs to a VPN service"],
  proxy_ip: ["network", "The IP is a known proxy"],
  high_activity_ip: [
    "network",
    "The IP tried 10 or more accounts with most of them failing, or asked for 100 or more codes, within an hour",
  ],
  solver_browser_changed: [
    "device",
    "One browser asked for the puzzle and another one solved it",
  ],
  solver_network_changed: [
    "network",
    "The puzzle was asked for on one network and solved on another, which also happens when a phone leaves Wi-Fi",
  ],
  login_ip_mismatch: [
    "network",
    "The login came from a different network than the one that solved the puzzle",
  ],
  credential_stuffing: [
    "network",
    "The site or network saw logins for many accounts at once",
  ],
  ip_many_accounts: [
    "network",
    "One IP tried 10 or more accounts within an hour",
  ],
  ip_many_signups: ["network", "One IP made 3 or more signups within an hour"],
  ip_many_sends: [
    "network",
    "One IP asked for many codes or sign-in links within an hour",
  ],
  ip_many_send_accounts: [
    "network",
    "One IP asked for codes or sign-in links for many accounts",
  ],
  network_many_accounts: [
    "network",
    "One network tried 20 or more accounts within an hour",
  ],
  password_spray: [
    "network",
    "The same password failed on 30 or more accounts within an hour",
  ],
  network_unknown_accounts: [
    "network",
    "This network keeps trying accounts that don't exist",
  ],
  site_under_attack: [
    "network",
    "Most logins across the site started failing in a sudden wave",
  ],
  site_stuffing: [
    "network",
    "Logins for accounts that don't exist spiked across the site",
  ],
  bot_behavior: ["behavior", "Pointer and keyboard input looked scripted"],
  high_activity_account: [
    "behavior",
    "The account had 10 or more attempts or codes within an hour",
  ],
  account_many_failures: [
    "behavior",
    "The account had 10 or more failed logins within 24 hours",
  ],
  account_many_sends: [
    "behavior",
    "An unknown device asked for many codes or sign-in links for the account",
  ],
  sms_toll_fraud: [
    "behavior",
    "SMS codes went to numbers that look like toll fraud",
  ],
  phone_many_sms: [
    "behavior",
    "One phone number got many texts within an hour",
  ],
  phone_paid_number: [
    "behavior",
    "A code went to a premium-rate, shared-cost or personal number",
  ],
  sensitive_unproven: [
    "behavior",
    "A sensitive change came from a browser that never proved ownership",
  ],
  busy_ip: [
    "network",
    "Twenty-five or more accounts logged in or signed up from this IP within 24 hours",
  ],
  blocked_user_ip: [
    "network",
    "A user on the block list tried to log in or sign up from this IP in the last 7 days",
  ],
  disposable_email_domain: [
    "email",
    "The email uses a temporary mail provider, found on the disposable domains list, your blocked domains or a known temp-mail mail server",
  ],
  fraudulent_email_domain: [
    "email",
    "The domain is on the fraudulent email domains list, which Cap fills with domains whose account traffic was 80% bad over 7 days",
  ],
  generated_email: [
    "email",
    "The part before the @ looks machine-made, such as random letters, mostly digits or a keyboard run",
  ],
  invalid_email: [
    "email",
    "The address breaks email syntax or uses a reserved domain such as example.com",
  ],
  low_quality_email: [
    "email",
    "A role address such as noreply or admin, an overlong name, or a free-mail address that looks throwaway",
  ],
  unreachable_email: [
    "email",
    "The domain has no MX, A or AAAA record, so it can't receive mail",
  ],
  relay_email: [
    "email",
    "A forwarding address from a privacy service such as Hide My Email, DuckDuckGo, Firefox Relay, SimpleLogin or addy.io",
  ],
  subaddressed_email: [
    "email",
    "The address adds a plus tag, Gmail dots or a Fastmail subdomain to a mailbox",
  ],
  multiple_aliases_per_email: [
    "email",
    "Another signup used the same mailbox under a different address",
  ],
  email_alias_reuse: [
    "email",
    "The signup reused a mailbox under a different alias",
  ],
  email_disposable: [
    "email",
    "Cap asked for a code or blocked because the address is temporary",
  ],
  email_relay: [
    "email",
    "Cap asked for a code or blocked because the address is a relay",
  ],
  email_subaddress: [
    "email",
    "Cap asked for a code or blocked because the address has a plus tag or Gmail dots",
  ],
  email_generated: [
    "email",
    "Cap asked for a code or blocked because the address looks machine-made",
  ],
  email_invalid: [
    "email",
    "Cap asked for a code or blocked because the address isn't valid",
  ],
  email_unreachable: [
    "email",
    "Cap asked for a code or blocked because the domain has no mail server",
  ],
  email_fraudulent: [
    "email",
    "Cap asked for a code or blocked because the domain is on the fraudulent domains list",
  ],
  email_low_quality: [
    "email",
    "Cap asked for a code or blocked because the address is a role or low quality address",
  ],
  email_domain_burst: [
    "email",
    "One email domain had 20 or more signups within an hour",
  ],
  leaked_credentials: [
    "email",
    "The email and password pair appears in a known breach",
  ],
  new_device: ["history", "The account used a device it hasn't used before"],
  new_country: [
    "history",
    "The account came from a country it hasn't used before",
  ],
  new_isp: [
    "history",
    "The account came from a network provider it hasn't used before",
  ],
  new_os: [
    "history",
    "The account used an operating system it hasn't used before",
  ],
  new_language: [
    "history",
    "The browser language differs from the account's usual ones",
  ],
  new_device_type: [
    "history",
    "The account switched to a new kind of device, such as phone to desktop",
  ],
  impossible_travel: [
    "history",
    `Two events were ${TRAVEL_KM} km or more apart at over ${TRAVEL_KMH} km/h`,
  ],
  new_network_after_failures: [
    "history",
    "A new network logged in after 3 or more failed attempts within 24 hours",
  ],
  account_many_networks: [
    "history",
    "The account was tried from 4 or more networks within an hour",
  ],
  account_many_success_networks: [
    "history",
    "The account logged in from 5 or more networks within 24 hours",
  ],
  dormant_new_country: [
    "history",
    `An account inactive for ${DORMANT_DAYS} days came back from a new country`,
  ],
  dormant_new_network: [
    "history",
    "An account inactive for a year came back from a new network",
  ],
  unfamiliar_login: [
    "history",
    "A browser the account hasn't proven logged in from a network provider and a country, OS or device type the account never used",
  ],
  new_device_login: [
    "history",
    "A password login from a new browser on an account that already has trusted browsers",
  ],
  high_takeover_risk: [
    "history",
    "The takeover score reached 80 and nothing else asked for a code",
  ],
  high_abuse_risk: [
    "behavior",
    "A signup's abuse score reached 80 and nothing else asked for a code",
  ],
  ...Object.fromEntries(
    Object.entries(CONNECTOR_SIGNALS).map(([k, v]) => [
      k,
      [v.category, v.description],
    ]),
  ),
};

const SPARK_BUCKETS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  3_600_000,
  3 * 3_600_000,
  6 * 3_600_000,
  12 * 3_600_000,
  DAY,
  3 * DAY,
  7 * DAY,
];

const signalInfo = (flag, customs = {}) => {
  const kind = flag.startsWith("signal:") ? "signal" : "account";
  const id = flag.slice(kind.length + 1);
  const own = id.startsWith(CUSTOM_PREFIX) && kind === "signal";
  const def = own ? customs[id.slice(CUSTOM_PREFIX.length)] : null;
  const [category = "behavior", description = null] = own
    ? ["custom", def?.description ?? null]
    : (SIGNAL_CATALOG[id] ?? []);
  const [takeover = 0, abuse = 0] = def
    ? [def.weights?.takeover, def.weights?.abuse]
    : (SCORE_WEIGHTS[id] ?? []);
  return {
    flag,
    id,
    kind,
    category,
    ...(own && { custom: def ?? null }),
    name:
      def?.name ??
      (kind === "signal" ? SIGNAL_LABELS[id] : REASONS[id]) ??
      id
        .slice(own ? CUSTOM_PREFIX.length : 0)
        .replaceAll("_", " ")
        .replace(/^./, (c) => c.toUpperCase()),
    description,
    weights: {
      takeover,
      abuse,
      bot: Math.round((BOT_WEIGHTS[id] ?? 0) * 100),
    },
    adds: kind === "account" ? (REASON_SIGNALS[id] ?? null) : null,
  };
};

export async function signalCatalog(sk, { range = "7d", from, to } = {}) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const bucket =
    SPARK_BUCKETS.find((b) => r.span / b <= 32) ?? SPARK_BUCKETS.at(-1);
  const start = Math.floor(r.from / bucket) * bucket;
  const slots = Math.max(1, Math.ceil((r.to - start) / bucket));
  const [{ totals, series }, defined, tuned, rules, sets] = await Promise.all([
    pq.signals({ siteKey: await keysOf(sk), from: r.from, to: r.to }, bucket),
    listCustomSignals(sk),
    listSignalWeights(sk),
    getRules(sk),
    pq.flagSets
      ? pq.flagSets(
          { siteKey: await keysOf(sk), from: r.from, to: r.to },
          { min: 2, limit: PATTERN_ROWS },
        )
      : [],
  ]);
  const customs = Object.fromEntries(defined.map((s) => [s.id, s]));
  const signalFlags = [
    ...SIGNAL_NAMES,
    ...defined.map((s) => `${CUSTOM_PREFIX}${s.id}`),
  ].map((n) => `signal:${n}`);
  const accountFlags = [
    ...Object.keys(SCORE_WEIGHTS),
    ...Object.keys(REASON_SIGNALS),
  ]
    .filter((n) => !SIGNAL_NAMES.includes(n))
    .map((n) => `account:${n}`);
  const flags = [
    ...new Set([...signalFlags, ...accountFlags, ...totals.map((t) => t.v)]),
  ];
  const byFlag = Object.fromEntries(totals.map((t) => [t.v, t]));
  const points = Object.fromEntries(
    flags.map((flag) => [flag, Array(slots).fill(0)]),
  );
  for (const p of series) {
    const i = Math.floor((p.b - start) / bucket);
    if (i >= 0 && i < slots) points[p.v][i] += p.n;
  }
  const order = SIGNAL_CATEGORIES.map(([id]) => id);
  const signals = flags.map((flag) => {
    const row = byFlag[flag];
    const info = signalInfo(flag, customs);
    return {
      ...info,
      ...tuning(info, tuned),
      rules: rulesUsing(rules, info).map((x) => ({
        id: x.id,
        name: x.name,
        action: x.action,
        enabled: !!x.enabled,
      })),
      events: row?.n ?? 0,
      previous: row?.prev ?? 0,
      users: row?.users ?? 0,
      devices: row?.devices ?? 0,
      last: row?.last || null,
      series: points[flag],
    };
  });
  return {
    range: { from: r.from, to: r.to, bucket, start },
    previous: { from: r.from - (r.to - r.from), to: r.from },
    categories: SIGNAL_CATEGORIES.map(([id, label]) => ({ id, label })),
    patterns: patternsOf(sets, (f) => signalInfo(f, customs).name),
    signals: signals.sort(
      (a, b) =>
        order.indexOf(a.category) - order.indexOf(b.category) ||
        b.events - a.events ||
        a.name.localeCompare(b.name),
    ),
  };
}

const PATTERN_ROWS = 5_000;
const PATTERN_WIDTH = 10;
const PATTERN_MAX = 8;
const BACKTEST_ROWS = 20_000;

const tuning = (info, tuned) => {
  if (info.custom !== undefined || !tunable(info.id)) return { tunable: false };
  const [takeover = 0, abuse = 0] = SCORE_WEIGHTS[info.id] ?? [];
  const now = effectiveWeights(info.id, tuned);
  return {
    tunable: true,
    defaults: {
      takeover,
      abuse,
      bot: Math.round((BOT_WEIGHTS[info.id] ?? 0) * 100),
    },
    override: tuned[info.id] ?? null,
    weights: { ...info.weights, ...now },
  };
};

const rulesUsing = (rules, info) =>
  rules.filter((x) =>
    ruleConditions(x).some(
      (c) =>
        (c.field === "flag" && wants(c.value, info.flag)) ||
        (c.field === "account_signal" &&
          info.kind === "signal" &&
          wants(c.value, info.id)),
    ),
  );

const patternFlag = (f) =>
  f.startsWith("signal:") ||
  (f.startsWith("account:") &&
    f !== "account:proof" &&
    !REASON_SIGNALS[f.slice(8)]);

function patternsOf(rows, nameOf) {
  const combos = new Map();
  const single = new Map();
  const add = (flags, row) => {
    const key = flags.join("|");
    const hit = combos.get(key) ?? { flags, events: 0, users: new Set() };
    hit.events += row.n;
    if (row.account) hit.users.add(row.account);
    combos.set(key, hit);
  };
  for (const row of rows) {
    const fl = row.fl.filter(patternFlag).slice(0, PATTERN_WIDTH);
    for (const f of fl) single.set(f, (single.get(f) ?? 0) + row.n);
    for (let i = 0; i < fl.length; i++)
      for (let j = i + 1; j < fl.length; j++) {
        add([fl[i], fl[j]], row);
        for (let k = j + 1; k < fl.length; k++) add([fl[i], fl[j], fl[k]], row);
      }
  }
  const ranked = [...combos.values()]
    .filter((c) => c.events >= 3 && c.users.size >= 2)
    .sort((a, b) => b.events - a.events);
  const picked = [];
  const uses = new Map();
  const triples = ranked.filter((x) => x.flags.length === 3);
  for (const pair of ranked.filter((x) => x.flags.length === 2)) {
    if (picked.length >= PATTERN_MAX) break;
    const c =
      triples.find(
        (t) =>
          pair.flags.every((f) => t.flags.includes(f)) &&
          t.events >= pair.events * 0.7,
      ) ?? pair;
    const overlaps = picked.some(
      (p) => c.flags.filter((f) => p.flags.includes(f)).length >= 2,
    );
    if (overlaps || c.flags.some((f) => (uses.get(f) ?? 0) >= 2)) continue;
    picked.push(c);
    for (const f of c.flags) uses.set(f, (uses.get(f) ?? 0) + 1);
  }
  return picked
    .sort((a, b) => b.events - a.events)
    .slice(0, PATTERN_MAX)
    .map((c) => ({
      flags: c.flags,
      names: c.flags.map(nameOf),
      events: c.events,
      users: c.users.size,
      share:
        c.events / Math.max(1, Math.min(...c.flags.map((f) => single.get(f)))),
    }));
}

export async function signalBacktest(
  sk,
  name,
  change = {},
  { range = "7d", from, to } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq?.flagSets) return { unsupported: true };
  const flag = flagOf(name);
  if (!flag) return null;
  const r = resolveRange({ range, from, to });
  const [rows, tuned, defined] = await Promise.all([
    pq.flagSets(
      { siteKey: await keysOf(sk), from: r.from, to: r.to },
      { flag, limit: BACKTEST_ROWS },
    ),
    listSignalWeights(sk),
    listCustomSignals(sk),
  ]);
  const custom = Object.fromEntries(
    defined.map((s) => [
      `${CUSTOM_PREFIX}${s.id}`,
      [s.weights?.takeover ?? 0, s.weights?.abuse ?? 0],
    ]),
  );
  const id = flag.slice(flag.indexOf(":") + 1);
  const before = scoreTable(tuned);
  const [a0 = 0, b0 = 0] = before[id] ?? SCORE_WEIGHTS[id] ?? custom[id] ?? [];
  const after = {
    ...before,
    [id]: change.off
      ? [0, 0]
      : [change.takeover ?? a0, change.abuse ?? b0].map((v) =>
          Math.min(100, Math.max(0, Math.round(Number(v) || 0))),
        ),
  };
  const peaks = new Map();
  let events = 0;
  for (const row of rows) {
    events += row.n;
    if (!row.account) continue;
    const names = row.fl
      .filter((f) => f !== "account:proof")
      .map((f) => f.slice(f.indexOf(":") + 1));
    const proof = row.fl.includes("account:proof");
    const was = riskScores(names, {
      proof,
      weights: custom,
      overrides: before,
    });
    const now = riskScores(names, { proof, weights: custom, overrides: after });
    const p = peaks.get(row.account) ?? [0, 0, 0, 0];
    peaks.set(row.account, [
      Math.max(p[0], was.ato),
      Math.max(p[1], was.abuse),
      Math.max(p[2], now.ato),
      Math.max(p[3], now.abuse),
    ]);
  }
  const count = (test) => [...peaks.values()].filter(test).length;
  const { riskyScore } = await projectSettings(sk);
  const risky = (ato, abuse) => ato >= riskyScore || abuse >= riskyScore;
  return {
    flag,
    range: { from: r.from, to: r.to },
    threshold: riskyScore,
    events,
    accounts: peaks.size,
    capped: rows.length >= BACKTEST_ROWS,
    weights: { before: [a0, b0], after: after[id] },
    takeover: {
      before: count((p) => p[0] >= riskyScore),
      after: count((p) => p[2] >= riskyScore),
    },
    abuse: {
      before: count((p) => p[1] >= riskyScore),
      after: count((p) => p[3] >= riskyScore),
    },
    risky: {
      before: count((p) => risky(p[0], p[1])),
      after: count((p) => risky(p[2], p[3])),
      added: count((p) => !risky(p[0], p[1]) && risky(p[2], p[3])),
      removed: count((p) => risky(p[0], p[1]) && !risky(p[2], p[3])),
    },
  };
}

const IP_SIGNALS = {
  datacenter: "signal:datacenter_ip",
  vpn: "signal:vpn_access",
  tor: "signal:tor_ip",
  proxy: "signal:proxy_ip",
};

const kindsOf = (address, flags) => {
  const looked = ipKinds(address);
  return IP_KINDS.filter(
    (k) => looked.includes(k) || flags.includes(IP_SIGNALS[k]),
  );
};

export async function ipProfile(
  sk,
  raw,
  { range = "30d", from, to, cursor, limit, only } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq || !getQueries()?.accountScope) return { unsupported: true };
  const ip = unmapIpv4(String(raw ?? "").trim()).toLowerCase();
  if (!isIp(ip)) return null;
  const r = resolveRange({ range, from, to });
  if (only === "events")
    return { ip, events: await eventPage(sk, r, "ip", ip, { cursor, limit }) };
  const ctx = {
    siteKey: await keysOf(sk),
    from: r.from,
    to: r.to,
    field: "ip",
    value: ip,
  };
  const found = pq.entity(ctx);
  const owners = found.then((e) => e.accounts.map((a) => a.account));
  const [
    entity,
    activity,
    events,
    flags,
    names,
    { fulls, records },
    lists,
    userScores,
    fpScores,
    blocks,
  ] = await Promise.all([
    found,
    seriesOf(sk, r, "ip", ip),
    eventPage(sk, r, "ip", ip, { cursor, limit }),
    pq.flagCounts(ctx),
    owners.then((shorts) => labels(sk, shorts)),
    owners.then((shorts) => recordsOf(sk, shorts)),
    found.then((e) =>
      listsFor(sk, [
        `ip:${ip}`,
        Number(e.ips[0]?.asn) && `asn:${Number(e.ips[0].asn)}`,
        ...e.accounts.map((a) => `account:${a.account}`),
        ...e.devices.map((d) => `visitor:${d.fp}`),
      ]),
    ),
    owners.then((shorts) => pq.latestScores(ctx, "account", shorts)),
    found.then((e) =>
      pq.latestScores(
        ctx,
        "fp",
        e.devices.map((d) => d.fp),
      ),
    ),
    blockState(sk, [`ip:${ip}`], { allow: true }),
  ]);
  if (!entity.totals.events) return null;
  const here = entity.ips[0] ?? {};
  const asn = Number(here.asn) || 0;
  const place = entity.locations[0] ?? {};
  const seen = new Set(flags.map((f) => f.v));
  const kinds = kindsOf({ ip, asn, asn_org: here.org }, [...seen]);
  const network = `n:${asn}:${here.country ?? ""}`;
  const accounts = entity.accounts.map((a, i) => ({
    ...a,
    label: records[i].lb ?? names[a.account] ?? null,
    name: records[i].nm ?? null,
    avatar: records[i].av ?? null,
    held: !!fulls[i],
    trusted: !!records[i][network],
    lists: lists[`account:${a.account}`] ?? [],
    scores: scoreTriple(userScores[a.account]),
    outcome:
      a.blocked > 0
        ? "denied"
        : a.challenged > 0
          ? "challenged"
          : a.failed > 0 && !a.succeeded
            ? "failed"
            : a.succeeded > 0
              ? "succeeded"
              : "checked",
  }));
  return {
    ip,
    range: { from: r.from, to: r.to, bucket: r.bucket },
    network: {
      asn: asn || null,
      org: here.org || null,
      country: here.country || place.country || null,
      city: place.city || null,
      lists: asn ? (lists[`asn:${asn}`] ?? []) : [],
    },
    intel: { kinds, residential: !kinds.length && !!asn },
    scores: scoresOf(entity.scores),
    totals: entity.totals,
    accounts,
    sharedByUsers: accounts.length > 1,
    devices: entity.devices.map((d) => ({
      ...d,
      lists: lists[`visitor:${d.fp}`] ?? [],
      scores: scoreTriple(fpScores[d.fp]),
    })),
    signals: flags.map((f) => {
      const signal = f.v.startsWith("signal:");
      const id = f.v.slice(signal ? 7 : 8);
      return {
        flag: f.v,
        name:
          (signal ? SIGNAL_LABELS[id] : REASONS[id]) ??
          id.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()),
        events: f.n,
        users: f.users,
        last: f.last || null,
      };
    }),
    countries: entity.countries,
    locations: entity.locations.filter(
      (l) => Number.isFinite(l.lat) && Number.isFinite(l.lon),
    ),
    lists: lists[`ip:${ip}`] ?? [],
    block: blocks[`ip:${ip}`] ?? null,
    activity,
    events,
  };
}

const SIGNAL_ID = /^[a-z0-9_]{1,64}$/;

const flagOf = (id) => {
  if (!SIGNAL_ID.test(id ?? "")) return null;
  if (SIGNAL_NAMES.includes(id) || id.startsWith(CUSTOM_PREFIX))
    return `signal:${id}`;
  if (
    [SIGNAL_CATALOG, SCORE_WEIGHTS, REASON_SIGNALS].some((known) =>
      Object.hasOwn(known, id),
    )
  )
    return `account:${id}`;
  return null;
};

const wants = (value, target) =>
  typeof value === "string" &&
  (value.endsWith("*")
    ? target.startsWith(value.slice(0, -1))
    : value === target);

export async function signalDetail(
  sk,
  name,
  { range = "7d", from, to, cursor, limit, only } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq?.signalDetail) return { unsupported: true };
  const flag = flagOf(name);
  if (!flag) return null;
  const r = resolveRange({ range, from, to });
  if (only === "events")
    return {
      id: name,
      events: await eventPage(sk, r, "flag", flag, { cursor, limit }),
    };
  const [defined, tuned] = await Promise.all([
    listCustomSignals(sk),
    listSignalWeights(sk),
  ]);
  const info = signalInfo(
    flag,
    Object.fromEntries(defined.map((s) => [s.id, s])),
  );
  const bucket = bucketOf(r.span);
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const [data, rules, events, places] = await Promise.all([
    pq.signalDetail(ctx, flag, bucket),
    getRules(sk),
    eventPage(sk, r, "flag", flag, { cursor, limit }),
    pq.signalPlaces
      ? pq.signalPlaces(ctx, flag)
      : { countries: [], networks: [] },
  ]);
  const shorts = data.users.map((u) => u.account);
  const fps = data.devices.map((d) => d.fp);
  const [names, lists, userScores, deviceScores, orgs] = await Promise.all([
    labels(sk, shorts),
    listsFor(sk, [
      ...shorts.map((a) => `account:${a}`),
      ...fps.map((f) => `visitor:${f}`),
      ...data.ips.map((i) => `ip:${i.ip}`),
    ]),
    pq.latestScores(ctx, "account", shorts),
    pq.latestScores(ctx, "fp", fps),
    pq.asnNames(
      ctx,
      places.networks.map((n) => n.asn),
    ),
  ]);
  const ruleName = new Map(rules.map((x) => [x.id, x]));
  const matched = new Map();
  for (const row of data.rules)
    matched.set(row.v, {
      n: row.n,
      challenged: row.challenged,
      denied: row.denied,
    });
  for (const row of data.together.filter((t) => t.v.startsWith("rule:"))) {
    const id = row.v.slice(5);
    const hit = matched.get(id);
    matched.set(id, {
      n: Math.max(hit?.n ?? 0, row.n),
      challenged: hit?.challenged ?? 0,
      denied: hit?.denied ?? 0,
    });
  }
  const children = Object.entries(REASON_SIGNALS)
    .filter(([, parent]) => info.kind === "signal" && parent === info.id)
    .map(([child]) => `account:${child}`);
  const counts = Object.fromEntries(data.together.map((t) => [t.v, t.n]));
  const parent = info.adds ? `signal:${info.adds}` : null;
  const fired = data.totals.n;
  const byEvent = new Map();
  for (const a of data.actions) {
    const { event } = splitAction(a.v);
    byEvent.set(event, (byEvent.get(event) ?? 0) + a.n);
  }
  return {
    ...info,
    ...tuning(info, tuned),
    range: { from: r.from, to: r.to, bucket },
    countries: places.countries,
    networks: places.networks.map((n) => ({
      ...n,
      org: orgs[n.asn] ?? (/^AS\d+$/i.test(n.org) ? null : n.org) ?? null,
    })),
    totals: {
      events: fired,
      previous: data.totals.previous,
      users: data.totals.users,
      devices: data.totals.devices,
      ips: data.totals.ips,
      allowed: data.totals.allowed,
      challenged: data.totals.challenged,
      denied: data.totals.denied,
      failed: data.totals.failed,
      first: data.totals.first || null,
      last: data.totals.last || null,
    },
    average: fired
      ? {
          ato:
            data.totals.risk_ato == null
              ? null
              : Math.round(data.totals.risk_ato),
          abuse:
            data.totals.risk_abuse == null
              ? null
              : Math.round(data.totals.risk_abuse),
          bot: pct(data.totals.score),
        }
      : { ato: null, abuse: null, bot: null },
    turnsOn: parent && {
      ...signalInfo(parent),
      events: counts[parent] ?? 0,
    },
    turnedOnBy: children
      .map((f) => ({ ...signalInfo(f), events: counts[f] ?? 0 }))
      .sort((a, b) => b.events - a.events || a.name.localeCompare(b.name)),
    together: data.together
      .filter(
        (t) =>
          !t.v.startsWith("rule:") && t.v !== parent && !children.includes(t.v),
      )
      .slice(0, 12)
      .map((t) => ({ ...signalInfo(t.v), events: t.n })),
    policies: {
      using: rulesUsing(rules, info).map((x) => ({
        id: x.id,
        name: x.name,
        action: x.action,
        enabled: !!x.enabled,
        events: matched.get(x.id)?.n ?? 0,
      })),
      matched: [...matched]
        .map(([id, m]) => ({
          id,
          name: ruleName.get(id)?.name ?? id,
          action: ruleName.get(id)?.action ?? null,
          removed: !ruleName.has(id),
          ...m,
        }))
        .sort((a, b) => b.n - a.n),
    },
    eventTypes: [...byEvent]
      .map(([event, n]) => ({ event, name: EVENT_LABELS[event] ?? event, n }))
      .sort((a, b) => b.n - a.n),
    series: data.series,
    users: data.users.map((u) => ({
      ...u,
      label: names[u.account] ?? null,
      lists: lists[`account:${u.account}`] ?? [],
      scores: scoreTriple(userScores[u.account]),
    })),
    devices: data.devices.map((d) => ({
      ...d,
      lists: lists[`visitor:${d.fp}`] ?? [],
      scores: scoreTriple(deviceScores[d.fp]),
    })),
    ips: data.ips.map((i) => ({ ...i, lists: lists[`ip:${i.ip}`] ?? [] })),
    events,
  };
}

const ENTITY_CSV = [
  ["id", (r) => r.v],
  ["label", (r, names) => names[r.v] ?? null, "user"],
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
  ["latest_user_label", (r, names) => names[r.latest.account] ?? null],
  ["lists", (r) => r.lists.map((l) => l.name).join("; ")],
  ["signals", (r) => r.signals.join("; ")],
];

export const ENTITY_EXPORT_MAX = 5_000;

export async function entityDirectoryCsv(sk, opts) {
  const columns = ENTITY_CSV.filter(
    ([, , only]) => !only || only === opts.kind,
  );
  const lines = [columns.map(([name]) => name).join(",")];
  for (let page = 1; (page - 1) * PAGE_MAX < ENTITY_EXPORT_MAX; page++) {
    const res = await entityDirectory(sk, { ...opts, page, limit: PAGE_MAX });
    if (!res) return null;
    const names = res.labels ?? {};
    for (const row of res.rows)
      lines.push(
        columns.map(([, get]) => csvCell(get(row, names) ?? null)).join(","),
      );
    if (res.rows.length < PAGE_MAX || page * PAGE_MAX >= res.total) break;
  }
  return `${lines.join("\n")}\n`;
}

const TIMELINE_STATUSES = ["attempt", "succeeded", "failed", "requested"];
const TIMELINE_OUTCOMES = ["pass", "challenge", "block"];
const CHANGE_FLAGS = [
  "signal:new_device",
  "signal:new_country",
  "signal:new_isp",
  "signal:new_os",
  "signal:impossible_travel",
];
const TIMELINE_EVENT = /^(?:type:[a-z_]{1,32}|[a-z_]{1,48}(?::[\w.-]{1,64})?)$/;
const SOURCE_LABELS = {
  redeem: "Challenge solved",
  siteverify: "Token verified",
  challenge: "Challenge served",
};

const eventIdOf = (type, action) => {
  if (type !== "account") return `type:${type}`;
  const { event, name } = splitAction(action);
  return name ? `custom:${name}` : event;
};

const eventLabelOf = (id) =>
  id.startsWith("type:")
    ? (SOURCE_LABELS[id.slice(5)] ?? id.slice(5))
    : id.startsWith("custom:")
      ? id.slice(7)
      : (EVENT_LABELS[id] ?? id);

function facetsOf(rows = []) {
  const events = new Map();
  const outcomes = {};
  const statuses = {};
  for (const row of rows) {
    const id = eventIdOf(row.event_type, row.event_action);
    events.set(id, (events.get(id) ?? 0) + row.n);
    if (row.event_outcome)
      outcomes[row.event_outcome] = (outcomes[row.event_outcome] ?? 0) + row.n;
    if (row.event_type === "account") {
      const { step } = splitAction(row.event_action);
      if (TIMELINE_STATUSES.includes(step))
        statuses[step] = (statuses[step] ?? 0) + row.n;
    }
  }
  return {
    events: [...events]
      .map(([id, n]) => ({ id, label: eventLabelOf(id), n }))
      .sort((a, b) => b.n - a.n),
    outcomes,
    statuses,
  };
}

async function timelineFilters(sk, r, field, value, narrow = {}) {
  const { event, status, outcome, changes } = narrow;
  const out = [];
  if (TIMELINE_OUTCOMES.includes(outcome))
    out.push({ field: "outcome", neg: false, value: outcome });
  if (changes === "1" || changes === true)
    for (const f of CHANGE_FLAGS)
      out.push({ field: "flag", neg: false, value: f });
  const known = typeof event === "string" && TIMELINE_EVENT.test(event);
  if (known && event.startsWith("type:"))
    out.push({ field: "type", neg: false, value: event.slice(5) });
  const named = known && !event.startsWith("type:") ? event : null;
  if (!TIMELINE_STATUSES.includes(status)) {
    if (named) out.push({ field: "action", neg: false, value: named });
    return out;
  }
  const names = named
    ? [named]
    : facetsOf(
        await profileQueries(getStore()).eventFacets({
          siteKey: await keysOf(sk),
          from: r.from,
          to: r.to,
          field,
          value,
        }),
      )
        .events.map((e) => e.id)
        .filter((id) => !id.startsWith("type:"));
  for (const n of names.length ? names : ["none"])
    out.push({ field: "action", neg: false, value: `${n}:${status}` });
  return out;
}

const FACTOR_KINDS = { ato: "takeover", abuse: "abuse", bot: "bot" };

const factorsOf = (flags, kind, tuned, { value, proof }) => {
  const seen = new Set();
  const out = [];
  for (const flag of flags ?? []) {
    const name = flag.startsWith("signal:")
      ? flag.slice(7)
      : flag.startsWith("account:") && flag !== "account:proof"
        ? flag.slice(8)
        : null;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const weight = effectiveWeights(name, tuned)[FACTOR_KINDS[kind]];
    if (weight > 0) out.push({ name, flag, weight });
  }
  const skip =
    kind === "bot"
      ? new Set()
      : covered([...seen], (n) => {
          const { takeover, abuse } = effectiveWeights(n, tuned);
          return takeover > 0 || abuse > 0;
        });
  const less = weakerIpTypes(
    [...seen],
    (n) => effectiveWeights(n, tuned)[FACTOR_KINDS[kind]] ?? 0,
  );
  const counted = out
    .filter((f) => !skip.has(f.name) && !less.has(f.name))
    .sort((a, b) => b.weight - a.weight);
  const points = splitScore(
    counted.map((f) => f.weight),
    proof && kind === "ato" ? 100 : value,
  );
  return counted.map(({ flag, weight }, i) => ({
    flag,
    weight,
    points: points[i],
  }));
};

const hasFactors = (e) =>
  (e?.flags ?? []).some(
    (f) =>
      f.startsWith("signal:") ||
      (f.startsWith("account:") && f !== "account:proof"),
  );

async function attemptFor(sk, e) {
  if (!e?.token_id || (e.type === "account" && hasFactors(e))) return e;
  const page = await getQueries().list(
    {
      siteKey: await keysOf(sk),
      from: e.ts - DAY,
      to: e.ts + DAY,
      filters: [
        { field: "token_id", neg: false, value: e.token_id },
        { field: "type", neg: false, value: "account" },
      ],
    },
    { limit: 10 },
  );
  return (
    page.events.find((x) => x.action?.includes(":attempt") && hasFactors(x)) ??
    page.events.find(hasFactors) ??
    e
  );
}

function takeoverOf(rows, proofs, threshold) {
  if (!rows?.length) return null;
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
  const attempts = rows.filter((x) => x.event_action.includes(":attempt"));
  const fps = new Set(rows.map((x) => x.fp).filter(Boolean));
  const first = rows[0];
  const last = rows.at(-1);
  const won = rows.filter((x) => x.event_action.includes(":succeeded"));
  const at = (x) => x && { id: x.event_id, ts: x.ts };
  return {
    threshold,
    first: at(first),
    last: at(last),
    attempts: attempts.length,
    challenged: attempts.filter((x) => x.event_outcome === "challenge").length,
    denied: attempts.filter((x) => x.event_outcome === "block").length,
    failed: rows.filter((x) => x.event_action.includes(":failed")).length,
    succeeded: won.length,
    lastSuccess: at(won.at(-1)),
    proved: proofs.filter((p) => p.ts >= first.ts && fps.has(p.fp)).length,
    countries: tally("country", (x) => ({ city: x.city || null })),
    networks: tally("org"),
    devices: tally("fp", (x) => ({ browser: x.browser, os: x.os })),
    accounts: tally("account"),
    ips: tally("ip", (x) => ({ org: x.org, country: x.country })),
  };
}

async function scoreStory(sk, ctx, entity, tokens) {
  const pq = profileQueries(getStore());
  const [{ riskyScore }, tuned] = await Promise.all([
    projectSettings(sk),
    listSignalWeights(sk),
  ]);
  const m = await pq.scoreMoments(ctx, { tokens, threshold: riskyScore });
  const picks = [m.ato, m.abuse, m.bot].flatMap((s) => [s?.latest, s?.peak]);
  const at = new Map(picks.filter(Boolean).map((x) => [x.event_id, x.ts]));
  const ids = [...at.keys()];
  const found = await Promise.all(
    ids.map(async (id) =>
      attemptFor(sk, await getQueries().get(await keysOf(sk), id, at.get(id))),
    ),
  );
  const byId = Object.fromEntries(ids.map((id, i) => [id, found[i]]));
  const trips = Object.fromEntries(
    await Promise.all(
      Object.entries(byId)
        .filter(
          ([, e]) =>
            e?.account && e.flags?.includes("signal:impossible_travel"),
        )
        .map(async ([id, e]) => [id, await pq.placeBefore(ctx.siteKey, e)]),
    ),
  );
  const moment = (x, kind) => {
    if (!x) return null;
    const e = byId[x.event_id] ?? {};
    const value = kind === "bot" ? pct(x.moment_value) : x.moment_value;
    const proof = (e.flags ?? []).includes("account:proof");
    return {
      id: x.event_id,
      ts: x.ts,
      value,
      source: e.id && e.id !== x.event_id ? e.id : null,
      type: e.type ?? null,
      action: e.action ?? x.event_action ?? null,
      outcome: e.outcome ?? x.event_outcome ?? null,
      rule: e.rule ?? null,
      account: e.account || null,
      fp: e.fp || null,
      ip: e.ip || null,
      country: e.country || null,
      city: e.city || null,
      org: e.asn_org || null,
      browser: e.browser || null,
      os: e.os || null,
      proof,
      cameFrom: trips[x.event_id] ?? null,
      factors: factorsOf(e.flags, kind, tuned, { value, proof }),
    };
  };
  const pair = (s, kind) => ({
    latest: moment(s?.latest, kind),
    peak: moment(s?.peak, kind),
  });
  return {
    explain: {
      account_takeover: pair(m.ato, "ato"),
      account_abuse: pair(m.abuse, "abuse"),
      bot: pair(m.bot, "bot"),
    },
    takeover: takeoverOf(m.risky, (await entity).proofs, riskyScore),
  };
}
