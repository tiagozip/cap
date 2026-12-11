import { db, hgetall } from "#db";
import { resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import {
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  liveEntries,
} from "../policy/lists.js";
import { getRules } from "../policy/rules.js";
import { applyBlocks, blockState } from "./blocking.js";
import { labels } from "./profiles.js";
import { keysOf, projectSettings } from "./scope.js";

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
const EXCLUDE_CAP = 5_000;
const QUALITY_CAP = 2_000;
const CHUNK = 500;
const PAGE_MAX = 50;
const TOP_SIGNALS = 6;
const keyOf = (sk) => `review:${sk}`;
const logOf = (sk) => `reviewlog:${sk}`;
const LOG_MAX = 20;

async function noteHistory(sk, short, entry, seed = null) {
  const prev = parse(await db.send("HGET", [logOf(sk), short]));
  const older = Array.isArray(prev) ? prev : seed ? [publicOf(seed)] : [];
  const list = [entry, ...older].slice(0, LOG_MAX);
  await db.send("HSET", [logOf(sk), short, JSON.stringify(list)]);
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

export async function reviewQueue(
  sk,
  { range = "7d", from, to, page = 1, limit = 20, skip = [] } = {},
) {
  const pq = profileQueries(getStore());
  if (!pq) return null;
  const r = resolveRange({ range, from, to });
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const size = Math.min(Math.max(Number(limit) || 20, 1), PAGE_MAX);
  const current = Math.max(Number(page) || 1, 1);
  const now = Date.now();
  const [verdicts, ...listed] = await Promise.all([
    allVerdicts(sk),
    ...[keyBlocklistId, keyChallengeListId, keyAllowListId].map((id) =>
      liveEntries(id(sk)),
    ),
  ]);
  const decided = verdicts
    .filter(([, v]) => !v.expiresAt || v.expiresAt > now)
    .sort((a, b) => b[1].at - a[1].at)
    .map(([account]) => account);
  const held = listed
    .flat()
    .filter((e) => e.startsWith("account:"))
    .map((e) => e.slice(8));
  const exclude = [
    ...new Set([...skip.filter((s) => SHORT.test(s)), ...decided, ...held]),
  ].slice(0, EXCLUDE_CAP);
  const data = await pq.entities(ctx, {
    kind: "user",
    preset: "review",
    sort: "risk",
    limit: size,
    offset: (current - 1) * size,
    exclude,
    threshold: (await projectSettings(sk)).riskyScore,
  });
  const ids = data.rows.map((row) => row.v);
  const [details, names, rules, blocks] = await Promise.all([
    pq.reviewDetails(ctx, ids),
    labels(sk, ids),
    getRules(sk),
    blockState(
      sk,
      ids.map((id) => `account:${id}`),
    ),
  ]);
  const ruleOf = new Map(rules.map((x) => [x.id, x]));
  return {
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    total: data.total,
    threshold: data.threshold,
    decided: decided.length,
    rows: data.rows.map((row) => {
      const d = details[row.v] ?? {};
      return {
        account: row.v,
        label: names[row.v] ?? null,
        scores: {
          ...row.scores,
          bot: row.scores.bot == null ? null : Math.round(row.scores.bot * 100),
        },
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
        signals: row.signals.slice(0, TOP_SIGNALS),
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

export async function decideAccount(
  sk,
  short,
  { decision, note = "", expires = null, by = "dashboard" },
) {
  if (!SHORT.test(short ?? "")) return { error: "Unknown account" };
  if (!DECISIONS.includes(decision)) return { error: "Unknown decision" };
  const entry = `account:${short}`;
  const [prevRaw, state] = await Promise.all([
    db.send("HGET", [keyOf(sk), short]),
    blockState(sk, [entry], { allow: true }),
  ]);
  const text = String(note ?? "")
    .trim()
    .slice(0, 200);
  const keep = decision === "challenge" && state[entry]?.action === "block";
  const res = keep
    ? {}
    : await applyBlocks(sk, {
        action: decision,
        targets: [{ kind: "user", value: short }],
        expires,
        note: text,
        by,
      });
  if (res.error) return res;
  const now = Date.now();
  const previous = prevRaw ? parse(prevRaw) : null;
  const verdict = {
    verdict: VERDICT_OF[decision],
    decision,
    by,
    at: now,
    note: text,
    expiresAt: expires ? now + expires * 1000 : null,
  };
  await db.send("HSET", [
    keyOf(sk),
    short,
    JSON.stringify({
      ...verdict,
      undo: {
        verdict: previous ? publicOf(previous) : null,
        block: state[entry] ?? null,
      },
    }),
  ]);
  await noteHistory(
    sk,
    short,
    {
      verdict: verdict.verdict,
      decision,
      by,
      at: now,
      note: text,
      expiresAt: verdict.expiresAt,
    },
    previous,
  );
  return { success: true, account: short, review: verdict };
}

export async function undoDecision(sk, short, by = "dashboard") {
  if (!SHORT.test(short ?? "")) return { error: "Unknown account" };
  const current = parse(await db.send("HGET", [keyOf(sk), short]));
  if (!current) return { error: "Nothing to undo" };
  const before = current.undo?.block;
  const entry = `account:${short}`;
  const now = (await blockState(sk, [entry], { allow: true }))[entry];
  const untouched =
    !!now &&
    now.action === current.decision &&
    (now.addedAt ?? 0) <= current.at;
  const res = untouched
    ? await applyBlocks(sk, {
        action: before?.action ?? "unblock",
        targets: [{ kind: "user", value: short }],
        expires: before?.expiresAt
          ? Math.max(Math.round((before.expiresAt - Date.now()) / 1000), 60)
          : null,
        note: before?.note ?? "",
        by: before?.by ?? current.by,
      })
    : {};
  if (res.error) return res;
  const restored = current.undo?.verdict ?? null;
  if (restored)
    await db.send("HSET", [keyOf(sk), short, JSON.stringify(restored)]);
  else await db.send("HDEL", [keyOf(sk), short]);
  await noteHistory(
    sk,
    short,
    {
      verdict: restored?.verdict ?? null,
      undo: current.verdict,
      by,
      at: Date.now(),
    },
    current,
  );
  return { success: true, account: short, review: restored };
}

export async function forgetVerdict(sk, short) {
  if (!SHORT.test(short ?? "")) return;
  await Promise.all([
    db.send("HDEL", [keyOf(sk), short]),
    db.send("HDEL", [logOf(sk), short]),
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
  for (let i = 0; i < changed.length; i += 50)
    await Promise.all(
      changed
        .slice(i, i + 50)
        .map((c) =>
          noteHistory(
            sk,
            c.value,
            { verdict, by, at: now, note: text },
            seeds.get(c.value),
          ),
        ),
    );
  return changed;
}
