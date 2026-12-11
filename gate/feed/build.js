export const CATEGORIES = [
  { id: "search", label: "Search engines", radar: ["SEARCH_ENGINE_CRAWLER"] },
  { id: "assistants", label: "AI assistants and agents", radar: ["AI_ASSISTANT"] },
  { id: "previews", label: "Link previews and feed readers", radar: ["PAGE_PREVIEW", "FEED_FETCHER"] },
  { id: "seo", label: "SEO tools", radar: ["SEARCH_ENGINE_OPTIMIZATION"] },
  { id: "monitoring", label: "Monitoring and analytics", radar: ["MONITORING_AND_ANALYTICS"] },
  { id: "security", label: "Security scanners", radar: ["SECURITY"] },
  { id: "research", label: "Research", radar: ["ACADEMIC_RESEARCH"] },
  { id: "commerce", label: "Ads and shopping", radar: ["ADVERTISING_AND_MARKETING", "COMMERCE"] },
  { id: "ai-crawlers", label: "AI training crawlers", radar: ["AI_CRAWLER"] },
  { id: "other", label: "Other", radar: ["OTHER"] },
];

export const EXTRA_BOTS = [
  { name: "AhrefsBot", origin: "https://ahrefs.com", category: "seo" },
  { name: "Naver Yeti", origin: "https://bot.naver.com", category: "search" },
  { name: "DuckDuckBot", origin: "https://bot.duckduckgo.com", category: "search" },
  { name: "Parallel", origin: "https://shapbot.parallel.ai", category: "assistants" },
  { name: "Google-Agent", origin: "https://agent.bot.goog", category: "assistants" },
  { name: "Hark", origin: "https://hark.com", category: "assistants" },
  { name: "Hyperbrowser", origin: "https://api.hyperbrowser.ai", category: "assistants" },
];

export const NOTABLE = [
  "https://bot.duckduckgo.com",
  "https://slurp.bot.yahoo.net",
  "https://bot.naver.com",
  "https://zhanzhang.sogou.com",
  "https://search.lycos.fr",
  "https://you.com",
  "https://chatgpt.com",
  "https://agent.bot.goog",
  "https://muse.ai",
  "https://www.meta.com",
  "https://assistbot.duckduckgo.com",
  "https://crawler.exa.ai",
  "https://api.manus.im",
  "https://www.browserbase.com",
  "https://r.jina.ai",
  "https://ahrefs.com",
  "https://builtwith.com",
  "https://api.wappalyzer.com",
  "https://logos.hunter.io",
  "https://www.klaviyo.com",
  "https://cloudsurf.shopify.io",
  "https://api.link.com",
  "https://creators.spotify.com",
  "https://zia.indeed.com",
  "https://payroll-bot.adp.com",
  "https://crawl.rokt.com",
  "https://context7.com",
  "https://api.apify.com",
  "https://iptc.org",
  "https://explore.ghost.org",
  "https://community.umbraco.com",
];

export const RANGE_SOURCES = {
  google: [
    "https://developers.google.com/static/crawling/ipranges/common-crawlers.json",
    "https://developers.google.com/static/crawling/ipranges/special-crawlers.json",
  ],
  bing: ["https://www.bing.com/toolbox/bingbot.json"],
  apple: ["https://search.developer.apple.com/applebot.json"],
  duckduckgo: ["https://duckduckgo.com/duckduckbot.json"],
  discord: ["https://cdn.discordapp.com/ipranges/discord.json"],
  meta: ["https://www.facebook.com/peering/geofeed"],
  telegram: ["https://core.telegram.org/resources/cidr.txt"],
  iframely: ["https://iframely.com/ips-v4", "https://iframely.com/ips-v6"],
};

const PRIORITY = ["AI_CRAWLER", ...CATEGORIES.flatMap((c) => c.radar).filter((r) => r !== "AI_CRAWLER")];

export const categoryFor = (radarCategories = []) => {
  const pick = PRIORITY.find((r) => radarCategories.includes(r));
  return CATEGORIES.find((c) => c.radar.includes(pick))?.id ?? "other";
};

export const originOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port ? u.origin : null;
  } catch {
    return null;
  }
};

export const directoryUrl = (origin) => `${origin}/.well-known/http-message-signatures-directory`;

export const parseDirectory = (body) =>
  (body?.keys ?? [])
    .filter((k) => k?.kty === "OKP" && k.crv === "Ed25519" && typeof k.x === "string" && k.x.length <= 64)
    .slice(0, 16)
    .map(({ kty, crv, x, kid }) => (typeof kid === "string" && kid.length <= 128 ? { kty, crv, x, kid } : { kty, crv, x }));

const CIDR = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]+)(?:\/\d{1,3})?$/i;

export const wideEnough = (cidr) => {
  const [addr, bits] = cidr.split("/");
  if (bits === undefined) return true;
  return Number(bits) >= (addr.includes(":") ? 19 : 8);
};

export const parseRanges = (text) => {
  const trimmed = text.trim();
  const items = /^[[{]/.test(trimmed)
    ? [JSON.parse(trimmed)].flat().flatMap((d) => d.prefixes ?? d)
    : trimmed.split("\n").map((line) => line.replace(/#.*/, "").split(",")[0].trim());
  return [
    ...new Set(
      items
        .map((p) => (typeof p === "string" ? p : (p.ipv4Prefix ?? p.ipv6Prefix)))
        .filter((p) => typeof p === "string" && CIDR.test(p) && wideEnough(p)),
    ),
  ];
};

const rank = (id) => (id === "ai-crawlers" ? -1 : CATEGORIES.findIndex((c) => c.id === id));

export const botsFromRadar = (details) => {
  const byOrigin = new Map();
  for (const bot of details) {
    const origin = bot?.signatureAgentUrl && originOf(bot.signatureAgentUrl);
    if (!origin) continue;
    const category = categoryFor(bot.categories ?? [bot.category]);
    const seen = byOrigin.get(origin);
    if (!seen) byOrigin.set(origin, { name: bot.name, origin, category });
    else if (rank(category) < rank(seen.category)) seen.category = category;
  }
  for (const extra of EXTRA_BOTS) if (!byOrigin.has(extra.origin)) byOrigin.set(extra.origin, { ...extra });
  return [...byOrigin.values()].sort((a, b) => a.origin.localeCompare(b.origin));
};

export const buildFeed = ({ bots, keys, ranges, updated = new Date().toISOString() }) => ({
  version: 1,
  updated,
  bots: bots
    .map((b) => ({ ...b, keys: keys.get(b.origin) ?? [] }))
    .filter((b) => b.keys.length),
  ranges,
});
