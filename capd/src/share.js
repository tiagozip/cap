import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Elysia, t } from "elysia";
import { db } from "#db";
import { servePage } from "#static";
import { legacyGeoStats, overview } from "./events/analytics.js";
import { getQueries } from "./events/index.js";
import { publicOrigin } from "./oauth.js";
import valkeyRateLimit from "./ratelimit.js";
import { openSecret, sealSecret } from "./secret-box.js";
import { shareImage } from "./share-image.js";
import {
  shareNumber,
  sharePage,
  shareRange,
  shareWords,
} from "./share-page.js";

const chartDurations = [
  "today",
  "yesterday",
  "last7days",
  "last28days",
  "last91days",
  "alltime",
];

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

export async function createShare(
  siteKey,
  { name, expiresIn, indexed = false } = {},
) {
  let token, tokenHash, id;
  do {
    token = randomBytes(24).toString("base64url");
    tokenHash = hashToken(token);
    id = tokenHash.slice(0, 16);
  } while (await db.exists(`share:${id}`));
  const created = Date.now();
  const expires = expiresIn ? created + expiresIn * 1000 : 0;

  await db.sadd(`shares:${siteKey}`, id);
  await db.hmset(`share:${id}`, [
    "siteKey",
    siteKey,
    "tokenHash",
    tokenHash,
    "name",
    name?.trim() || "",
    "created",
    String(created),
    "expires",
    String(expires),
    "indexed",
    indexed ? "1" : "",
    "sealed",
    sealSecret(`share:${id}`, token) ?? "",
  ]);
  if (expires) await db.expire(`share:${id}`, Math.ceil(expiresIn));

  return {
    id,
    token,
    name: name?.trim() || "",
    created,
    expires: expires || null,
    indexed,
  };
}

export async function listShares(siteKey) {
  const ids = await db.smembers(`shares:${siteKey}`);
  const shares = [];
  const stale = [];
  const rows = await Promise.all(
    ids.map((id) =>
      db.hmget(`share:${id}`, [
        "name",
        "created",
        "expires",
        "indexed",
        "sealed",
      ]),
    ),
  );
  for (const [i, id] of ids.entries()) {
    const fields = rows[i];
    if (!fields?.[1]) {
      stale.push(id);
      continue;
    }
    const expires = Number(fields[2]);
    if (expires && expires <= Date.now()) {
      stale.push(id);
      continue;
    }
    shares.push({
      id,
      name: fields[0] || "",
      created: Number(fields[1]),
      expires: expires || null,
      indexed: fields[3] === "1",
      token: openSecret(`share:${id}`, fields[4]),
    });
  }
  if (stale.length) {
    await Promise.all(stale.map((id) => db.srem(`shares:${siteKey}`, id)));
  }
  return shares.sort((a, b) => b.created - a.created);
}

export async function revokeShare(siteKey, id) {
  const owner = await db.hget(`share:${id}`, "siteKey");
  if (owner !== siteKey) return false;
  await db.srem(`shares:${siteKey}`, id);
  await db.del(`share:${id}`);
  return true;
}

export async function deleteSharesForKey(siteKey) {
  const ids = await db.smembers(`shares:${siteKey}`);
  await Promise.all([
    ...ids.map((id) => db.del(`share:${id}`)),
    db.del(`shares:${siteKey}`),
  ]);
}

const resolveShare = async (token) => {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const tokenHash = hashToken(token);
  const id = tokenHash.slice(0, 16);
  const fields = await db.hmget(`share:${id}`, [
    "siteKey",
    "tokenHash",
    "expires",
    "name",
    "indexed",
  ]);
  if (!fields?.[1]) return null;
  const expected = Buffer.from(tokenHash);
  const stored = Buffer.from(fields[1]);
  if (expected.length !== stored.length || !timingSafeEqual(expected, stored))
    return null;
  const expires = Number(fields[2]);
  if (expires && expires <= Date.now()) return null;
  if (!(await db.exists(`key:${fields[0]}`))) return null;
  return {
    siteKey: fields[0],
    name: fields[3]?.trim() || "",
    expires: expires || null,
    indexed: fields[4] === "1",
  };
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const boundsOf = async (siteKey, duration) => {
  const today = Math.floor(Date.now() / DAY) * DAY;
  const days = (n) => ({
    from: today - (n - 1) * DAY,
    to: today + DAY,
    bucket: DAY,
  });
  if (duration === "yesterday")
    return { from: today - DAY, to: today, bucket: HOUR };
  if (duration === "last7days") return days(7);
  if (duration === "last28days") return days(28);
  if (duration === "last91days") return days(91);
  if (duration === "alltime") {
    const now = Date.now();
    const [first, hours] = await Promise.all([
      getQueries().firstEventTs(siteKey),
      getQueries().rollups(siteKey, 0, now),
    ]);
    const earliest = hours.reduce((t, r) => Math.min(t, r.hour), first ?? now);
    return {
      from: Math.floor(earliest / DAY) * DAY,
      to: today + DAY,
      bucket: DAY,
    };
  }
  return {
    from: today,
    to: Math.floor(Date.now() / HOUR) * HOUR + HOUR,
    bucket: HOUR,
  };
};

const shareStats = async (siteKey, duration) => {
  const { from, to, bucket } = await boundsOf(siteKey, duration);
  const o = await overview(siteKey, {
    from,
    to,
    bucket,
    compare: false,
  });
  const counts = (s) => ({
    challenges: s.solved + s.failed + s.blocked,
    verified: s.solved,
    failed: s.failed,
    blocked: s.blocked,
  });
  return {
    stats: counts(o.summary),
    chartData: {
      duration,
      bucketSize: o.range.bucket / 1000,
      data: o.series.map((s) => ({ bucket: s.b / 1000, ...counts(s) })),
    },
  };
};

const shareGeo = async (siteKey, duration) => {
  const { countries, totalCountry, range } = await legacyGeoStats(
    siteKey,
    duration,
  );
  return { countries, totalCountry, range };
};

const cacheTtl = 10_000;
const cacheMax = 500;
const statsCache = new Map();

const cached = (key, run) => {
  const now = Date.now();
  const hit = statsCache.get(key);
  if (hit && hit.expires > now) return hit.value;
  if (statsCache.size >= cacheMax) {
    for (const [k, entry] of statsCache) {
      if (entry.expires <= now) statsCache.delete(k);
    }
    if (statsCache.size >= cacheMax) statsCache.clear();
  }
  const value = run().catch((error) => {
    statsCache.delete(key);
    throw error;
  });
  statsCache.set(key, { value, expires: now + cacheTtl });
  return value;
};

const statsOf = ({ siteKey }, duration) =>
  cached(`stats:${siteKey}:${duration}`, () => shareStats(siteKey, duration));

const publicShare = ({ name, expires }) => ({
  name: name || "Shared stats",
  expires,
});

const notFound = (set) => {
  set.status = 404;
  return { success: false, error: "Share link not found or expired" };
};

export const shareServer = new Elysia({
  prefix: "/share",
  detail: { tags: ["Share"] },
})
  .use(
    valkeyRateLimit({
      duration: 10_000,
      max: 30,
    }),
  )
  .onBeforeHandle(({ set }) => {
    set.headers["x-content-type-options"] = "nosniff";
    set.headers["x-robots-tag"] = "noindex";
  })
  .get(
    "/",
    ({ request, set }) => {
      if (new URL(request.url).pathname.endsWith("/")) {
        set.status = 302;
        set.headers.location = "../share";
        return "";
      }
      return servePage("share.html", set);
    },
    { detail: { hide: true } },
  )
  .get(
    "/view/:token",
    async ({ params, query, request, set }) => {
      const { pathname, search } = new URL(request.url);
      const base = pathname.endsWith("/") ? "../../../" : "../../";
      const share = await resolveShare(params.token);
      if (!share) {
        set.status = 404;
        const title = "This link doesn't work";
        return sharePage(set, {
          base,
          title: `${title} – Cap`,
          meta: {
            "og:title": title,
            "og:description": "The share link was revoked or has expired.",
          },
          data: { gone: true },
        });
      }
      if (share.indexed) delete set.headers["x-robots-tag"];
      const range = shareRange(query.range);
      const stats = await statsOf(share, range).catch(() => null);
      const words = stats && shareWords(stats, range);
      const { name } = publicShare(share);
      const title =
        [share.name, words?.title].filter(Boolean).join(" – ") || name;
      const at = `${publicOrigin(request)}${pathname.replace(/\/$/, "")}`;
      const image = words?.number && `${at}/image.png?range=${range}`;
      return sharePage(set, {
        base,
        title: `${name} – Cap stats`,
        indexed: share.indexed,
        meta: {
          description: words?.description,
          "og:type": "website",
          "og:site_name": "Cap",
          "og:url": `${at}${search}`,
          "og:title": title,
          "og:description": words?.description,
          "og:image": image,
          "og:image:width": image && "1200",
          "og:image:height": image && "630",
          "og:image:alt": image && words.description,
          "twitter:card": image ? "summary_large_image" : "summary",
        },
        data: stats && { ...publicShare(share), ...stats, range },
      });
    },
    { detail: { hide: true } },
  )
  .get(
    "/view/:token/image.png",
    async ({ params, query, set }) => {
      const share = await resolveShare(params.token);
      if (!share) return notFound(set);
      if (share.indexed) delete set.headers["x-robots-tag"];
      const range = shareRange(query.range);
      const stats = await statsOf(share, range);
      const { number, text } = shareWords(stats, range);
      if (!number) return notFound(set);
      const image = await cached(
        `image:${share.siteKey}:${range}:${share.name}`,
        async () =>
          shareImage({
            name: share.name,
            number: shareNumber(number),
            text,
            series: stats.chartData.data.map((d) => ({
              passed: d.verified,
              stopped: d.failed + d.blocked,
            })),
          }),
      );
      return new Response(image, {
        headers: {
          "content-type": "image/png",
          "cache-control": "private, max-age=300",
        },
      });
    },
    { detail: { hide: true } },
  )
  .get(
    "/:token",
    async ({ params, query, set }) => {
      const share = await resolveShare(params.token);
      if (!share) return notFound(set);
      const duration = query.chartDuration || "today";
      return {
        ...publicShare(share),
        ...(await statsOf(share, duration)),
      };
    },
    {
      params: t.Object({ token: t.String() }),
      query: t.Object({
        chartDuration: t.Optional(
          t.Union(chartDurations.map((d) => t.Literal(d))),
        ),
      }),
    },
  )
  .get(
    "/:token/geo-stats",
    async ({ params, query, set }) => {
      const share = await resolveShare(params.token);
      if (!share) return notFound(set);
      const duration = query.chartDuration;
      return cached(`geo:${share.siteKey}:${duration ?? "alltime"}`, () =>
        shareGeo(share.siteKey, duration),
      );
    },
    {
      params: t.Object({ token: t.String() }),
      query: t.Object({
        chartDuration: t.Optional(
          t.Union(chartDurations.map((d) => t.Literal(d))),
        ),
      }),
    },
  );
