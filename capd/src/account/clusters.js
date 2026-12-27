import { randomBytes } from "node:crypto";
import { db } from "#db";
import { defer, every, later, runtime } from "#platform";
import { reportError } from "../error-reports.js";
import { resolveRange } from "../events/analytics.js";
import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import { ipKinds } from "../ipintel.js";
import { blockState } from "./blocking.js";
import { canonicalEmail } from "./identity.js";
import { labels } from "./profiles.js";
import { keysOf, projectSettings, scopeOf } from "./scope.js";
import { ringKey } from "./store.js";

const HOUR = 3_600_000;

export const CLUSTER_CAPS = {
  device: 100,
  ip: 40,
  infra: 1_000,
  edges: 60_000,
  accounts: 20_000,
  window: 6 * HOUR,
};

const MAX_MEMBERS = 3_000;
const LABEL_CHUNK = 500;
const BURST_GAP = 30 * 60_000;
const BURST_MIN = 3;
const BURST_WINDOW = HOUR;
const RISKY = 70;
export const RING_SIZE = 5;
export const RING_SCORE = 50;
const RING_TTL = 3_600;
const SWEEP_MS = 15 * 60_000;
const SWEEP_LOCK = "clusters:sweep:lock";
const SWEEP_AT = "clusters:sweep:at";
const SWEEP_LOCK_SECONDS = 600;
const CACHE_MS = 60_000;
const MAX_CLUSTER = 200;
const MERGE_OVERLAP = 0.5;
const RING_OVERLAP = 0.8;
const PAIR_SPREAD = 24;
const WEIGHT = { email: 4, device: 3, pattern: 2, ip: 1 };
const CACHE_MAX = 24;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SORTS = {
  risk: (a, b) => b.score - a.score || b.size - a.size,
  size: (a, b) => b.size - a.size || b.score - a.score,
  recent: (a, b) => b.formed - a.formed || b.score - a.score,
};
const computed = new Map();

const scoresOf = (m) => ({
  ato: m?.now_risk_ato ?? null,
  abuse: m?.now_risk_abuse ?? null,
  bot: m?.now_score ?? null,
});

async function labelsFor(sk, accounts) {
  const chunks = [];
  for (let i = 0; i < accounts.length; i += LABEL_CHUNK)
    chunks.push(accounts.slice(i, i + LABEL_CHUNK));
  return Object.assign(
    {},
    ...(await Promise.all(chunks.map((c) => labels(sk, c)))),
  );
}

async function build(sk, ctx) {
  const started = performance.now();
  const pq = profileQueries(getStore());
  const raw = await pq.clusterEdges(ctx, CLUSTER_CAPS);
  const nodes = new Map();
  const member = (key, kind, value, account, r) => {
    let nd = nodes.get(key);
    if (!nd) {
      nd = { kind, value, members: new Map() };
      nodes.set(key, nd);
    }
    const e = nd.members.get(account);
    const shared = r.b == null ? 0 : 1;
    if (!e) {
      nd.members.set(account, {
        n: r.n ?? 0,
        first: r.first ?? 0,
        last: r.last ?? 0,
        windows: shared,
      });
      return;
    }
    e.n += r.n ?? 0;
    e.first = Math.min(e.first, r.first ?? e.first);
    e.last = Math.max(e.last, r.last ?? e.last);
    e.windows += shared;
  };
  const skippedDevices = new Set();
  const skippedIps = new Set();
  const infraIps = new Set();
  for (const r of raw.devices) {
    if (r.u > CLUSTER_CAPS.device) {
      skippedDevices.add(r.v);
      continue;
    }
    member(`d:${r.v}`, "device", r.v, r.account, r);
  }
  for (const r of raw.ips) {
    const allowed =
      r.u <= CLUSTER_CAPS.ip || (r.bx === 1 && r.u <= CLUSTER_CAPS.infra);
    if (!allowed) {
      skippedIps.add(r.v);
      continue;
    }
    if (r.x === 1) infraIps.add(r.v);
    member(`i:${r.v}`, "ip", r.v, r.account, r);
  }
  const names = await labelsFor(
    sk,
    raw.accounts.map((a) => a.account),
  );
  const canon = new Map();
  for (const a of raw.accounts) {
    const label = names[a.account]?.trim().toLowerCase();
    if (!label || !EMAIL.test(label)) continue;
    const c = canonicalEmail(label);
    if (c) canon.set(a.account, c);
  }
  const seen = new Set();
  const aliased = new Set();
  for (const c of canon.values()) (seen.has(c) ? aliased : seen).add(c);
  for (const [account, c] of canon)
    if (aliased.has(c)) member(`e:${c}`, "email", c, account, {});
  const stems = new Map();
  for (const a of raw.accounts) {
    const c = canon.get(a.account);
    if (!c || !a.signup) continue;
    const [local, domain] = c.split("@");
    const stem = local.replace(/[0-9]+/g, "").replace(/[._-]+$/, "");
    if (stem === local || stem.length < 3) continue;
    const key = `${stem}*@${domain}`;
    const item = { account: a.account, local, at: a.signup };
    const list = stems.get(key);
    if (list) list.push(item);
    else stems.set(key, [item]);
  }
  for (const [pattern, list] of stems) {
    if (list.length < BURST_MIN) continue;
    list.sort((x, y) => x.at - y.at);
    let run = [list[0]];
    const flush = () => {
      if (run.length >= BURST_MIN && new Set(run.map((r) => r.local)).size >= 2)
        for (const r of run)
          member(`p:${pattern}:${run[0].at}`, "pattern", pattern, r.account, {
            first: r.at,
            last: r.at,
          });
    };
    for (const item of list.slice(1)) {
      if (item.at - run.at(-1).at <= BURST_GAP) run.push(item);
      else {
        flush();
        run = [item];
      }
    }
    flush();
  }
  const strong = new Set();
  for (const nd of nodes.values())
    if (nd.kind !== "ip" && nd.members.size >= 2)
      for (const a of nd.members.keys()) strong.add(a);
  for (const nd of nodes.values())
    if (nd.kind === "ip")
      for (const [a, e] of nd.members)
        if (e.windows < 2 && !strong.has(a)) nd.members.delete(a);
  const live = [...nodes.values()].filter((nd) => nd.members.size >= 2);
  const parent = Int32Array.from(live, (_, i) => i);
  const size = new Int32Array(live.length);
  const find = (i) => {
    let x = i;
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const touched = new Map();
  for (const [i, nd] of live.entries())
    for (const a of nd.members.keys()) {
      const list = touched.get(a);
      if (list) list.push(i);
      else touched.set(a, [i]);
    }
  const primary = new Map();
  for (const [a, list] of touched) {
    let best = list[0];
    for (const i of list) {
      const x = live[i];
      const y = live[best];
      if (
        WEIGHT[x.kind] > WEIGHT[y.kind] ||
        (WEIGHT[x.kind] === WEIGHT[y.kind] && x.members.size > y.members.size)
      )
        best = i;
    }
    primary.set(a, best);
    size[best]++;
  }
  const shared = new Map();
  for (const list of touched.values()) {
    const top = list.slice(0, PAIR_SPREAD);
    for (let x = 0; x < top.length; x++)
      for (let y = x + 1; y < top.length; y++) {
        const id = top[x] * live.length + top[y];
        shared.set(id, (shared.get(id) ?? 0) + 1);
      }
  }
  const merges = [];
  for (const [id, inter] of shared) {
    if (inter < 2) continue;
    const i = Math.floor(id / live.length);
    const j = id % live.length;
    const overlap =
      inter / Math.min(live[i].members.size, live[j].members.size);
    if (overlap >= MERGE_OVERLAP) merges.push([overlap, i, j]);
  }
  merges.sort((x, y) => y[0] - x[0]);
  for (const [overlap, i, j] of merges) {
    const a = find(i);
    const b = find(j);
    if (a === b) continue;
    if (size[a] + size[b] > MAX_CLUSTER && overlap < RING_OVERLAP) continue;
    parent[b] = a;
    size[a] += size[b];
  }
  const groups = new Map();
  for (const [a, i] of primary) {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(a);
    else groups.set(root, [a]);
  }
  const all = [...groups.entries()]
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);
  const kept = [];
  let budget = MAX_MEMBERS;
  for (const g of all) {
    if (g[1].length > budget) continue;
    budget -= g[1].length;
    kept.push(g);
  }
  const members = kept.flatMap(([, list]) => list);
  const asked = new Set(raw.accounts.map((a) => a.account));
  const [rows, extra] = await Promise.all([
    pq.clusterMembers(ctx, members),
    labelsFor(
      sk,
      members.filter((m) => !asked.has(m)),
    ),
  ]);
  const stats = new Map(rows.map((m) => [m.v, m]));
  Object.assign(names, extra);
  const linked = new Map(kept.map(([root]) => [root, new Map()]));
  for (const [i, nd] of live.entries()) {
    const root = find(i);
    const own = linked.get(root);
    if (!own) continue;
    for (const [account, e] of nd.members) {
      if (find(primary.get(account)) !== root) continue;
      const id = `${account}|${nd.kind}|${nd.value}`;
      const hit = own.get(id);
      if (hit) {
        hit.n += e.n;
        hit.first = Math.min(hit.first, e.first);
        hit.last = Math.max(hit.last, e.last);
      } else
        own.set(id, {
          account,
          kind: nd.kind,
          value: nd.value,
          n: e.n,
          first: e.first,
          last: e.last,
        });
    }
  }
  const clusters = kept.map(([root, list]) => {
    const own = [...linked.get(root).values()];
    const values = (kind) =>
      new Set(own.filter((e) => e.kind === kind).map((e) => e.value));
    const devices = values("device");
    const ips = values("ip");
    const emails = values("email");
    const patterns = values("pattern");
    const rows = list.map((a) => stats.get(a) ?? {});
    const risky = rows.filter((m) => (m.peak ?? 0) >= RISKY).length;
    const fresh = rows.filter((m) => m.ever && m.ever >= ctx.from).length;
    const signups = rows
      .map((m) => m.signup)
      .filter(Boolean)
      .sort((x, y) => x - y);
    let burst = 0;
    let lo = 0;
    for (let hi = 0; hi < signups.length; hi++) {
      while (signups[hi] - signups[lo] > BURST_WINDOW) lo++;
      burst = Math.max(burst, hi - lo + 1);
    }
    const infra = [...ips].filter((ip) => infraIps.has(ip)).length;
    const size = list.length;
    const share = {
      risky: risky / size,
      fresh: fresh / size,
      burst: burst >= BURST_MIN ? burst / size : 0,
      infra: ips.size ? infra / ips.size : 0,
    };
    const score = Math.round(
      100 *
        (0.2 * Math.min(1, Math.log2(size) / Math.log2(50)) +
          0.3 * share.risky +
          0.2 * share.fresh +
          0.15 * share.burst +
          0.15 * share.infra),
    );
    const firsts = rows.map((m) => m.signup || m.first).filter(Boolean);
    return {
      id: [...list].sort()[0],
      size,
      devices: devices.size,
      ips: ips.size,
      links: {
        device: devices.size,
        ip: ips.size,
        email: emails.size,
        pattern: patterns.size,
      },
      score,
      risky,
      fresh,
      signups: signups.length,
      burst,
      infra,
      formed: firsts.length ? Math.min(...firsts) : null,
      last: Math.max(0, ...rows.map((m) => m.last ?? 0)) || null,
      ring: size >= RING_SIZE && score >= RING_SCORE,
      sample: [...list]
        .sort(
          (x, y) =>
            (stats.get(y)?.peak ?? 0) - (stats.get(x)?.peak ?? 0) ||
            x.localeCompare(y),
        )
        .slice(0, 3)
        .map((a) => ({ account: a, label: names[a] ?? null })),
      members: list,
      edges: own,
    };
  });
  const byAccount = new Map();
  for (const [i, c] of clusters.entries())
    for (const a of c.members) byAccount.set(a, i);
  if (ctx.mark !== false && ctx.to >= Date.now() - HOUR) {
    const marks = clusters
      .filter((c) => c.ring)
      .flatMap((c) => c.members.map((a) => [a, c.id]));
    for (let i = 0; i < marks.length; i += LABEL_CHUNK)
      await Promise.all(
        marks
          .slice(i, i + LABEL_CHUNK)
          .map(([a, id]) =>
            db.send("SET", [ringKey(sk, a), id, "EX", String(RING_TTL)]),
          ),
      );
  }
  return {
    clusters,
    byAccount,
    stats,
    names,
    infraIps,
    skipped: { devices: skippedDevices.size, ips: skippedIps.size },
    capped:
      raw.devices.length >= CLUSTER_CAPS.edges ||
      raw.ips.length >= CLUSTER_CAPS.edges ||
      raw.accounts.length >= CLUSTER_CAPS.accounts,
    truncated: all.length - kept.length,
    took: Math.round(performance.now() - started),
  };
}

export async function computeClusters(sk, ctx) {
  const id = `${sk}:${ctx.from}:${ctx.to >= Date.now() ? "now" : ctx.to}:${ctx.mark !== false}`;
  const hit = computed.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = build(sk, ctx);
  const entry = { at: Date.now(), result };
  const drop = () => {
    if (computed.get(id) === entry) computed.delete(id);
  };
  computed.set(id, entry);
  result.then(() => {
    if (runtime === "bun") later(drop, CACHE_MS);
  }, drop);
  if (computed.size > CACHE_MAX) computed.delete(computed.keys().next().value);
  return result;
}

const summary = ({ members, edges, ...rest }, blocks) => ({
  ...rest,
  block: members.every((a) => blocks[`account:${a}`]?.action === "block")
    ? blocks[`account:${members[0]}`]
    : null,
});

export async function listClusters(
  sk,
  ctx,
  { sort = "risk", limit = 50, offset = 0, min = 2 } = {},
) {
  const r = await computeClusters(sk, ctx);
  const rows = r.clusters
    .filter((c) => c.size >= min)
    .sort(SORTS[sort] ?? SORTS.risk);
  const page = rows.slice(offset, offset + limit);
  const lead = await blockState(
    sk,
    page.map((c) => `account:${c.members[0]}`),
  );
  const blocks = await blockState(
    sk,
    page
      .filter((c) => lead[`account:${c.members[0]}`]?.action === "block")
      .flatMap((c) => c.members.map((a) => `account:${a}`)),
  );
  return {
    total: rows.length,
    rings: rows.filter((c) => c.ring).length,
    accounts: rows.reduce((n, c) => n + c.size, 0),
    rows: page.map((c) => summary(c, blocks)),
    skipped: r.skipped,
    capped: r.capped,
    truncated: r.truncated,
    took: r.took,
    caps: {
      device: CLUSTER_CAPS.device,
      ip: CLUSTER_CAPS.ip,
      infra: CLUSTER_CAPS.infra,
      window: CLUSTER_CAPS.window,
      members: MAX_MEMBERS,
    },
  };
}

export async function clusterDetail(sk, ctx, account) {
  const r = await computeClusters(sk, ctx);
  const i = r.byAccount.get(
    String(account ?? "")
      .toLowerCase()
      .slice(0, 16),
  );
  if (i === undefined) return null;
  const c = r.clusters[i];
  const fps = [
    ...new Set(c.edges.filter((e) => e.kind === "device").map((e) => e.value)),
  ];
  const ips = [
    ...new Set(c.edges.filter((e) => e.kind === "ip").map((e) => e.value)),
  ];
  const pq = profileQueries(getStore());
  const [nodes, timeline, blocks] = await Promise.all([
    pq.clusterNodes(ctx, fps, ips),
    pq.clusterTimeline(ctx, c.members, ctx.bucket ?? HOUR),
    blockState(sk, [
      ...c.members.map((a) => `account:${a}`),
      ...fps.map((fp) => `visitor:${fp}`),
      ...ips.map((ip) => `ip:${ip}`),
    ]),
  ]);
  const tally = (kind, key) => {
    const out = new Map();
    for (const e of c.edges)
      if (e.kind === kind) {
        const k = e[key];
        out.set(k, (out.get(k) ?? 0) + 1);
      }
    return out;
  };
  const accountsOn = {
    device: tally("device", "value"),
    ip: tally("ip", "value"),
  };
  const perAccount = {
    device: tally("device", "account"),
    ip: tally("ip", "account"),
    email: tally("email", "account"),
    pattern: tally("pattern", "account"),
  };
  const deviceRows = new Map(nodes.devices.map((d) => [d.v, d]));
  const ipRows = new Map(nodes.ips.map((x) => [x.v, x]));
  const emailGroups = new Map();
  for (const e of c.edges)
    if (e.kind === "email" || e.kind === "pattern") {
      const id = `${e.kind}|${e.value}`;
      const g = emailGroups.get(id) ?? {
        kind: e.kind,
        value: e.value,
        accounts: 0,
      };
      g.accounts++;
      emailGroups.set(id, g);
    }
  return {
    ...summary(c, blocks),
    range: { from: ctx.from, to: ctx.to, bucket: ctx.bucket ?? HOUR },
    nodes: {
      users: c.members
        .map((a) => {
          const m = r.stats.get(a) ?? {};
          return {
            account: a,
            label: r.names[a] ?? null,
            scores: scoresOf(m),
            peak: m.peak ?? 0,
            first: m.first || null,
            last: m.last || null,
            signup: m.signup || null,
            new: !!m.ever && m.ever >= ctx.from,
            events: m.n ?? 0,
            challenged: m.challenged ?? 0,
            blocked: m.blocked ?? 0,
            failed: m.failed ?? 0,
            devices: perAccount.device.get(a) ?? 0,
            ips: perAccount.ip.get(a) ?? 0,
            emails:
              (perAccount.email.get(a) ?? 0) + (perAccount.pattern.get(a) ?? 0),
            block: blocks[`account:${a}`] ?? null,
          };
        })
        .sort((x, y) => y.peak - x.peak || (y.last ?? 0) - (x.last ?? 0)),
      devices: fps
        .map((fp) => {
          const d = deviceRows.get(fp) ?? {};
          return {
            fp,
            browser: d.browser || null,
            os: d.os || null,
            platform: d.platform || null,
            accounts: accountsOn.device.get(fp) ?? 0,
            events: d.n ?? 0,
            last: d.last || null,
            block: blocks[`visitor:${fp}`] ?? null,
          };
        })
        .sort((x, y) => y.accounts - x.accounts),
      ips: ips
        .map((ip) => {
          const x = ipRows.get(ip) ?? {};
          return {
            ip,
            asn: x.asn || null,
            org: x.org || null,
            country: x.country || null,
            city: x.city || null,
            kinds: ipKinds({ ip, asn: x.asn, asn_org: x.org }),
            hosting: r.infraIps.has(ip),
            accounts: accountsOn.ip.get(ip) ?? 0,
            events: x.n ?? 0,
            last: x.last || null,
            block: blocks[`ip:${ip}`] ?? null,
          };
        })
        .sort((x, y) => y.accounts - x.accounts),
      emails: [...emailGroups.values()].sort((x, y) => y.accounts - x.accounts),
    },
    edges: c.edges.map(({ account, kind, value, n, first, last }) => ({
      account,
      kind,
      value,
      n,
      first: first || null,
      last: last || null,
    })),
    timeline,
  };
}

export async function sweepClusters() {
  if (!profileQueries(getStore())) return 0;
  if (Date.now() - (Number(await db.get(SWEEP_AT)) || 0) < SWEEP_MS) return 0;
  const token = randomBytes(8).toString("hex");
  const got = await db.send("SET", [
    SWEEP_LOCK,
    token,
    "NX",
    "EX",
    String(SWEEP_LOCK_SECONDS),
  ]);
  if (got !== "OK") return 0;
  let ran = 0;
  try {
    const siteKeys = (await db.smembers("keys")) ?? [];
    const projects = new Set(await Promise.all(siteKeys.map(scopeOf)));
    for (const sk of projects) {
      if (!(await projectSettings(sk)).enabled) continue;
      const r = resolveRange({ range: "7d" });
      try {
        await computeClusters(sk, {
          siteKey: await keysOf(sk),
          from: r.from,
          to: r.to,
          bucket: r.bucket,
        });
        ran++;
      } catch (e) {
        console.error(`[cap] couldn't compute clusters for ${sk}:`, e);
        reportError(e, "clusters");
      }
    }
    await db.set(SWEEP_AT, String(Date.now()));
  } finally {
    if ((await db.get(SWEEP_LOCK).catch(() => null)) === token)
      await db.del(SWEEP_LOCK).catch(() => {});
  }
  return ran;
}

export function startClusterSweep() {
  if (runtime !== "bun") return;
  later(() => defer(sweepClusters().catch(() => {})), 90_000);
  every(() => sweepClusters().catch(() => {}), 60_000);
}
