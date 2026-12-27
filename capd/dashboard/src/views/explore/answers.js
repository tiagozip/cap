import { api } from "../../lib/api.js";

const FRESH = 10_000;
const KEEP = 40;
const kept = new Map();

const keyOf = (method, path, body) =>
  `${method} ${path} ${body ? JSON.stringify(body) : ""}`;

export const recall = (method, path, body) =>
  kept.get(keyOf(method, path, body))?.value;

export const keep = (method, path, body, value) => {
  const key = keyOf(method, path, body);
  kept.delete(key);
  kept.set(key, { at: Date.now(), value, answer: Promise.resolve(value) });
  if (kept.size > KEEP) kept.delete(kept.keys().next().value);
};

export const drop = () => kept.clear();

export function ask(method, path, body) {
  const key = keyOf(method, path, body);
  const last = kept.get(key);
  if (last && Date.now() - last.at < FRESH) return last.answer;
  const entry = { at: Date.now(), value: last?.value };
  entry.answer = api(method, path, body).then((res) => {
    if (res && !res.error) entry.value = res;
    else if (kept.get(key) === entry) kept.delete(key);
    return res;
  });
  kept.delete(key);
  kept.set(key, entry);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return entry.answer;
}
