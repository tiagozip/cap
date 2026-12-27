import { db } from "#db";
import { getQueries, getStore } from "./index.js";
import { HISTORY_HOURS, siteStatus } from "./site-status.js";

const HOUR = 3_600_000;
const MIN = 60_000;
const CACHE_KEY = "analytics:site-hours";
const CACHE_MAX = 1_500_000;

const blank = () => new Array(HISTORY_HOURS).fill(0);

let past = null;
let loading = null;

export const forgetHistory = async () => {
  past = null;
  await db.del(CACHE_KEY);
};

const readCache = async () => {
  try {
    const { kind, to, sites } = JSON.parse(await db.get(CACHE_KEY));
    return kind === getStore().kind ? { to, sites: new Map(sites) } : null;
  } catch {
    return null;
  }
};

async function loadPast(to) {
  const { kind } = getStore();
  const known = past?.kind === kind ? past : await readCache();
  const usable = known && known.to <= to && known.to > to - HISTORY_HOURS;
  const from = usable ? known.to : to - HISTORY_HOURS;
  const sites = new Map();
  if (usable)
    for (const [siteKey, solved] of known.sites) {
      const moved = to - known.to;
      const kept = [...solved.slice(moved), ...new Array(moved).fill(0)];
      if (kept.some(Boolean)) sites.set(siteKey, kept);
    }
  for (const row of await getQueries().bySite({
    from: from * HOUR,
    to: to * HOUR,
    bucketMs: HOUR,
  })) {
    if (!sites.has(row.site_key)) sites.set(row.site_key, blank());
    sites.get(row.site_key)[row.b / HOUR - to + HISTORY_HOURS] = row.solved;
  }
  past = { kind, to, sites };
  const saved = JSON.stringify({
    kind,
    to,
    sites: [...sites],
  });
  if (saved.length < CACHE_MAX)
    await db.set(CACHE_KEY, saved, "EX", 86_400).catch(() => {});
  return past;
}

const history = (hour) => {
  if (past?.to === hour && past.kind === getStore().kind) return past;
  loading ??= loadPast(hour).finally(() => {
    loading = null;
  });
  return loading;
};

export async function siteActivity(siteKeys, now = Date.now()) {
  if (getStore()?.kind === "off") return {};
  const hour = Math.floor(now / HOUR);
  const [rows, { sites }] = await Promise.all([
    getQueries().bySite({
      from: now - 24 * HOUR,
      to: now + MIN,
      bucketMs: HOUR,
    }),
    history(hour),
  ]);
  const recent = new Map();
  for (const { site_key, b, solved } of rows) {
    const site = recent.get(site_key) ?? { solves: 0, lastHour: 0 };
    site.solves += solved;
    site.lastHour = Math.max(site.lastHour, b / HOUR - hour + HISTORY_HOURS);
    recent.set(site_key, site);
  }
  return Object.fromEntries(
    siteKeys.map((siteKey) => {
      const { solves = 0, lastHour } = recent.get(siteKey) ?? {};
      return [
        siteKey,
        {
          solves,
          status: siteStatus({
            solves,
            history: sites.get(siteKey) ?? blank(),
            lastHour,
          }),
        },
      ];
    }),
  );
}
