import { api } from "../../lib/api.js";

const FRESH = 10_000;
const waiting = new Map();

const ask = (siteKey, scopes) =>
  Promise.all(
    scopes.map((scope) =>
      api("GET", `/keys/${siteKey}/rules/revisions?scope=${scope}`),
    ),
  );

const isFresh = (warm) => !!warm && Date.now() - warm.at < FRESH;

export const warmHistory = (siteKey, scopes = ["key", "project"]) => {
  const id = `${siteKey} ${scopes}`;
  if (isFresh(waiting.get(id))) return;
  waiting.set(id, { at: Date.now(), found: ask(siteKey, scopes) });
};

export const readHistory = (siteKey, scopes) => {
  const id = `${siteKey} ${scopes}`;
  const warm = waiting.get(id);
  waiting.delete(id);
  return isFresh(warm) ? warm.found : ask(siteKey, scopes);
};

export const dropHistory = () => waiting.clear();
