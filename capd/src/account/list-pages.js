import { db } from "#db";
import { resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { D1_KEYS, profileQueries } from "../events/profile-queries.js";
import {
  ensureKeyFraudList,
  getList,
  isKeyList,
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  keyFraudListId,
  listLists,
  liveEntries,
} from "../policy/lists.js";
import { getRules, isListField } from "../policy/rules.js";
import { labels } from "./profiles.js";
import { keysOf } from "./scope.js";

const ENTITY_OF = { account: "user", visitor: "device", ip: "ip" };
const LABEL_CHUNK = 500;
const LABEL_CAP = 5_000;
const PAGE_MAX = 100;

const visible = (sk, id) =>
  !isKeyList(id) ||
  id === keyBlocklistId(sk) ||
  id === keyChallengeListId(sk) ||
  id === keyAllowListId(sk) ||
  id === keyFraudListId(sk);

const countKinds = (entries) => {
  const counts = {};
  for (const e of entries) {
    const k = e.slice(0, e.indexOf(":"));
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
};

const holdsOf = (list, counts) => {
  if (list.kind) return list.kind;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!top) return list.id?.startsWith("frd_") ? "email_domain" : "user";
  return ENTITY_OF[top[0]] ?? top[0];
};

async function rulesUsing(sk) {
  const keys = await db.smembers("keys");
  const used = {};
  await Promise.all(
    keys.map(async (key) => {
      for (const r of await getRules(key))
        for (const c of r.conditions ?? []) {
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
  const [lists, usage] = await Promise.all([listLists(), rulesUsing(sk)]);
  const rows = await Promise.all(
    lists
      .filter((l) => visible(sk, l.id))
      .map(async (l) => {
        const counts = countKinds(await liveEntries(l.id));
        return {
          id: l.id,
          name: l.name,
          description: l.description,
          created: l.created,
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
  return {
    keys: (await db.scard("keys")) || 1,
    lists: rows.sort(
      (a, b) => a.name.localeCompare(b.name) || a.created - b.created,
    ),
  };
}

async function allLabels(sk, hashes) {
  const out = {};
  const list = hashes.slice(0, LABEL_CAP);
  for (let i = 0; i < list.length; i += LABEL_CHUNK)
    Object.assign(out, await labels(sk, list.slice(i, i + LABEL_CHUNK)));
  return out;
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
          .entities(ctx, { kind, keys, limit: keys.length })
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
  if (by.startsWith("api:"))
    return { type: "api", name: names[by] || "Deleted API key" };
  return { type: "other", name: by };
};

export async function keyListEntries(
  sk,
  id,
  { range = "7d", from, to, search, kind, page = 1, limit = 50 } = {},
) {
  if (!visible(sk, id)) return null;
  if (id === keyFraudListId(sk)) await ensureKeyFraudList(sk);
  const list = await getList(id);
  if (!list) return null;
  const r = resolveRange({ range, from, to });
  const usage = await rulesUsing(sk);
  const counts = {};
  for (const i of list.items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  const accounts = list.items
    .filter((i) => i.kind === "account")
    .map((i) => i.value);
  const names = await allLabels(sk, accounts);
  const needle = search?.trim().toLowerCase();
  const matching = list.items.filter(
    (i) =>
      (!kind || i.kind === kind) &&
      (!needle ||
        `${i.value} ${i.note} ${names[i.value] ?? ""}`
          .toLowerCase()
          .includes(needle)),
  );
  const size = Math.min(Math.max(Number(limit) || 50, 1), PAGE_MAX);
  const current = Math.max(Number(page) || 1, 1);
  const slice = matching.slice((current - 1) * size, current * size);
  const [profiles, byNames] = await Promise.all([
    profilesOf(sk, r, slice),
    addedByNames(slice),
  ]);
  const people = [
    ...new Set(Object.values(profiles).flatMap((p) => p.people ?? [])),
  ].filter((h) => !names[h]);
  Object.assign(names, await labels(sk, people));
  return {
    id: list.id,
    name: list.name,
    description: list.description,
    created: list.created,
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
    labels: Object.fromEntries(
      people.filter((h) => names[h]).map((h) => [h, names[h]]),
    ),
  };
}
