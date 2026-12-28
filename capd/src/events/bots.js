import { db } from "#db";
import { applyBlocks, blockState } from "../account/blocking.js";
import { scopeOf } from "../account/scope.js";
import {
  blockedBy,
  blockedSince,
  blockWindow,
  botMarks,
  botName,
  disguisesOf,
} from "../policy/bots.js";
import { normalizeEntry } from "../policy/lists.js";
import { walkRevisions } from "../policy/revisions.js";
import { isAccountRule, rawRules } from "../policy/rules.js";
import { stopsBot } from "../policy/signals.js";
import { strictActive, strictConfig } from "../strict.js";
import { resolveRange } from "./analytics.js";
import { getQueries, getStore } from "./index.js";

const DAY = 86_400_000;
const HISTORY_DAYS = 90;
const AWAY = 7 * DAY;

const grouped = (rows) => {
  const out = new Map();
  for (const { id, ...row } of rows) {
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(row);
  }
  return out;
};

async function readBlocks(siteKey, bots, seen, historyFrom) {
  const rules = (await rawRules(siteKey)).filter((r) => !isAccountRule(r));
  const found = bots.flatMap(({ id }) => {
    const marks = botMarks(id);
    const rule = blockedBy(rules, marks);
    return rule ? [{ id, marks, rule }] : [];
  });
  if (!found.length) return new Map();
  const queries = getQueries();
  const now = Date.now();
  const [times, firstEvent] = await Promise.all([
    blockedSince(
      walkRevisions(siteKey),
      found.map(({ id, marks, rule }) => ({ id, marks, rule: rule.id })),
    ).catch(() => new Map()),
    queries.firstEventTs(siteKey),
  ]);
  const floor = Math.max(historyFrom, firstEvent ?? 0);
  const blocks = found.map(({ id, rule }) => {
    const since = times.get(id) ?? null;
    return {
      id,
      rule,
      since,
      window: blockWindow(since, floor, now),
      disguises: disguisesOf(id, since, floor, seen),
    };
  });
  const suspects = blocks.filter((b) => b.disguises.length);
  const ctx = { siteKey, from: historyFrom, to: now + 1 };
  const [stats, networks] = await Promise.all([
    queries.botBlocks(
      ctx,
      blocks.map(({ id, rule, window }) => ({
        id,
        rule: rule.id,
        from: window.from,
        days: window.days,
      })),
    ),
    queries.botNetworks(ctx, [
      ...new Set(
        suspects.flatMap((b) => [b.id, ...b.disguises.map((s) => s.id)]),
      ),
    ]),
  ]);
  const statsOf = new Map(stats.map((s) => [s.id, s]));
  const networksOf = new Map();
  for (const { id, asn } of networks) {
    if (!networksOf.has(id)) networksOf.set(id, new Set());
    networksOf.get(id).add(asn);
  }
  return new Map(
    blocks.map(({ id, rule, since, window, disguises }) => {
      const s = statsOf.get(id);
      const homes = networksOf.get(id) ?? new Set();
      const disguise = disguises.find((bot) =>
        [...(networksOf.get(bot.id) ?? [])].some((asn) => homes.has(asn)),
      );
      return [
        id,
        {
          ...rule,
          since,
          from: window.from,
          stopped: s?.stopped ?? 0,
          last: s?.last ?? null,
          compare: window.days
            ? {
                days: window.days,
                before: s?.before ?? { n: 0, passed: 0 },
                after: s?.after ?? { n: 0, passed: 0 },
              }
            : null,
          disguise: disguise
            ? {
                id: disguise.id,
                name: botName(disguise.id),
                first: disguise.first,
                n: disguise.n,
                passed: disguise.passed,
                shared: disguise.shared,
              }
            : null,
        },
      ];
    }),
  );
}

const liveConfig = async (siteKey) => {
  const [saved, until] = await db.hmget(`key:${siteKey}`, [
    "config",
    "strictUntil",
  ]);
  const config = JSON.parse(saved || "{}");
  return strictActive(until) ? strictConfig(config) : config;
};

export async function listBots(siteKey, { range, from, to } = {}) {
  const r = resolveRange({ range: range ?? "7d", from, to });
  const today = Math.floor(Date.now() / DAY) * DAY;
  const historyFrom = today - (HISTORY_DAYS - 1) * DAY;
  const ctx = {
    siteKey,
    from: from != null ? Math.max(Number(from), r.from) : r.from,
    to: r.to,
  };
  const { totals, networks, guises, days, seen } = await getQueries().bots(
    ctx,
    historyFrom,
  );
  const [blocks, config] = await Promise.all([
    readBlocks(siteKey, totals, seen, historyFrom),
    liveConfig(siteKey),
  ]);
  const networksOf = grouped(networks);
  const guisesOf = grouped(guises);
  const daysOf = grouped(days);
  const seenOf = grouped(seen);
  const bots = totals.map(({ id, ...row }) => {
    const history = Array(HISTORY_DAYS).fill(0);
    const passedHistory = Array(HISTORY_DAYS).fill(0);
    const blockedHistory = Array(HISTORY_DAYS).fill(0);
    for (const { day, n, passed, blocked } of daysOf.get(id) ?? []) {
      const at = Math.round((day - historyFrom) / DAY);
      if (at < 0 || at >= HISTORY_DAYS) continue;
      history[at] = n;
      passedHistory[at] = passed;
      blockedHistory[at] = blocked;
    }
    const past = seenOf.get(id)?.[0];
    const before = past?.before ?? null;
    const marks = botMarks(id);
    const block = blocks.get(id) ?? null;
    return {
      id,
      name: botName(id),
      marks,
      ...row,
      first: past?.first ?? row.first,
      before,
      status:
        before == null ? "new" : row.first - before >= AWAY ? "back" : "active",
      guises: guisesOf.get(id) ?? [],
      networks: (networksOf.get(id) ?? []).slice(0, 5),
      history,
      passedHistory,
      blockedHistory,
      block,
      setting: block ? null : stopsBot(config, marks),
    };
  });
  return {
    range: { from: ctx.from, to: ctx.to },
    history: { from: historyFrom, days: HISTORY_DAYS },
    bots,
    storage: getStore()?.kind,
  };
}

export const SOURCE_KINDS = { ip: "ip", network: "asn", country: "country" };
const SOURCE_PAGE = 50;
const SOURCE_CAP = 10_000;

const sourceCtx = (siteKey, id, { range, from, to, passed }) => {
  const r = resolveRange({ range: range ?? "7d", from, to });
  return {
    siteKey,
    from: from != null ? Math.max(Number(from), r.from) : r.from,
    to: r.to,
    filters: [
      { field: "bot", value: id },
      ...(passed ? [{ field: "outcome", value: "pass" }] : []),
    ],
  };
};

export async function botSources(
  siteKey,
  id,
  { by, page = 1, limit = SOURCE_PAGE, ...opts },
) {
  const kind = SOURCE_KINDS[by];
  const { total, rows } = await getQueries().botSources(
    sourceCtx(siteKey, id, opts),
    kind,
    { limit, offset: (page - 1) * limit },
  );
  const entries = rows.map((r) => normalizeEntry(kind, r.value));
  const state = await blockState(await scopeOf(siteKey), entries);
  return {
    total,
    page,
    limit,
    rows: rows.map((r, i) => ({
      ...r,
      blocked: state[entries[i]]?.action === "block",
    })),
  };
}

const applySources = (scope, kind, values, actor, rest) =>
  applyBlocks(scope, {
    ...rest,
    targets: values.map((value) => ({ kind, value })),
    by: actor,
  });

async function unblockSources(scope, kind, { values, restore, actor }) {
  const now = Date.now();
  const back = new Map();
  for (const { value, previous } of restore ?? []) {
    const { action, expiresAt, note } = previous;
    if (expiresAt && expiresAt <= now) continue;
    const id = `${action}|${expiresAt}|${note}`;
    if (!back.has(id)) back.set(id, { ...previous, values: [] });
    back.get(id).values.push(value);
  }
  const kept = new Set([...back.values()].flatMap((g) => g.values));
  const gone = [
    ...(values ?? []),
    ...(restore ?? []).map((r) => r.value),
  ].filter((v) => !kept.has(v));
  let applied = 0;
  if (gone.length) {
    const res = await applySources(scope, kind, gone, actor, {
      action: "unblock",
    });
    if (res.error) return res;
    applied += res.applied;
  }
  for (const { action, expiresAt, note, values: held } of back.values()) {
    const res = await applySources(scope, kind, held, actor, {
      action,
      expires: expiresAt ? (expiresAt - now) / 1000 : null,
      note,
    });
    if (res.error) return res;
    applied += res.applied;
  }
  return { success: true, applied };
}

export async function blockBotSources(
  siteKey,
  id,
  { by, action, values, restore, expires, actor, ...opts },
) {
  const kind = SOURCE_KINDS[by];
  const scope = await scopeOf(siteKey);
  if (action === "unblock")
    return unblockSources(scope, kind, { values, restore, actor });
  let picked = values;
  if (!picked) {
    picked = [];
    for (let offset = 0; picked.length < SOURCE_CAP; offset += SOURCE_CAP) {
      const { total, rows } = await getQueries().botSources(
        sourceCtx(siteKey, id, opts),
        kind,
        { limit: SOURCE_CAP, offset },
      );
      if (!total) return { error: "Nothing matched" };
      const entries = rows.map((r) => normalizeEntry(kind, r.value));
      const state = await blockState(scope, entries);
      picked.push(
        ...rows.flatMap((r, i) =>
          state[entries[i]]?.action === "block" ? [] : [r.value],
        ),
      );
      if (offset + rows.length >= total || !rows.length) break;
    }
    if (!picked.length) return { error: "All of them are already blocked" };
    picked = picked.slice(0, SOURCE_CAP);
  }
  const { applied, changed, skipped, error } = await applySources(
    scope,
    kind,
    picked,
    actor,
    {
      action,
      expires: expires ?? null,
      note: `Bot: ${botName(id)}`,
    },
  );
  if (error) return { error };
  if (!applied) return { error: "Nothing here can be blocked" };
  const asked = new Map(
    picked.map((value) => [normalizeEntry(kind, value), value]),
  );
  return {
    success: true,
    applied,
    changed: changed.map(({ value, previous }) => ({
      value: asked.get(normalizeEntry(kind, value)) ?? value,
      previous,
    })),
    skipped: skipped.map((s) => s.value),
  };
}
