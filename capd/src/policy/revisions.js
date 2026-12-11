import { db } from "#db";

const KEEP = 200;
const SCAN = 50;
const MAX_BYTES = 512_000;
const listKey = (sk) => `rulerev:${sk}`;
const countKey = (sk) => `rulerev:${sk}:n`;

export const CAP_ACTOR = { type: "cap", name: "Cap" };

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const shape = (r) =>
  JSON.stringify({
    name: r.name,
    enabled: r.enabled !== false,
    match: r.match,
    action: r.action,
    factor: r.factor ?? null,
    note: r.note ?? null,
    conditions: r.conditions,
  });

const FIELDS = [
  ["name", "name"],
  ["enabled", "on or off"],
  ["action", "action"],
  ["match", "match"],
  ["factor", "puzzle factor"],
  ["note", "note"],
  ["conditions", "conditions"],
];

export function diffRules(before = [], after = []) {
  const old = new Map(before.map((r) => [r.id, r]));
  const next = new Map(after.map((r) => [r.id, r]));
  const added = after.filter((r) => !old.has(r.id)).map((r) => r.name);
  const removed = before.filter((r) => !next.has(r.id)).map((r) => r.name);
  const changed = after
    .filter((r) => old.has(r.id) && shape(old.get(r.id)) !== shape(r))
    .map((r) => {
      const was = old.get(r.id);
      return {
        name: r.name,
        fields: FIELDS.filter(
          ([k]) =>
            JSON.stringify(was[k] ?? null) !== JSON.stringify(r[k] ?? null),
        ).map(([, label]) => label),
        ...(was.enabled !== r.enabled && { enabled: r.enabled !== false }),
      };
    });
  const order = (list) => list.map((r) => r.id).filter((id) => old.has(id));
  const moved =
    !added.length &&
    !removed.length &&
    !changed.length &&
    JSON.stringify(order(after)) !==
      JSON.stringify(before.map((r) => r.id).filter((id) => next.has(id)));
  return { added, removed, changed, moved };
}

export const diffCount = (d) =>
  d.added.length + d.removed.length + d.changed.length;

export async function currentRevision(sk) {
  return Number(await db.get(countKey(sk)).catch(() => 0)) || 0;
}

export async function addRevision(sk, previous, rules, by) {
  const push = (entry) => {
    const raw = JSON.stringify(entry);
    return db.send("LPUSH", [
      listKey(sk),
      raw.length > MAX_BYTES
        ? JSON.stringify({ ...entry, rules: [], truncated: true })
        : raw,
    ]);
  };
  let n = Number(await db.incr(countKey(sk)));
  if (n === 1 && previous?.length) {
    await push({
      n,
      at: Date.now(),
      by: null,
      rules: previous,
      changes: diffRules([], previous),
    });
    n = Number(await db.incr(countKey(sk)));
  }
  await push({
    n,
    at: Date.now(),
    by: by ?? CAP_ACTOR,
    rules,
    changes: diffRules(previous ?? [], rules),
  });
  await db.send("LTRIM", [listKey(sk), "0", String(KEEP - 1)]);
  return n;
}

const rows = async (sk, start, stop) =>
  ((await db.send("LRANGE", [listKey(sk), String(start), String(stop)])) ?? [])
    .map(parse)
    .filter(Boolean);

export async function listRevisions(sk) {
  const out = [];
  for (let i = 0; i < KEEP; i += SCAN) {
    const page = await rows(sk, i, i + SCAN - 1);
    out.push(
      ...page.map(({ rules, ...r }) => ({ ...r, count: rules?.length ?? 0 })),
    );
    if (page.length < SCAN) break;
  }
  return out;
}

export async function getRevision(sk, n) {
  for (let i = 0; i < KEEP; i += SCAN) {
    const page = await rows(sk, i, i + SCAN - 1);
    const hit = page.find((r) => r.n === n);
    if (hit) return hit;
    if (page.length < SCAN || page.at(-1)?.n < n) return null;
  }
  return null;
}

export const deleteRevisions = (sk) => db.del(listKey(sk), countKey(sk));
