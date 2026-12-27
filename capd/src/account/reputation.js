import { isIP } from "node:net";
import { db } from "#db";
import { isPrivateAddress, unmapIpv4 } from "../policy/address.js";

const HOUR = 3_600_000;
const TTL = 3 * 3600;
const EXACT_MAX = 16;
const LOOKUP_MS = 50;

const LIMITS = {
  ip: { failures: 5, ratio: 0.6, step: 0.25 },
  range: { failures: 15, ratio: 0.7, step: 0.1 },
  asn: { failures: 50, ratio: 0.8, step: 0.02 },
};

const KIND_FACTORS = { tor: 2, datacenter: 1.5, proxy: 1.25 };

const REMEMBER_MS = 15 * 60_000;
const REMEMBER_MAX = 50_000;
const remembered = new Map();
let warnedAt = 0;

const expandV6 = (ip) => {
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = ip.includes("::") ? 8 - left.length - right.length : 0;
  return [...left, ...Array(fill).fill("0"), ...right].map((h) =>
    h.padStart(4, "0"),
  );
};

export function networksOf(ctx) {
  const ip = ctx?.ip ? unmapIpv4(String(ctx.ip).trim()) : "";
  const family = isIP(ip);
  const out = [];
  if (family && isPrivateAddress(ip)) return out;
  if (family === 4) {
    out.push(["ip", ip], ["range", ip.split(".").slice(0, 3).join(".")]);
  } else if (family === 6) {
    const parts = expandV6(ip.toLowerCase());
    out.push(
      ["ip", parts.slice(0, 4).join(":")],
      ["range", parts.slice(0, 3).join(":")],
    );
  }
  if (Number(ctx?.asn) > 0) out.push(["asn", String(ctx.asn)]);
  return out;
}

const key = (sk, kind, value, hour) => `rep:${sk}:${kind}:${value}:${hour}`;
const unknownKey = (sk, kind, value, hour) =>
  `repu:${sk}:${kind}:${value}:${hour}`;
const successKey = (sk, kind, value, hour) =>
  `reps:${sk}:${kind}:${value}:${hour}`;

const isFirst = async (k, s, account) => {
  const id = Buffer.from(account.slice(0, 16), "hex").toString("base64url");
  const [seen, attempts] = await db.send("HMGET", [k, id, "a"]);
  if (seen != null) return false;
  if ((Number(attempts) || 0) < EXACT_MAX)
    return Number(await db.send("HSETNX", [k, id, ""])) === 1;
  const [added] = await Promise.all([
    db.send("PFADD", [s, account]),
    db.send("EXPIRE", [s, String(TTL)]),
  ]);
  return Number(added) === 1;
};

export async function noteNetworkOutcome(
  sk,
  ctx,
  failed,
  now = Date.now(),
  { unknown = null, account = null } = {},
) {
  const hour = Math.floor(now / HOUR);
  await Promise.all(
    networksOf(ctx).flatMap(([kind, value]) => {
      const k = key(sk, kind, value, hour);
      const u = unknownKey(sk, kind, value, hour);
      const s = successKey(sk, kind, value, hour);
      return [
        failed || !account
          ? db.send("HINCRBY", [k, "a", "1"])
          : isFirst(k, s, account).then(
              (first) => first && db.send("HINCRBY", [k, "a", "1"]),
            ),
        failed && db.send("HINCRBY", [k, "f", "1"]),
        db.send("EXPIRE", [k, String(TTL)]),
        failed && unknown && db.send("PFADD", [u, unknown]),
        failed && unknown && db.send("EXPIRE", [u, String(TTL)]),
      ];
    }),
  );
}

const sliding = (cur, prev, now) => {
  const elapsed = (now % HOUR) / HOUR;
  return (Number(cur) || 0) + (Number(prev) || 0) * (1 - elapsed);
};

export async function networkStats(
  sk,
  ctx,
  now = Date.now(),
  { unknown = true } = {},
) {
  const hour = Math.floor(now / HOUR);
  const nets = networksOf(ctx);
  const read = async (kind, value, at) => {
    const row = await db.send("HMGET", [key(sk, kind, value, at), "a", "f"]);
    const seen =
      unknown && Number(row?.[1]) > 0
        ? await db.send("PFCOUNT", [unknownKey(sk, kind, value, at)])
        : 0;
    return [row, seen];
  };
  const rows = await Promise.all(
    nets.map(([kind, value]) =>
      Promise.all([read(kind, value, hour), read(kind, value, hour - 1)]),
    ),
  );
  return Object.fromEntries(
    nets.map(([kind], i) => {
      const [[cur, unow], [prev, uprev]] = rows[i];
      return [
        kind,
        {
          attempts: sliding(cur?.[0], prev?.[0], now),
          failures: sliding(cur?.[1], prev?.[1], now),
          unknown: sliding(unow, uprev, now),
        },
      ];
    }),
  );
}

export function networkFactor(stats, kinds = [], maxFactor = 4) {
  const reasons = [];
  let factor = 1;
  const raise = (value, reason) => {
    if (value <= 1) return;
    reasons.push(reason);
    factor = Math.max(factor, value);
  };
  for (const [kind, limit] of Object.entries(LIMITS)) {
    const s = stats[kind];
    if (!s || s.failures < limit.failures) continue;
    if (s.failures / Math.max(1, s.attempts) < limit.ratio) continue;
    raise(
      1 + (s.failures - limit.failures + 1) * limit.step,
      `${kind}_failures`,
    );
  }
  for (const kind of kinds)
    if (KIND_FACTORS[kind]) raise(KIND_FACTORS[kind], kind);
  return {
    factor: Math.round(Math.min(maxFactor, factor) * 10) / 10,
    reasons,
  };
}

function remember(sk, ctx, stats, at) {
  for (const k of remembered.keys()) {
    if (remembered.size <= REMEMBER_MAX) break;
    remembered.delete(k);
  }
  for (const [kind, value] of networksOf(ctx)) {
    const k = `${sk}:${kind}:${value}`;
    remembered.delete(k);
    if (networkFactor({ [kind]: stats[kind] }).factor > 1)
      remembered.set(k, { stats: stats[kind], at });
  }
}

function recall(sk, ctx, at) {
  const stats = {};
  for (const [kind, value] of networksOf(ctx)) {
    const hit = remembered.get(`${sk}:${kind}:${value}`);
    if (hit && at - hit.at < REMEMBER_MS) stats[kind] = hit.stats;
  }
  return stats;
}

export async function networkPressure(sk, ctx, kinds, maxFactor, now) {
  const at = now ?? Date.now();
  let timer;
  const stats = await Promise.race([
    networkStats(sk, ctx, at, { unknown: false }).catch(() => null),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), LOOKUP_MS);
    }),
  ]);
  clearTimeout(timer);
  if (!stats) {
    if (at - warnedAt > 60_000) {
      warnedAt = at;
      console.warn(
        `[cap] network reputation lookup took over ${LOOKUP_MS} ms, using the last known values`,
      );
    }
    return {
      ...networkFactor(recall(sk, ctx, at), kinds, maxFactor),
      skipped: true,
    };
  }
  remember(sk, ctx, stats, at);
  return networkFactor(stats, kinds, maxFactor);
}
