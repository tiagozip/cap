import { api, qs } from "../../lib/api.js";
import { fetchRules } from "../../lib/catalog.svelte.js";

const FRESH = 60_000;
const EMPTY = {
  siteKey: null,
  bots: [],
  rules: [],
  blocked: null,
  networks: [],
  countries: {},
  browsers: [],
  systems: [],
  agents: [],
};

const held = new Map();

export const peekPool = (siteKey) => held.get(siteKey)?.pool ?? EMPTY;

const load = async (siteKey) => {
  const [bots, rules, blocked, top] = await Promise.all([
    api("GET", `/keys/${siteKey}/bots?range=90d`),
    fetchRules(siteKey),
    api("GET", `/keys/${siteKey}/blocked-ips`),
    api(
      "GET",
      `/keys/${siteKey}/analytics/top${qs({ range: "24h", dims: "country,asn_org,browser,os,agent", limit: 60 })}`,
    ),
  ]);
  return {
    siteKey,
    bots: bots?.bots ?? [],
    rules: Array.isArray(rules) ? rules : [],
    blocked: Array.isArray(blocked) ? blocked : null,
    networks: (top?.asn_org ?? []).map((r) => ({
      name: r.value,
      asn: r.label,
      n: r.n,
    })),
    countries: Object.fromEntries(
      (top?.country ?? []).map((r) => [r.value, r.n]),
    ),
    browsers: top?.browser ?? [],
    systems: top?.os ?? [],
    agents: top?.agent ?? [],
  };
};

export const warmPool = (siteKey) => {
  const hit = held.get(siteKey);
  if (hit && Date.now() - hit.at < FRESH) return hit.request;
  const entry = { at: Date.now(), pool: hit?.pool };
  entry.request = load(siteKey).then(
    (pool) => {
      entry.pool = pool;
      if (!pool.blocked) entry.at = 0;
      return pool;
    },
    () => {
      entry.at = 0;
      return entry.pool ?? EMPTY;
    },
  );
  held.set(siteKey, entry);
  return entry.request;
};

export const forgetPool = () => {
  for (const entry of held.values()) entry.at = 0;
};
