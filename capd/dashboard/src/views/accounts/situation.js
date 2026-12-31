import { api, qs, spanOf } from "../../lib/api.js";

const DAY = 86_400_000;
const MOST = 0.9;
const MIN_SIGNUPS = 3;

const is = (field, value) => ({ field, op: "eq", value });

const explore = async (siteKey, range, filters, groupBy = null) => {
  const r = await api("POST", `/keys/${siteKey}/explore`, {
    range: spanOf(range),
    filters: { $and: [is("type", "account"), ...filters] },
    groupBy,
    sort: groupBy ? "last" : undefined,
    chart: false,
    pageSize: groupBy ? 50 : 1,
  });
  return r && !r.error ? r : null;
};

export const recordedOnly = async (siteKey, range) => {
  const [denied, asked] = await Promise.all(
    ["deny", "challenge"].map((v) =>
      explore(siteKey, range, [is("flag", `account_observe:${v}`)]),
    ),
  );
  return denied && asked
    ? { denied: denied.totals.events, asked: asked.totals.events }
    : null;
};

export const attackDevice = async (siteKey, range, flags) => {
  const r = await explore(
    siteKey,
    range,
    [{ field: "flag", op: "in", value: flags }],
    "fp",
  );
  const top = r?.rows.toSorted((a, b) => b.events - a.events)[0];
  return top && top.events >= r.totals.events * MOST ? top.value : null;
};

export const attemptsSince = async (siteKey, fps, at) => {
  if (!fps.length || !at) return null;
  const r = await explore(
    siteKey,
    { from: at, to: Date.now() },
    [
      { field: "fp", op: "in", value: fps },
      { field: "action", op: "contains", value: ":attempt" },
    ],
    "fp",
  );
  return r && { n: r.totals.events, last: r.rows[0]?.last ?? null };
};

export const isQuiet = (block, since) =>
  !!since &&
  !!block?.addedAt &&
  Date.now() - Math.max(block.addedAt, since.last ?? 0) > DAY;

const clusterBlock = (cluster) => {
  if (cluster.block?.action === "block") return cluster.block;
  const { devices } = cluster.nodes;
  return devices.length && devices.every((d) => d.block?.action === "block")
    ? devices[0].block
    : null;
};

export const signupCluster = async (siteKey, range) => {
  const list = await api(
    "GET",
    `/keys/${siteKey}/clusters${qs({ range, limit: 50 })}`,
  );
  const lead = list?.rows
    ?.filter((c) => c.signups >= MIN_SIGNUPS)
    .sort((a, b) => b.signups - a.signups)[0];
  if (!lead) return null;
  const cluster = await api(
    "GET",
    `/keys/${siteKey}/clusters/${lead.id}${qs({ range })}`,
  );
  if (!cluster?.id) return null;
  const block = clusterBlock(cluster);
  const since =
    block &&
    (await attemptsSince(
      siteKey,
      cluster.nodes.devices.map((d) => d.fp),
      block.addedAt,
    ));
  return { cluster, block, since };
};
