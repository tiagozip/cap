import { api } from "../../lib/api.js";

const FRESH = 15_000;
const MAX = 60;
const answers = new Map();
const asking = new Set();
let era = 0;

export const recall = (path) => answers.get(path)?.data ?? null;

export const answersEra = () => era;

export const forgetAnswers = () => {
  era += 1;
  answers.clear();
};

export const ask = async (path) => {
  const asked = era;
  const data = await api("GET", path);
  if (asked !== era) return data;
  answers.delete(path);
  if (data && !data.error) answers.set(path, { at: Date.now(), data });
  if (answers.size > MAX) answers.delete(answers.keys().next().value);
  return data;
};

export const warm = async (path) => {
  if (asking.has(path) || Date.now() - answers.get(path)?.at < FRESH) return;
  asking.add(path);
  await ask(path);
  asking.delete(path);
};
