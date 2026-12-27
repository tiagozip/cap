import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import { computeClusters } from "./clusters.js";
import { reviewVerdicts } from "./review.js";

const TOGETHER = 20;
const LINKS = 12;
const OTHERS = 40;
const SPAN = 90 * 86_400_000;
const LINK_NAMES = {
  email: "aliases of one mailbox",
  pattern: "similar email names, signed up close together",
};

const count = (list, key) => {
  const out = new Map();
  for (const item of list) out.set(item[key], (out.get(item[key]) ?? 0) + 1);
  return out;
};

const chunks = (rows) =>
  Array.from({ length: Math.ceil(rows.length / TOGETHER) }, (_, i) =>
    rows.slice(i * TOGETHER, (i + 1) * TOGETHER),
  );

async function linksOf(ctx, { edges }) {
  const values = (kind) => [
    ...new Set(edges.filter((e) => e.kind === kind).map((e) => e.value)),
  ];
  const nodes = await profileQueries(getStore()).clusterNodes(
    ctx,
    values("device"),
    values("ip"),
  );
  const known = {
    device: new Map(nodes.devices.map((d) => [d.v, d])),
    ip: new Map(nodes.ips.map((i) => [i.v, i])),
  };
  const keyed = edges.map((e) => ({ ...e, key: `${e.kind}|${e.value}` }));
  const users = count(keyed, "key");
  const kinds = {};
  const links = [...new Map(keyed.map((e) => [e.key, e])).values()]
    .filter((e) => users.get(e.key) > 1)
    .sort((a, b) => users.get(b.key) - users.get(a.key))
    .slice(0, LINKS)
    .map(({ key, kind, value }) => {
      const node = known[kind]?.get(value);
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      return {
        key,
        id: `${kind} ${kinds[kind]}`,
        accounts: users.get(key),
        ...(LINK_NAMES[kind] && { what: LINK_NAMES[kind] }),
        ...(kind === "device" && {
          browser: node?.browser || undefined,
          os: node?.os || undefined,
        }),
        ...(kind === "ip" && {
          network: node?.org || undefined,
          country: node?.country || undefined,
        }),
      };
    });
  const ids = new Map(links.map(({ key, id }) => [key, id]));
  const shares = new Map();
  for (const { account, key } of keyed)
    if (ids.has(key))
      shares.set(account, [...(shares.get(account) ?? []), ids.get(key)]);
  return { links: links.map(({ key, ...link }) => link), shares };
}

export async function groupQueue(sk, { siteKey, to }, queue) {
  const ctx = { siteKey, from: to - SPAN, to, mark: false };
  const found = queue.length ? await computeClusters(sk, ctx) : null;
  const groups = new Map();
  for (const row of queue) {
    const at = found.byAccount.get(row.account);
    const key = at ?? row.account;
    const group = groups.get(key) ?? { cluster: found.clusters[at], rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ cluster, rows }) => ({
    size: cluster?.size ?? 1,
    parts: chunks(rows),
    linked: async (part, hints) => {
      if (!cluster) return {};
      const { links, shares } = await linksOf(ctx, cluster);
      const inside = new Set(part.map((r) => r.account));
      const rest = cluster.members
        .filter((a) => !inside.has(a))
        .map((account) => ({ account, ...found.stats.get(account) }))
        .sort((a, b) => (b.peak ?? 0) - (a.peak ?? 0))
        .slice(0, OTHERS);
      const verdicts = await reviewVerdicts(
        sk,
        rest.map((r) => r.account),
      );
      return {
        shares,
        group: {
          accounts: cluster.size,
          high_scores: cluster.risky,
          new_accounts: cluster.fresh,
          most_signups_in_an_hour: cluster.burst,
          shared: links,
          others: rest.map((r) => {
            const verdict = verdicts[r.account];
            return {
              takeover: r.now_risk_ato ?? undefined,
              abuse: r.now_risk_abuse ?? undefined,
              signed_up: r.signup
                ? new Date(r.signup).toISOString()
                : undefined,
              failed_logins: r.failed || undefined,
              shares: shares.get(r.account),
              decided: verdict?.decision,
              suggested: verdict ? undefined : hints[r.account]?.decision,
            };
          }),
        },
      };
    },
  }));
}
