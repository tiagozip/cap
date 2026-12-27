import { qs } from "../../lib/api.js";

export const DIMS =
  "country,asn_org,flag,agent,reason,browser,os,platform,origin,lang";
export const SPANS = { "24h": 1, "7d": 7, "30d": 30, "90d": 90, "1y": 365 };

const HUMAN = new Set(["dashboard", "api", "mcp"]);

export const active = (s) =>
  Object.entries(s).some(([k, v]) => k !== "b" && v > 0);

const exclusive = (row) =>
  row && {
    ...row,
    allowed: Math.max(0, (row.solved ?? 0) - (row.flagged ?? 0)),
  };

const readAnalytics = async (ask, siteKey, params) => {
  const res = await ask(`/keys/${siteKey}/analytics${qs(params)}`);
  if (!res || res.error) return res;
  return {
    ...res,
    summary: exclusive(res.summary),
    previous: exclusive(res.previous),
    series: res.series?.map(exclusive),
    previousSeries: res.previousSeries?.map(exclusive),
  };
};

export const readOverview = async (ask, siteKey, where) => {
  const res = await readAnalytics(ask, siteKey, where);
  if (where.from || res?.error || !res?.series?.length || res.previous?.total)
    return res;
  const first = res.series.findIndex(active);
  if (first < res.series.length * 0.7) return res;
  const from = res.series[first].b;
  const near = await readAnalytics(ask, siteKey, { from, to: Date.now() });
  const start = near?.series?.findIndex(active) ?? -1;
  if (start < 0 || near.range.bucket >= res.range.bucket) return res;
  return {
    ...res,
    close: {
      series: near.series.slice(
        Math.max(0, Math.min(start, near.series.length - 12)),
      ),
      range: near.range,
    },
  };
};

export const readTop = (ask, siteKey, where) =>
  ask(
    `/keys/${siteKey}/analytics/top${qs({ ...where, dims: DIMS, limit: 60 })}`,
  );

export const changesFrom = (range) =>
  SPANS[range] ? Date.now() - (SPANS[range] + 1) * 86_400_000 : undefined;

export const readChanges = async (ask, { siteKey, project, from, to }) => {
  const found = [];
  let cursor;
  for (let page = 0; page < 3; page++) {
    const res = await ask(
      `/projects/${encodeURIComponent(project)}/audit${qs({ kind: "config,rules,lists,blocks", from, to, cursor, limit: 200 })}`,
    );
    if (!Array.isArray(res?.entries)) break;
    found.push(...res.entries);
    cursor = res.next;
    if (!cursor) break;
  }
  return found.filter(
    (e) =>
      HUMAN.has(e.actor?.type) &&
      (!e.siteKey || e.siteKey === siteKey) &&
      !(e.kind === "config" && e.count === 0),
  );
};
