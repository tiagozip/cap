import { api, qs } from "../../lib/api.js";
import { remembered } from "./remembered.js";

const LONGEST = 400;

export const installKnown = (siteKey) =>
  remembered.has(`progress:${siteKey}`) &&
  remembered.has(`unchecked:${siteKey}`);

const latest = async (siteKey, filters) => {
  const r = await api(
    "GET",
    `/keys/${siteKey}/events${qs({ range: "30d", limit: 1, f: filters })}`,
  );
  return Array.isArray(r?.events) ? (r.events[0] ?? null) : undefined;
};

export const readProgress = async (siteKey) => {
  const [solve, verify] = await Promise.all([
    latest(siteKey, [
      "type:redeem",
      "outcome:pass",
      `-origin:${location.host}`,
    ]),
    latest(siteKey, ["type:siteverify"]),
  ]);
  if (solve === undefined || verify === undefined) return null;
  remembered.set(`progress:${siteKey}`, { solve, verify });
  return { solve, verify };
};

export const readUnchecked = async (siteKey) => {
  const r = await api("GET", `/keys/${siteKey}/analytics/unchecked-sites`);
  if (!r?.sites) return [];
  const sites = r.sites.filter((s) => s.origin !== location.host);
  remembered.set(`unchecked:${siteKey}`, sites);
  return sites;
};

export const learnInstall = (siteKey) => {
  const progress = readProgress(siteKey);
  const unchecked = readUnchecked(siteKey);
  return {
    progress,
    unchecked,
    ready: Promise.race([
      Promise.all([progress, unchecked]),
      new Promise((resolve) => setTimeout(resolve, LONGEST)),
    ]),
  };
};
