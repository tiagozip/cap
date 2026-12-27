import { db } from "#db";
import { resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { D1_KEYS, profileQueries } from "../events/profile-queries.js";
import {
  ensureKeyFraudList,
  getList,
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  keyFraudListId,
  liveMetas,
  projectLists,
} from "../policy/lists.js";
import { ruleConditions } from "../policy/rule-order.js";
import { getRules, isListField } from "../policy/rules.js";
import { labels } from "./profiles.js";
import { keysOf } from "./scope.js";

const ENTITY_OF = { account: "user", visitor: "device", ip: "ip" };
const LABEL_CHUNK = 500;
const LABEL_CAP = 5_000;
const PAGE_MAX = 100;
const LATEST_SHOWN = 3;

const countKinds = (entries) => {
  const counts = {};
  for (const e of entries) {
    const k = e.slice(0, e.indexOf(":"));
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
};

const newest = (metas) => {
  const top = [];
  for (const [entry, { a = 0 }] of metas) {
    if (top.length === LATEST_SHOWN && a <= top.at(-1).a) continue;
    top.push({ entry, a });
    top.sort((x, y) => y.a - x.a);
    top.length = Math.min(top.length, LATEST_SHOWN);
  }
  return top.map(({ entry }) => {
    const i = entry.indexOf(":");
    return { kind: entry.slice(0, i), value: entry.slice(i + 1) };
  });
};

const holdsOf = (list, counts) => {
  if (list.kind) return list.kind;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!top) return list.id?.startsWith("frd_") ? "email_domain" : "user";
  return ENTITY_OF[top[0]] ?? top[0];
};

async function rulesUsing(sk) {
  const keys = await keysOf(sk);
  const used = {};
  await Promise.all(
    keys.map(async (key) => {
      for (const r of await getRules(key))
        for (const c of ruleConditions(r)) {
          if (!isListField(c.field) || !c.value) continue;
          used[c.value] ??= { rules: [], keys: new Set() };
          used[c.value].keys.add(key);
          if (key === sk && !used[c.value].rules.some((x) => x.id === r.id))
            used[c.value].rules.push({
              id: r.id,
              name: r.name,
              action: r.action,
              enabled: r.enabled !== false,
              op: c.op,
            });
        }
    }),
  );
  return (id) => ({
    rules: used[id]?.rules ?? [],
    otherKeys: [...(used[id]?.keys ?? [])].filter((k) => k !== sk).length,
  });
}

export async function keyListIndex(sk) {
  await ensureKeyFraudList(sk);
  const [lists, usage] = await Promise.all([projectLists(sk), rulesUsing(sk)]);
  const rows = await Promise.all(
    lists.map(async (l) => {
      const metas = await liveMetas(l.id);
      const counts = countKinds(metas.map(([entry]) => entry));
      return {
        id: l.id,
        name: l.name,
        description: l.description,
        created: l.created,
        project: l.project,
        latest: newest(metas),
        ...(l.kind && { kind: l.kind }),
        ...(l.source && { source: l.source, refreshed: l.refreshed }),
        ...(l.id === keyBlocklistId(sk) && { blocklist: true }),
        ...(l.id === keyChallengeListId(sk) && { challengelist: true }),
        ...(l.id === keyAllowListId(sk) && { allowlist: true }),
        holds: holdsOf(l, counts),
        count: Object.values(counts).reduce((a, b) => a + b, 0),
        counts,
        ...usage(l.id),
      };
    }),
  );
  const shown = rows.flatMap((l) => l.latest);
  const names = await labels(
    sk,
    shown.filter((e) => e.kind === "account").map((e) => e.value),
  );
  for (const e of shown) if (names[e.value]) e.label = names[e.value];
  return {
    keys: (await keysOf(sk)).length,
    lists: rows.sort(
      (a, b) => a.name.localeCompare(b.name) || a.created - b.created,
    ),
  };
}

const accountsIn = (items) =>
  items.filter((i) => i.kind === "account").map((i) => i.value);

async function allLabels(sk, hashes) {
  const list = hashes.slice(0, LABEL_CAP);
  const chunks = [];
  for (let i = 0; i < list.length; i += LABEL_CHUNK)
    chunks.push(labels(sk, list.slice(i, i + LABEL_CHUNK)));
  return Object.assign({}, ...(await Promise.all(chunks)));
}

async function profilesOf(sk, r, items) {
  const pq = profileQueries(getStore());
  if (!pq) return {};
  const ctx = { siteKey: await keysOf(sk), from: r.from, to: r.to };
  const out = {};
  await Promise.all(
    Object.entries(ENTITY_OF).map(async ([entry, kind]) => {
      const values = items.filter((i) => i.kind === entry).map((i) => i.value);
      const size = getStore().kind === "d1" ? D1_KEYS : values.length;
      for (let i = 0; i < values.length; i += size) {
        const keys = values.slice(i, i + size);
        const data = await pq
          .entities(ctx, { kind, keys, limit: keys.length, brief: true })
          .catch(() => null);
        for (const row of data?.rows ?? [])
          out[`${entry}:${row.v}`] = {
            events: row.events,
            first: row.first,
            last: row.last,
            scores: {
              ato: row.scores.ato,
              abuse: row.scores.abuse,
              bot:
                row.scores.bot == null
                  ? null
                  : Math.round(row.scores.bot * 100),
            },
            latest: row.latest,
            people: row.people,
          };
      }
    }),
  );
  return out;
}

async function addedByNames(items) {
  const ids = [
    ...new Set(
      items
        .map((i) => i.by)
        .filter((b) => b?.startsWith("api:"))
        .map((b) => b.slice(4)),
    ),
  ];
  const names = await Promise.all(
    ids.map((id) => db.hget(`apikey:${id}`, "name").catch(() => null)),
  );
  return Object.fromEntries(ids.map((id, i) => [`api:${id}`, names[i]]));
}

const byOf = (by, names) => {
  if (!by) return null;
  if (by === "dashboard") return { type: "dashboard", name: "Dashboard" };
  if (by === "mcp") return { type: "mcp", name: "MCP" };
  if (by === "agent") return { type: "cap", name: "Review agent" };
  if (by.startsWith("api:"))
    return { type: "api", name: names[by] || "Deleted API key" };
  return { type: "other", name: by };
};

export async function keyListEntries(
  sk,
  id,
  { range = "7d", from, to, search, kind, page = 1, limit = 50 } = {},
) {
  if (id === keyFraudListId(sk)) await ensureKeyFraudList(sk);
  const [list, usage] = await Promise.all([getList(id), rulesUsing(sk)]);
  if (!list || !(list.source || list.project === sk)) return null;
  const r = resolveRange({ range, from, to });
  const counts = {};
  for (const i of list.items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  const needle = search?.trim().toLowerCase();
  const ofKind = kind ? list.items.filter((i) => i.kind === kind) : list.items;
  const found = needle ? await allLabels(sk, accountsIn(ofKind)) : {};
  const matching = needle
    ? ofKind.filter((i) =>
        `${i.value} ${i.note} ${found[i.value] ?? ""}`
          .toLowerCase()
          .includes(needle),
      )
    : ofKind;
  const size = Math.min(Math.max(Number(limit) || 50, 1), PAGE_MAX);
  const current = Math.max(Number(page) || 1, 1);
  const slice = matching.slice((current - 1) * size, current * size);
  const [profiles, byNames, names] = await Promise.all([
    profilesOf(sk, r, slice),
    addedByNames(slice),
    labels(sk, accountsIn(slice)),
  ]);
  const people = await labels(
    sk,
    Object.values(profiles).flatMap((p) => p.people),
  );
  return {
    id: list.id,
    name: list.name,
    description: list.description,
    created: list.created,
    project: list.project,
    ...(list.kind && { kind: list.kind }),
    ...(list.source && { source: list.source, refreshed: list.refreshed }),
    ...(list.id === keyBlocklistId(sk) && { blocklist: true }),
    ...(list.id === keyChallengeListId(sk) && { challengelist: true }),
    ...(list.id === keyAllowListId(sk) && { allowlist: true }),
    holds: holdsOf(list, counts),
    count: list.items.length,
    counts,
    ...usage(list.id),
    range: { from: r.from, to: r.to },
    page: current,
    limit: size,
    total: matching.length,
    rows: slice.map((i) => {
      const key = `${i.kind}:${i.value}`;
      const p = profiles[key];
      return {
        kind: i.kind,
        entity: ENTITY_OF[i.kind] ?? null,
        value: i.value,
        note: i.note,
        added: i.added,
        expires: i.expires,
        by: byOf(i.by, byNames),
        ...(i.kind === "account" &&
          names[i.value] && { label: names[i.value] }),
        ...(p && { profile: p }),
      };
    }),
    labels: people,
  };
}
