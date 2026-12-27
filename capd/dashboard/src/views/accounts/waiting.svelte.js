import { api } from "../../lib/api.js";
import { app, projectOf } from "../../lib/state.svelte.js";

const waiting = $state({});
const ownerOf = (siteKey) => projectOf(siteKey)?.id ?? siteKey;

export const waitingFor = (siteKey) => waiting[ownerOf(siteKey)];

export const setWaiting = (siteKey, n) => {
  waiting[ownerOf(siteKey)] = n;
};

export const waitingPath = (siteKey) =>
  `/keys/${siteKey}/review?range=all&limit=0`;

const FRESH_MS = 60_000;
const asked = new Map();

export const loadWaiting = async (siteKey, leaving = false) => {
  if (!leaving && app.route.tab === "review" && !app.route.id) return;
  const owner = ownerOf(siteKey);
  if (Date.now() - asked.get(owner) < FRESH_MS) return;
  asked.set(owner, Date.now());
  const before = waiting[owner];
  const r = await api("GET", waitingPath(siteKey));
  if (typeof r?.total !== "number") asked.delete(owner);
  else if (waiting[owner] === before) waiting[owner] = r.total;
};
