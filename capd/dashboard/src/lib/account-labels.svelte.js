import { api } from "./api.js";

export const accountLabels = $state({});
export const accountPeople = $state({});

export function rememberPeople(rows) {
  for (const r of rows ?? []) {
    const h = r?.account?.slice(0, 16);
    if (!h || !(r.label || r.name || r.avatar)) continue;
    const known = accountPeople[h];
    const next = {
      label: r.label ?? known?.label ?? null,
      name: r.name ?? known?.name ?? null,
      avatar: r.avatar ?? known?.avatar ?? null,
    };
    if (
      known?.label === next.label &&
      known?.name === next.name &&
      known?.avatar === next.avatar
    )
      continue;
    accountPeople[h] = next;
    accountLabels[h] = next.name || next.label;
  }
}

const asked = new Set();
const queues = new Map();
let timer = null;

const flush = async () => {
  timer = null;
  const jobs = [...queues].flatMap(([siteKey, q]) => {
    const batch = q.splice(0, 200);
    return batch.length ? [[siteKey, batch]] : [];
  });
  for (const [siteKey, q] of queues) if (!q.length) queues.delete(siteKey);
  await Promise.all(
    jobs.map(async ([siteKey, batch]) => {
      const res = await api(
        "GET",
        `/keys/${siteKey}/accounts/labels?profile=1&h=${batch.join(",")}`,
      );
      if (!res || res.error) {
        for (const h of batch) asked.delete(`${siteKey}:${h}`);
        return;
      }
      rememberPeople(
        Object.entries(res).map(([account, p]) =>
          typeof p === "string" ? { account, label: p } : { account, ...p },
        ),
      );
    }),
  );
  if (queues.size && !timer) timer = setTimeout(flush, 30);
};

export function wantLabels(siteKey, hashes) {
  for (const h of hashes) {
    if (!h || asked.has(`${siteKey}:${h}`)) continue;
    asked.add(`${siteKey}:${h}`);
    if (!queues.has(siteKey)) queues.set(siteKey, []);
    queues.get(siteKey).push(h);
  }
  if (queues.size && !timer) timer = setTimeout(flush, 30);
}
