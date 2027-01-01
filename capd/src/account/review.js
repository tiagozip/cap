import { db, hgetall } from "#db";
import { resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import { Params, READ_LIMITS } from "../events/queries.js";
import { siteKeyIn } from "../events/schema.js";
import {
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  liveEntries,
} from "../policy/lists.js";
import { getRules } from "../policy/rules.js";
import { applyBlocks, blockState } from "./blocking.js";
import { labels } from "./profiles.js";
import { forgetLogUser } from "./review-log.js";
import { keysOf, projectSettings } from "./scope.js";
import { listSignalWeights, rankSignals } from "./signal-weights.js";

export const DECISIONS = ["block", "challenge", "allow"];
export const VERDICT_OF = {
  block: "fraud",
  challenge: "suspect",
  allow: "legit",
};
export const MANAGED_RULES = new Set([
  "blocklist",
  "blocklist-account",
  "challengelist",
  "allowlist-account",
]);

const SHORT = /^[0-9a-f]{16}$/;
const EXCLUDE_CAP = { clickhouse: 5_000, duckdb: 50_000, d1: 50_000 };
const SPLIT = {
  duckdb: (p) => `SELECT unnest(string_split(${p}, ','))`,
  clickhouse: (p) => `SELECT arrayJoin(splitByChar(',', ${p}))`,
  d1: (p) =>
    `SELECT value FROM json_each('["' || replace(${p}, ',', '","') || '"]')`,
};
const QUALITY_CAP = 2_000;
const CHUNK = 500;
const PAGE_MAX = 50;
const TOP_SIGNALS = 6;
const keyOf = (sk) => `review:${sk}`;
const logOf = (sk) => `reviewlog:${sk}`;
const LOG_MAX = 20;

async function noteHistories(sk, notes) {
  if (!notes.length) return;
  const logs = await db.send("HMGET", [
    logOf(sk),
    ...notes.map(([short]) => short),
  ]);
  await db.send("HSET", [
    logOf(sk),
    ...notes.flatMap(([short, entry, seed], i) => {
      const prev = parse(logs?.[i]);
      const older = Array.isArray(prev) ? prev : seed ? [publicOf(seed)] : [];
      return [short, JSON.stringify([entry, ...older].slice(0, LOG_MAX))];
    }),
  ]);
}

export async function reviewHistory(sk, short) {
  if (!SHORT.test(short ?? "")) return [];
  const [log, current] = await Promise.all([
    db.send("HGET", [logOf(sk), short]),
    db.send("HGET", [keyOf(sk), short]),
  ]);
  const list = parse(log);
  if (Array.isArray(list)) return list;
  const v = parse(current);
  return v ? [publicOf(v)] : [];
}

const parse = (raw) => {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
};

const publicOf = ({ undo, ...v }) => v;

export async function reviewVerdicts(sk, shorts) {
  const wanted = [...new Set(shorts)].filter((s) => SHORT.test(s));
  if (!wanted.length) return {};
  const raw = await db.send("HMGET", [keyOf(sk), ...wanted]);
  const now = Date.now();
  return Object.fromEntries(
    wanted
      .map((s, i) => [s, raw?.[i] ? parse(raw[i]) : null])
      .filter(([, v]) => v && (!v.expiresAt || v.expiresAt > now))
      .map(([s, v]) => [s, publicOf(v)]),
  );
}

const allVerdicts = async (sk) =>
  Object.entries(await hgetall(keyOf(sk)))
    .map(([account, raw]) => [account, parse(raw)])
    .filter(([, v]) => v);

const latestOf = (column, scale = 1) =>
  `(max(CASE WHEN ${column} IS NOT NULL THEN ts * 1000 + round(${column} * ${scale}) END) % 1000)`;
const countIf = (cond) => `sum(CASE WHEN ${cond} THEN 1 ELSE 0 END)`;
const numberOrNull = (v) => (v == null ? null : Number(v));

const read = async (store, build) => {
  const ps = new Params(store.dialect);
  const sql = build(ps);
  return store.query(sql, ps.values, READ_LIMITS);
};
const accountsIn = (ps, { siteKey, from, to }, ids) =>
  `WHERE ${[
    siteKeyIn(ps, siteKey),
    `events.ts >= ${ps.add(from, "Int64")}`,
    `events.ts < ${ps.add(to, "Int64")}`,
    "type = 'account'",
    ids
      ? `account IN (${ids.map((id) => ps.add(id)).join(", ")})`
      : "account != ''",
  ].join(" AND ")}`;

async function riskyAccounts(store, ctx, { threshold, exclude, size, offset }) {
  const d = store.dialect;
  const peak = d.greatest([
    "coalesce(ato, 0)",
    "coalesce(abuse, 0)",
    "coalesce(bot, 0)",
  ]);
  const risky = (
    ps,
  ) => `FROM (SELECT account AS v, ${latestOf("risk_ato")} AS ato,
      ${latestOf("risk_abuse")} AS abuse, ${latestOf("score", 100)} AS bot, max(ts) AS last
      FROM events ${accountsIn(ps, ctx)} GROUP BY account) AS grouped
    WHERE ${peak} >= ${ps.add(threshold, "Float64")}${
      exclude.length
        ? ` AND v NOT IN (${SPLIT[d.name](ps.add(exclude.join(",")))})`
        : ""
    }`;
  const rows = size
    ? await read(
        store,
        (
          ps,
        ) => `SELECT v, ato, abuse, last, count(*) OVER () AS total ${risky(ps)}
          ORDER BY ${peak} DESC, last DESC, v ASC
          LIMIT ${ps.add(size, "UInt32")} OFFSET ${ps.add(offset, "UInt32")}`,
      )
    : [];
  if (rows.length || (size && !offset))
    return { rows, total: Number(rows[0]?.total ?? 0) };
  const [counted] = await read(
    store,
    (ps) => `SELECT count(*) AS total ${risky(ps)}`,
  );
  return { rows, total: Number(counted?.total ?? 0) };
}

async function accountTotals(store, ctx, ids) {
  if (!ids.length) return { totals: new Map(), signals: {} };
  const d = store.dialect;
  const [rows, flags] = await Promise.all([
    read(
      store,
      (ps) => `SELECT account AS v, count(*) AS n, min(ts) AS first,
          ${latestOf("score", 100)} AS bot,
          count(DISTINCT CASE WHEN fp != '' THEN fp END) AS devices,
          count(DISTINCT ip) AS ips,
          count(DISTINCT CASE WHEN country != '' THEN country END) AS countries,
          ${countIf("outcome = 'pass'")} AS passed,
          ${countIf("outcome = 'challenge'")} AS challenged,
          ${countIf("outcome = 'block'")} AS blocked,
          ${countIf("action LIKE '%:failed%'")} AS failed,
          ${countIf("action LIKE '%:succeeded%'")} AS succeeded
        FROM events ${accountsIn(ps, ctx, ids)} GROUP BY account`,
    ),
    read(
      store,
      (ps) => `SELECT account AS k, ${d.explodeSelect} AS f, count(*) AS n
        FROM ${d.explode(
          accountsIn(ps, ctx, ids),
          (x) =>
            `(${x} LIKE 'signal:%' OR ${x} LIKE 'account:%') AND ${x} != 'account:proof'`,
        )} GROUP BY k, f ORDER BY n DESC, f`,
    ),
  ]);
  const signals = {};
  for (const { k, f } of flags) {
    if (!/^(signal|account):/.test(f) || f === "account:proof") continue;
    signals[k] ??= [];
    signals[k].push(f.replace(/^signal:/, ""));
  }
  return { totals: new Map(rows.map((row) => [row.v, row])), signals };
}

export async function reviewQueue(
  sk,
  { range = "7d", from, to, page = 1, limit = 20, skip = [] } = {},
) {
  const store = getStore();
  const pq = profileQueries(store);
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const size = Math.min(limit, PAGE_MAX);
  const current = Math.max(Number(page) || 1, 1);
  const now = Date.now();
  const [siteKey, { riskyScore: threshold }, verdicts, ...listed] =
    await Promise.all([
      keysOf(sk),
      projectSettings(sk),
      allVerdicts(sk),
      ...[keyBlocklistId, keyChallengeListId, keyAllowListId].map((id) =>
        liveEntries(id(sk)),
      ),
    ]);
  const ctx = { siteKey, from: r.from, to: r.to };
  const decided = verdicts
    .filter(([, v]) => !v.expiresAt || v.expiresAt > now)
    .sort((a, b) => b[1].at - a[1].at)
    .map(([account]) => account);
  const held = listed
    .flat()
    .filter((e) => e.startsWith("account:"))
    .map((e) => e.slice(8))
    .filter((e) => !/[,"\\]/.test(e));
  const exclude = [
    ...new Set([...skip.filter((s) => SHORT.test(s)), ...decided, ...held]),
  ].slice(0, EXCLUDE_CAP[store.dialect.name]);
  const { rows, total } = await riskyAccounts(store, ctx, {
    threshold,
    exclude,
    size,
    offset: (current - 1) * size,
  });
  const summary = {
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    total,
    threshold,
    decided: decided.length,
  };
  if (!rows.length) return { ...summary, rows: [] };
  const ids = rows.map((row) => row.v);
  const [{ totals, signals }, details, names, rules, blocks, tuned] =
    await Promise.all([
      accountTotals(store, ctx, ids),
      pq.reviewDetails(ctx, ids, { top: 7 }),
      labels(sk, ids),
      getRules(sk),
      blockState(
        sk,
        ids.map((id) => `account:${id}`),
      ),
      listSignalWeights(sk),
    ]);
  const ruleOf = new Map(rules.map((x) => [x.id, x]));
  return {
    ...summary,
    rows: rows.map((row) => {
      const d = details[row.v] ?? {};
      const sums = totals.get(row.v);
      return {
        account: row.v,
        label: names[row.v] ?? null,
        scores: {
          ato: numberOrNull(row.ato),
          abuse: numberOrNull(row.abuse),
          bot: numberOrNull(sums?.bot),
        },
        events: Number(sums?.n ?? 0),
        first: Number(sums?.first ?? row.last),
        last: Number(row.last),
        outcomes: {
          pass: Number(sums?.passed ?? 0),
          challenge: Number(sums?.challenged ?? 0),
          block: Number(sums?.blocked ?? 0),
        },
        failed: Number(sums?.failed ?? 0),
        succeeded: Number(sums?.succeeded ?? 0),
        counts: {
          devices: Number(sums?.devices ?? 0),
          ips: Number(sums?.ips ?? 0),
          countries: Number(sums?.countries ?? 0),
        },
        signals: rankSignals(signals[row.v] ?? [], tuned).slice(0, TOP_SIGNALS),
        rules: Object.entries(d.rules ?? {})
          .filter(([id]) => !MANAGED_RULES.has(id))
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => ({
            id,
            name: ruleOf.get(id)?.name ?? id,
            action: ruleOf.get(id)?.action ?? null,
            n,
          })),
        latest: d.recent?.[0] ?? null,
        recent: d.recent ?? [],
        devices: d.devices ?? [],
        ips: d.ips ?? [],
        countries: d.countries ?? [],
        block: blocks[`account:${row.v}`] ?? null,
      };
    }),
  };
}

const readVerdicts = async (sk, shorts) =>
  ((await db.send("HMGET", [keyOf(sk), ...shorts])) ?? []).map(parse);

export async function decideAccounts(
  sk,
  accounts,
  { decision, note = "", expires = null, by = "dashboard" },
) {
  const notes = new Map(
    accounts.map((a) => [
      a.account,
      String(a.note ?? note ?? "")
        .trim()
        .slice(0, 200),
    ]),
  );
  const shorts = [...notes.keys()];
  if (!shorts.length || shorts.some((s) => !SHORT.test(s ?? "")))
    return { error: "Unknown account" };
  if (!DECISIONS.includes(decision)) return { error: "Unknown decision" };
  const [previous, state] = await Promise.all([
    readVerdicts(sk, shorts),
    blockState(
      sk,
      shorts.map((s) => `account:${s}`),
      { allow: true },
    ),
  ]);
  const targets = shorts
    .filter(
      (s) =>
        decision !== "challenge" || state[`account:${s}`]?.action !== "block",
    )
    .map((s) => ({ kind: "user", value: s, note: notes.get(s) }));
  const res = targets.length
    ? await applyBlocks(sk, { action: decision, targets, expires, by })
    : {};
  if (res.error) return res;
  const now = Date.now();
  const verdicts = shorts.map((s) => ({
    verdict: VERDICT_OF[decision],
    decision,
    by,
    at: now,
    note: notes.get(s),
    expiresAt: expires ? now + expires * 1000 : null,
  }));
  await db.send("HSET", [
    keyOf(sk),
    ...shorts.flatMap((s, i) => [
      s,
      JSON.stringify({
        ...verdicts[i],
        undo: {
          verdict: previous[i] ? publicOf(previous[i]) : null,
          block: state[`account:${s}`] ?? null,
        },
      }),
    ]),
  ]);
  await noteHistories(
    sk,
    shorts.map((s, i) => [s, verdicts[i], previous[i]]),
  );
  return {
    success: true,
    decided: shorts.map((account, i) => ({ account, review: verdicts[i] })),
  };
}

export async function decideAccount(sk, account, options) {
  const res = await decideAccounts(sk, [{ account }], options);
  return res.error ? res : { success: true, ...res.decided[0] };
}

export async function undoDecisions(sk, accounts, by = "dashboard") {
  const shorts = [...new Set(accounts)];
  if (!shorts.length || shorts.some((s) => !SHORT.test(s ?? "")))
    return { error: "Unknown account" };
  const [found, state] = await Promise.all([
    readVerdicts(sk, shorts),
    blockState(
      sk,
      shorts.map((s) => `account:${s}`),
      { allow: true },
    ),
  ]);
  const failed = [];
  const steady = [];
  const groups = new Map();
  for (const [i, account] of shorts.entries()) {
    const current = found[i];
    if (!current) {
      failed.push({ account, error: "Nothing to undo" });
      continue;
    }
    const row = { account, current, restored: current.undo?.verdict ?? null };
    const now = state[`account:${account}`];
    const untouched =
      !!now &&
      now.action === current.decision &&
      (now.addedAt ?? 0) <= current.at;
    if (!untouched) {
      steady.push(row);
      continue;
    }
    const before = current.undo?.block;
    const back = {
      action: before?.action ?? "unblock",
      expires: before?.expiresAt
        ? Math.max(Math.round((before.expiresAt - Date.now()) / 1000), 60)
        : null,
      by: before?.by ?? current.by,
    };
    const key = JSON.stringify(back);
    if (!groups.has(key)) groups.set(key, { back, rows: [], targets: [] });
    const group = groups.get(key);
    group.rows.push(row);
    group.targets.push({
      kind: "user",
      value: account,
      note: before?.note ?? "",
    });
  }
  const undone = steady;
  for (const { back, rows, targets } of groups.values()) {
    const { error } = await applyBlocks(sk, { ...back, targets });
    if (error) failed.push(...rows.map(({ account }) => ({ account, error })));
    else undone.push(...rows);
  }
  const kept = undone.filter((r) => r.restored);
  const cleared = undone.filter((r) => !r.restored);
  if (kept.length)
    await db.send("HSET", [
      keyOf(sk),
      ...kept.flatMap((r) => [r.account, JSON.stringify(r.restored)]),
    ]);
  if (cleared.length)
    await db.send("HDEL", [keyOf(sk), ...cleared.map((r) => r.account)]);
  await noteHistories(
    sk,
    undone.map(({ account, current, restored }) => [
      account,
      {
        verdict: restored?.verdict ?? null,
        undo: current.verdict,
        by,
        at: Date.now(),
      },
      current,
    ]),
  );
  return {
    success: true,
    undone: undone.map(({ account, restored }) => ({
      account,
      review: restored,
    })),
    failed,
  };
}

export async function undoDecision(sk, short, by) {
  const res = await undoDecisions(sk, [short], by);
  const error = res.error ?? res.failed[0]?.error;
  return error ? { error } : { success: true, ...res.undone[0] };
}

export async function dropVerdicts(sk, accounts, action, by = "dashboard") {
  const shorts = [...new Set(accounts)].filter((s) => SHORT.test(s ?? ""));
  if (!shorts.length) return;
  const found = await readVerdicts(sk, shorts);
  const stale = shorts
    .map((account, i) => [account, found[i]])
    .filter(([, v]) => v && v.verdict !== VERDICT_OF[action]);
  if (!stale.length) return;
  await db.send("HDEL", [keyOf(sk), ...stale.map(([account]) => account)]);
  await noteHistories(
    sk,
    stale.map(([account, v]) => [
      account,
      { verdict: null, undo: v.verdict, by, at: Date.now() },
      v,
    ]),
  );
}

export async function forgetVerdict(sk, short) {
  if (!SHORT.test(short ?? "")) return;
  await Promise.all([
    db.send("HDEL", [keyOf(sk), short]),
    db.send("HDEL", [logOf(sk), short]),
    db.send("HDEL", [`reviewhint:${sk}`, short]),
    forgetLogUser(sk, short),
  ]);
}

export async function verdictQuality(sk, { range = "90d", from, to } = {}) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const verdicts = (await allVerdicts(sk))
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, QUALITY_CAP);
  const verdictOf = new Map(verdicts.map(([a, v]) => [a, v.verdict]));
  const ids = verdicts.map(([a]) => a);
  const seen = new Set();
  const signals = {};
  const ruleHits = {};
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const { k, f } of await pq.labelHits(ctx, ids.slice(i, i + CHUNK))) {
      const pair = `${k}|${f}`;
      const verdict = verdictOf.get(k);
      if (seen.has(pair) || !(verdict === "fraud" || verdict === "legit"))
        continue;
      seen.add(pair);
      const into = f.startsWith("rule:") ? ruleHits : signals;
      const id = f.startsWith("rule:") ? f.slice(5) : f;
      if (f.startsWith("rule:") && MANAGED_RULES.has(id)) continue;
      into[id] ??= { fraud: 0, legit: 0 };
      into[id][verdict]++;
    }
  }
  const rules = await getRules(sk);
  const ruleOf = new Map(rules.map((x) => [x.id, x]));
  return {
    range: { from: r.from, to: r.to },
    fraud: verdicts.filter(([, v]) => v.verdict === "fraud").length,
    legit: verdicts.filter(([, v]) => v.verdict === "legit").length,
    capped: verdicts.length >= QUALITY_CAP,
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
}

export async function markAccounts(
  sk,
  shorts,
  verdict,
  { note = "", by = "dashboard" } = {},
) {
  const wanted = [...new Set(shorts)].filter((s) => SHORT.test(s));
  if (!wanted.length) return [];
  const [prev, state] = await Promise.all([
    db.send("HMGET", [keyOf(sk), ...wanted]),
    blockState(
      sk,
      wanted.map((s) => `account:${s}`),
      { allow: true },
    ),
  ]);
  const now = Date.now();
  const text = String(note ?? "")
    .trim()
    .slice(0, 200);
  const changed = [];
  const args = [];
  const seeds = new Map();
  wanted.forEach((s, i) => {
    const previous = prev?.[i] ? parse(prev[i]) : null;
    if (previous?.verdict === verdict) return;
    seeds.set(s, previous);
    args.push(
      s,
      JSON.stringify({
        verdict,
        decision: null,
        by,
        at: now,
        note: text,
        expiresAt: null,
        undo: {
          verdict: previous ? publicOf(previous) : null,
          block: state[`account:${s}`] ?? null,
        },
      }),
    );
    changed.push({
      kind: "user",
      value: s,
      previous: previous ? { verdict: previous.verdict } : null,
    });
  });
  for (let i = 0; i < args.length; i += 1000)
    await db.send("HSET", [keyOf(sk), ...args.slice(i, i + 1000)]);
  for (let i = 0; i < changed.length; i += CHUNK)
    await noteHistories(
      sk,
      changed
        .slice(i, i + CHUNK)
        .map(({ value }) => [
          value,
          { verdict, by, at: now, note: text },
          seeds.get(value),
        ]),
    );
  return changed;
}
