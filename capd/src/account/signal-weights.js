import { db } from "#db";
import { BOT_WEIGHTS, SCORE_WEIGHTS } from "./risk.js";

const CACHE_TTL = 5_000;
const cache = new Map();

const storeKey = (sk) => `sigw:${sk}`;

const weight = (v) =>
  v == null ? null : Math.min(100, Math.max(0, Math.round(Number(v) || 0)));

export const tunable = (id) =>
  Object.hasOwn(SCORE_WEIGHTS, id) || Object.hasOwn(BOT_WEIGHTS, id);

export async function listSignalWeights(sk) {
  try {
    return JSON.parse((await db.get(storeKey(sk))) || "{}");
  } catch {
    return {};
  }
}

export async function getSignalWeights(sk) {
  const hit = cache.get(sk);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.value;
  const value = await listSignalWeights(sk);
  cache.set(sk, { value, ts: Date.now() });
  return value;
}

export function cleanOverride(input) {
  const takeover = weight(input?.takeover);
  const abuse = weight(input?.abuse);
  const bot = weight(input?.bot);
  return {
    ...(takeover != null && { takeover }),
    ...(abuse != null && { abuse }),
    ...(bot != null && { bot }),
    ...(input?.off && { off: true }),
  };
}

export async function setSignalWeight(sk, id, input) {
  const all = await listSignalWeights(sk);
  const clean = input && cleanOverride(input);
  if (clean && Object.keys(clean).length) all[id] = clean;
  else delete all[id];
  await db.set(storeKey(sk), JSON.stringify(all));
  cache.delete(sk);
  return all[id] ?? null;
}

export function scoreTable(overrides = {}) {
  return Object.fromEntries(
    Object.entries(overrides).map(([id, o]) => {
      const [a = 0, b = 0] = SCORE_WEIGHTS[id] ?? [];
      return [id, o.off ? [0, 0] : [o.takeover ?? a, o.abuse ?? b]];
    }),
  );
}

export const effectiveWeights = (id, overrides = {}) => {
  const [a = 0, b = 0] = SCORE_WEIGHTS[id] ?? [];
  const o = overrides[id];
  const bot = Math.round((BOT_WEIGHTS[id] ?? 0) * 100);
  if (!o) return { takeover: a, abuse: b, bot };
  if (o.off) return { takeover: 0, abuse: 0, bot: 0 };
  return { takeover: o.takeover ?? a, abuse: o.abuse ?? b, bot: o.bot ?? bot };
};
