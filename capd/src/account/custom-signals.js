import { randomBytes } from "node:crypto";
import { db } from "#db";
import {
  compileRules,
  METRIC_FIELD,
  ruleHits,
  validateRules,
} from "../policy/rules.js";

export const CUSTOM_PREFIX = "custom_";
const MAX_SIGNALS = 50;
const CACHE_TTL = 5_000;
const ID = /^[a-z0-9_]{1,32}$/;
const cache = new Map();

const storeKey = (sk) => `csig:${sk}`;

const weight = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));

export async function listCustomSignals(sk) {
  const raw = await db.get(storeKey(sk));
  try {
    return JSON.parse(raw || "[]");
  } catch {
    return [];
  }
}

export async function getCustomSignals(sk) {
  const hit = cache.get(sk);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.compiled;
  const signals = await listCustomSignals(sk).catch(() => null);
  if (!signals) return hit?.compiled ?? compileRules([]);
  const compiled = compileRules(signals.map((s) => ({ ...s, action: "flag" })));
  cache.set(sk, { compiled, ts: Date.now() });
  return compiled;
}

export function validateCustomSignal(input, taken = []) {
  if (!input || typeof input !== "object")
    return { error: "Send a signal with a name and conditions" };
  const conditions = Array.isArray(input.conditions) ? input.conditions : [];
  if (conditions.some((c) => METRIC_FIELD.test(c?.field ?? "")))
    return { error: "Custom signals can't check metrics yet, use a rule" };
  const { rules, error } = validateRules([
    {
      name: input.name,
      match: input.match,
      enabled: input.enabled,
      conditions,
      action: "flag",
      ...(input.description && { note: input.description }),
    },
  ]);
  if (error) return { error: error.replace(/^Rule /, "Signal ") };
  const [rule] = rules;
  const id =
    ID.test(input.id ?? "") && !taken.includes(input.id)
      ? input.id
      : randomBytes(6).toString("hex");
  return {
    signal: {
      id,
      name: rule.name,
      ...(rule.note && { description: rule.note }),
      enabled: rule.enabled,
      match: rule.match,
      conditions: rule.conditions,
      weights: {
        takeover: weight(input.weights?.takeover),
        abuse: weight(input.weights?.abuse),
      },
    },
  };
}

export async function saveCustomSignals(sk, signals) {
  if (signals.length > MAX_SIGNALS)
    return { error: `At most ${MAX_SIGNALS} custom signals per key` };
  await db.set(storeKey(sk), JSON.stringify(signals));
  cache.delete(sk);
  return { signals };
}

export async function customSignalHits(sk, ctx) {
  const names = [];
  const weights = {};
  for (const s of await getCustomSignals(sk)) {
    if (!s.enabled || !(await ruleHits(s, ctx))) continue;
    const name = `${CUSTOM_PREFIX}${s.id}`;
    names.push(name);
    weights[name] = [s.weights?.takeover ?? 0, s.weights?.abuse ?? 0];
  }
  return { names, weights };
}
