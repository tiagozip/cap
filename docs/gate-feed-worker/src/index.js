import {
  botsFromRadar,
  buildFeed,
  directoryUrl,
  parseDirectory,
  parseRanges,
  RANGE_SOURCES,
} from "../../../gate/feed/build.js";

const RADAR = "https://api.cloudflare.com/client/v4/radar/bots";
const DAY = 864e5;
const BATCH = 250;
const MAX_DIRECTORY = 64 * 1024;
const MAX_RANGES = 2 * 1024 * 1024;

const readCapped = async (res, max) => {
  if (Number(res.headers.get("content-length")) > max) throw new Error("too large");
  const text = await res.text();
  if (text.length > max) throw new Error("too large");
  return text;
};

const radar = async (env, path) => {
  const res = await fetch(`${RADAR}${path}`, {
    headers: { authorization: `Bearer ${env.RADAR_TOKEN}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`radar ${path} ${res.status}`);
  return (await res.json()).result;
};

const stalest = (entries, now, limit) =>
  entries
    .filter(([, v]) => !v || now - v.at > DAY)
    .sort(([, a], [, b]) => (a?.at ?? 0) - (b?.at ?? 0))
    .slice(0, limit)
    .map(([k]) => k);

const refresh = async (env) => {
  const now = Date.now();
  const details = (await env.FEED.get("details", "json")) ?? {};
  const keys = (await env.FEED.get("keys", "json")) ?? {};
  const ranges = (await env.FEED.get("ranges", "json")) ?? {};

  const { bots: listed } = await radar(env, "?limit=5000&format=JSON");
  const slugs = new Set(listed.map((b) => b.slug));
  for (const slug of Object.keys(details)) if (!slugs.has(slug)) delete details[slug];
  const due = stalest(
    [...slugs].map((slug) => [slug, details[slug]]),
    now,
    BATCH,
  );
  await Promise.all(
    due.map(async (slug) => {
      try {
        const { bot } = await radar(env, `/${encodeURIComponent(slug)}?format=JSON`);
        details[slug] = {
          at: now,
          name: bot.name,
          categories: bot.categories,
          signatureAgentUrl: bot.signatureAgentUrl ?? null,
        };
      } catch {
        details[slug] = { ...details[slug], at: now };
      }
    }),
  );

  const bots = botsFromRadar(Object.values(details));
  const origins = new Set(bots.map((b) => b.origin));
  for (const origin of Object.keys(keys)) if (!origins.has(origin)) delete keys[origin];
  const dueKeys = stalest(
    [...origins].map((o) => [o, keys[o]]),
    now,
    BATCH,
  );
  await Promise.all(
    dueKeys.map(async (origin) => {
      try {
        const res = await fetch(directoryUrl(origin), {
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) throw new Error(String(res.status));
        keys[origin] = { at: now, keys: parseDirectory(JSON.parse(await readCapped(res, MAX_DIRECTORY))) };
      } catch {
        keys[origin] = { at: now, keys: keys[origin]?.keys ?? [] };
      }
    }),
  );

  if (!ranges.at || now - ranges.at > DAY / 4) {
    for (const [name, urls] of Object.entries(RANGE_SOURCES)) {
      try {
        const lists = await Promise.all(
          urls.map(async (url) => {
            const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
            if (!res.ok) throw new Error(String(res.status));
            return parseRanges(await readCapped(res, MAX_RANGES));
          }),
        );
        const merged = lists.flat();
        if (merged.length) ranges[name] = merged;
      } catch {}
    }
    ranges.at = now;
  }

  const { at, ...rangeLists } = ranges;
  const feed = buildFeed({
    bots,
    keys: new Map(Object.entries(keys).map(([o, v]) => [o, v.keys])),
    ranges: rangeLists,
  });
  await Promise.all([
    env.FEED.put("details", JSON.stringify(details)),
    env.FEED.put("keys", JSON.stringify(keys)),
    env.FEED.put("ranges", JSON.stringify(ranges)),
    [...slugs].every((slug) => details[slug]) &&
      feed.bots.length > 100 &&
      env.FEED.put("feed", JSON.stringify(feed)),
  ]);
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/gate.json" || request.method !== "GET")
      return new Response("Not found", { status: 404 });
    const cache = caches.default;
    const hit = await cache.match(request);
    if (hit) return hit;
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    if (!(await env.LIMIT.limit({ key: ip })).success)
      return new Response("Too many requests", { status: 429 });
    const body = await env.FEED.get("feed");
    if (!body) return new Response("Not ready", { status: 503 });
    const res = new Response(body, {
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=1800",
        "access-control-allow-origin": "*",
      },
    });
    ctx.waitUntil(cache.put(request, res.clone()));
    return res;
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env));
  },
};
