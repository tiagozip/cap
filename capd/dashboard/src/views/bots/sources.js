import { api, qs } from "../../lib/api.js";

const MOST = 60;
const FRESH = 10_000;
const kept = new Map();
const flying = new Map();
const warmed = new Map();
let era = 0;

export const scopeOf = ({ by, range, custom, passed }) => ({
  by,
  ...(custom ? { from: custom.from, to: custom.to } : { range }),
  ...(passed && { passed: true }),
});

export const firstKind = (bot) => (bot.networks.length ? "network" : "ip");

export const sourcesPath = (base, scope, page = 1) =>
  `${base}/sources${qs({ ...scope, ...(page > 1 && { page }) })}`;

export const peek = (path) => kept.get(path);

export const read = (path) => {
  const at = warmed.get(path);
  warmed.delete(path);
  if (flying.has(path)) return flying.get(path);
  if (kept.has(path) && Date.now() - at < FRESH)
    return Promise.resolve(kept.get(path));
  const started = era;
  const trip = api("GET", path).then((res) => {
    if (started !== era) return res;
    flying.delete(path);
    if (Array.isArray(res?.rows)) {
      if (kept.size >= MOST) kept.clear();
      kept.set(path, res);
    }
    return res;
  });
  flying.set(path, trip);
  return trip;
};

export const warm = (path) => {
  if (kept.has(path) || flying.has(path)) return;
  read(path);
  warmed.set(path, Date.now());
};

export const forget = () => {
  era++;
  kept.clear();
  flying.clear();
  warmed.clear();
};
