import { botId } from "../../../capd/src/policy/bots.js";
import { SIGNED_AGENTS } from "../../../capd/src/policy/signals.js";
import { cityFor, zoneFor } from "./cities.js";
import { holds, pathsFor, SCORE_CLASSES } from "./outcomes.js";

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
export const EPOCH_MIN = Date.UTC(2025, 0, 1) / MIN;
export const MAX_SPAN = 40_000;

const mix = (v) => {
  let x = Math.imul(v ^ (v >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
};
export const h2 = (a, b) => mix(mix(a ^ 0x9e3779b9) ^ b);
export const h3 = (a, b, c) => mix(h2(a, b) ^ c);
export const h4 = (a, b, c, d) => mix(h3(a, b, c) ^ d);
export const unit = (h) => h / 4294967296;

export const prng = (seed) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const feistel = (l, r, k) => {
  const a = (l ^ mix(r ^ k)) >>> 0;
  const b = (r ^ mix(a ^ (k + 0x2c1b3c6d))) >>> 0;
  return [(a ^ mix(b ^ (k + 0x7a3d9e45))) >>> 0, b];
};
const unfeistel = (l, r, k) => {
  const a = (l ^ mix(r ^ (k + 0x7a3d9e45))) >>> 0;
  const b = (r ^ mix(a ^ (k + 0x2c1b3c6d))) >>> 0;
  return [(a ^ mix(b ^ k)) >>> 0, b];
};
const hex8 = (n) => n.toString(16).padStart(8, "0");
const TOKEN_KEY = 0x51ed27f3;
const FP_KEY = 0x1b873593;
const TOKEN_CHECK = 0xa7c;

export const encodeVisit = (k, m, j, s) => {
  const [l, r] = feistel(
    ((m - EPOCH_MIN) | (k << 22)) >>> 0,
    (j | (s << 13) | (TOKEN_CHECK << 20)) >>> 0,
    TOKEN_KEY,
  );
  return hex8(l) + hex8(r);
};

export const decodeVisit = (token) => {
  if (!/^[0-9a-f]{16}$/.test(token ?? "")) return null;
  const [l, r] = unfeistel(
    Number.parseInt(token.slice(0, 8), 16),
    Number.parseInt(token.slice(8), 16),
    TOKEN_KEY,
  );
  if (r >>> 20 !== TOKEN_CHECK || l >>> 25) return null;
  return {
    k: l >>> 22,
    m: (l & 0x3fffff) + EPOCH_MIN,
    j: r & 0x1fff,
    s: (r >>> 13) & 0x7f,
  };
};

export const encodeEventId = (ts, token, e) =>
  `${ts.toString(16).padStart(12, "0")}7${(e | (h2(ts | 0, e) & 0xff0))
    .toString(16)
    .padStart(3, "0")}${token}`;

export const decodeEventId = (id) => {
  if (!/^[0-9a-f]{32}$/.test(id ?? "")) return null;
  const visit = decodeVisit(id.slice(16));
  if (!visit) return null;
  return {
    ...visit,
    ts: Number.parseInt(id.slice(0, 12), 16),
    e: Number.parseInt(id.slice(13, 16), 16) & 0xf,
  };
};

export const encodeFp = (k, c, idx) => {
  const [l, r] = feistel(
    (idx | (c << 16) | (k << 26)) >>> 0,
    0x6a09e667 ^ k,
    FP_KEY,
  );
  return hex8(l) + hex8(r);
};

export const decodeFp = (fp) => {
  if (!/^[0-9a-f]{16}$/.test(fp ?? "")) return null;
  const [l, r] = unfeistel(
    Number.parseInt(fp.slice(0, 8), 16),
    Number.parseInt(fp.slice(8), 16),
    FP_KEY,
  );
  const k = l >>> 26;
  if (r !== (0x6a09e667 ^ k) >>> 0) return null;
  return { k, c: (l >>> 16) & 0x3ff, idx: l & 0xffff };
};

export const fpOf = (k, cohort, idx) =>
  cohort.owner == null
    ? encodeFp(k, cohort.i, idx)
    : encodeFp(k, cohort.owner, 0);

const POOL = 65024;
const STRIDE = 40503;
const STRIDE_INV = (() => {
  let [a, b, x0, x1] = [STRIDE, POOL, 1, 0];
  while (b) {
    const q = Math.floor(a / b);
    [a, b] = [b, a - q * b];
    [x0, x1] = [x1, x0 - q * x1];
  }
  return ((x0 % POOL) + POOL) % POOL;
})();

export const ipOf = (cohort, idx) => {
  const pos = (idx * STRIDE + cohort.off) % POOL;
  return `${cohort.a}.${cohort.b}.${Math.floor(pos / 254)}.${1 + (pos % 254)}`;
};

export const ipIndex = (cohort, c3, d) => {
  if (d < 1 || d > 254 || c3 > 255) return -1;
  const pos = c3 * 254 + d - 1;
  const idx = (((pos - cohort.off + POOL) % POOL) * STRIDE_INV) % POOL;
  return idx < cohort.U ? idx : -1;
};

export function parseUA(ua) {
  if (!ua) return { platform: "", os: "", browser: "" };
  let os = "";
  if (/iPad/.test(ua)) os = "iPadOS";
  else if (/iPhone/.test(ua)) os = "iOS";
  else if (/Android/.test(ua)) os = "Android";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Macintosh|Mac OS X/.test(ua)) os = "macOS";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Linux/.test(ua)) os = "Linux";
  let platform = "";
  if (/iPhone|Android.*Mobile|Mobile.*Android/.test(ua)) platform = "Phone";
  else if (/iPad|Android(?!.*Mobile)|Tablet/.test(ua)) platform = "Tablet";
  else if (/Macintosh|Windows|Linux|CrOS/.test(ua)) platform = "Desktop";
  let browser = "Non-browser";
  if (/HeadlessChrome/.test(ua)) browser = "HeadlessChrome";
  else if (/\bEdg(e|A|iOS)?\//.test(ua)) browser = "Edge";
  else if (/\bOPR\/|\bOpera\b/.test(ua)) browser = "Opera";
  else if (/SamsungBrowser\//.test(ua)) browser = "Samsung Internet";
  else if (/\bFirefox\/|\bFxiOS\//.test(ua)) browser = "Firefox";
  else if (/\bChrome\/|\bCriOS\//.test(ua)) browser = "Chrome";
  else if (/\bVersion\/[\d.]+.*Safari\//.test(ua)) browser = "Safari";
  else if (/^Mozilla\//.test(ua)) browser = "Other";
  return { platform, os, browser };
}

const COUNTRIES = [
  [
    "US",
    25,
    ["en-US", "es-US"],
    [
      [7922, "Comcast Cable"],
      [7018, "AT&T Internet"],
      [701, "Verizon Business"],
      [20115, "Charter Communications"],
      [21928, "T-Mobile USA"],
      [22773, "Cox Communications"],
    ],
  ],
  [
    "DE",
    8,
    ["de-DE"],
    [
      [3320, "Deutsche Telekom"],
      [3209, "Vodafone GmbH"],
      [6805, "Telefonica Germany"],
    ],
  ],
  [
    "GB",
    7,
    ["en-GB"],
    [
      [2856, "British Telecommunications"],
      [5607, "Sky UK"],
      [5089, "Virgin Media"],
    ],
  ],
  [
    "IN",
    6,
    ["en-IN", "hi-IN"],
    [
      [55836, "Reliance Jio Infocomm"],
      [9498, "Bharti Airtel"],
    ],
  ],
  [
    "BR",
    5,
    ["pt-BR"],
    [
      [28573, "Claro NXT"],
      [26599, "Telefonica Brasil"],
    ],
  ],
  [
    "FR",
    4.5,
    ["fr-FR"],
    [
      [3215, "Orange"],
      [12322, "Free SAS"],
      [15557, "SFR"],
    ],
  ],
  [
    "CA",
    3.5,
    ["en-CA", "fr-CA"],
    [
      [812, "Rogers Communications"],
      [577, "Bell Canada"],
    ],
  ],
  [
    "JP",
    3.4,
    ["ja-JP"],
    [
      [4713, "NTT Communications"],
      [2516, "KDDI"],
      [17676, "SoftBank"],
    ],
  ],
  ["ES", 2.5, ["es-ES"], [[3352, "Telefonica de Espana"]]],
  ["IT", 2.4, ["it-IT"], [[3269, "Telecom Italia"]]],
  [
    "NL",
    2.2,
    ["nl-NL"],
    [
      [1136, "KPN"],
      [33915, "Vodafone Ziggo"],
    ],
  ],
  ["MX", 2, ["es-MX"], [[8151, "Uninet"]]],
  [
    "AU",
    2,
    ["en-AU"],
    [
      [1221, "Telstra"],
      [7545, "TPG Telecom"],
    ],
  ],
  ["PL", 1.8, ["pl-PL"], [[5617, "Orange Polska"]]],
  ["ID", 1.6, ["id-ID"], [[7713, "Telkom Indonesia"]]],
  ["KR", 1.5, ["ko-KR"], [[4766, "Korea Telecom"]]],
  [
    "PT",
    1.4,
    ["pt-PT"],
    [
      [3243, "MEO"],
      [2860, "NOS"],
    ],
  ],
  ["TR", 1.3, ["tr-TR"], [[9121, "Turk Telekom"]]],
  ["SE", 1.2, ["sv-SE"], [[3301, "Telia"]]],
  ["PH", 1, ["en-PH"], [[9299, "PLDT"]]],
  ["VN", 1, ["vi-VN"], [[7552, "Viettel"]]],
  ["AR", 0.9, ["es-AR"], [[7303, "Telecom Argentina"]]],
  ["CH", 0.8, ["de-CH", "fr-CH"], [[3303, "Swisscom"]]],
  ["BE", 0.8, ["nl-BE", "fr-BE"], [[5432, "Proximus"]]],
  ["NG", 0.7, ["en-NG"], [[29465, "MTN Nigeria"]]],
  ["ZA", 0.6, ["en-ZA"], [[36994, "Vodacom"]]],
  ["UA", 0.6, ["uk-UA"], [[15895, "Kyivstar"]]],
  ["XK", 0.8, ["sq-XK"], [[21246, "IPKO"]]],
  ["AT", 0.6, ["de-AT"], [[8447, "A1 Telekom Austria"]]],
  ["SG", 0.6, ["en-SG"], [[7473, "Singtel"]]],
  ["IE", 0.5, ["en-IE"], [[5466, "Eir"]]],
  ["TW", 0.5, ["zh-TW"], [[3462, "Chunghwa Telecom"]]],
  ["RU", 0.5, ["ru-RU"], [[12389, "Rostelecom"]]],
  ["NZ", 0.4, ["en-NZ"], [[4771, "Spark New Zealand"]]],
  ["EG", 0.4, ["ar-EG"], [[8452, "TE Data"]]],
  ["CN", 0.3, ["zh-CN"], [[4134, "China Telecom"]]],
];

const DATACENTERS = [
  [16509, "Amazon.com", ["US", "US", "DE", "IE", "SG", "JP"], 9],
  [396982, "Google Cloud", ["US", "US", "NL", "BE"], 6],
  [8075, "Microsoft Corporation", ["US", "NL", "IE"], 5],
  [14061, "DigitalOcean", ["US", "DE", "NL", "SG", "GB"], 7],
  [24940, "Hetzner Online", ["DE", "DE", "FI"], 7],
  [16276, "OVH SAS", ["FR", "FR", "CA", "PL"], 6],
  [20473, "The Constant Company", ["US", "JP", "NL"], 4],
  [63949, "Akamai Connected Cloud", ["US", "DE", "SG"], 3],
  [45102, "Alibaba US Technology", ["US", "SG"], 2],
  [51167, "Contabo", ["DE", "US"], 3],
  [9009, "M247 Europe", ["RO", "GB", "NL"], 3],
  [31898, "Oracle Corporation", ["US", "BR"], 2],
];

export const DATACENTER_ASNS = DATACENTERS.map(([asn, org]) => [asn, org]);

const CV = () => "150.0.0.0";
const HUMAN_UAS = [
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    31,
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    8,
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1",
    17,
  ],
  [
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Mobile Safari/537.36",
    15,
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36 Edg/{cv}",
    6,
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15",
    6,
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0",
    3.5,
  ],
  [
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/146.0.0.0 Mobile Safari/537.36",
    2.5,
  ],
  [
    "Mozilla/5.0 (iPad; CPU OS 26_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1",
    2,
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/{cv} Mobile/15E148 Safari/604.1",
    2,
  ],
  [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    1.3,
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0",
    1,
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36 OPR/135.0.0.0",
    1,
  ],
  [
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    0.8,
  ],
  [
    "Mozilla/5.0 (Linux; Android 16; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    0.7,
  ],
];
const DESKTOP_UAS = [
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    6,
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    2,
  ],
  [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{cv} Safari/537.36",
    2,
  ],
];
const HEADLESS_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/{cv} Safari/537.36";
export const PLAYWRIGHT_SHELL = [
  "webdriver_true",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
  "frame_webdriver",
];
const PLAYWRIGHT_CHROME = [
  "webdriver_true",
  "headless_token",
  "cdp_console_trap",
  "frame_webdriver",
  "viewport_override",
];
const HEADLESS_MARKS = [
  PLAYWRIGHT_SHELL,
  ["headless_token"],
  ["headless_token", "viewport_override"],
];
const WEBDRIVER_MARKS = [
  ["webdriver_stripped"],
  PLAYWRIGHT_SHELL,
  ["webdriver_stripped", "cdp_console_trap"],
  PLAYWRIGHT_CHROME,
];
const TOOLS = [
  {
    marks: ["webdriver_true", "automation_globals", "html_automation_attr"],
    score: "scraperHigh",
    verdict: "automated",
    weights: [0.9, 0.5],
  },
  {
    marks: ["document_intercepted", "viewport_override"],
    score: "stealthHigh",
    verdict: "automated",
    weights: [0.5, 0.25],
  },
  {
    marks: ["webdriver_true", "juggler_package"],
    score: "scraperLow",
    verdict: "ok",
    weights: [0.6, 0.35],
    ua: "Mozilla/5.0 (X11; Linux x86_64; rv:151.0) Gecko/20100101 Firefox/151.0",
  },
];
const NON_BROWSER_UAS = [
  ["python-requests/2.32.3", 5],
  ["curl/8.11.1", 3],
  ["Go-http-client/2.0", 3],
  ["axios/1.8.4", 2],
  ["Scrapy/2.13.0 (+https://scrapy.org)", 1],
  ["node-fetch/1.0 (+https://github.com/bitinn/node-fetch)", 1],
];

const AGENTS = [
  ["chatgpt-agent", 16, "high"],
  ["claude-in-chrome", 14, "high"],
  ["cdp-automation", 10, "high"],
  ["perplexity-comet", 9, "medium"],
  ["browser-use", 8, "high"],
  ["gemini-in-chrome", 7, "medium"],
  ["google-agent", 6, "high"],
  ["browserbase", 5, "high"],
  ["stagehand", 4, "high"],
  ["manus", 3, "high"],
  ["nova-act", 3, "medium"],
  ["codex", 3, "high"],
  ["skyvern", 2, "high"],
];

export const PROFILES = ["human", "scraper", "stealth", "agent", "solver"];

const WEAK_FLAGS = [
  ["bh_warp_click", 0.5],
  ["bh_unexplained_scroll", 0.27],
  ["bh_center_hit", 0.23],
];

export const sampleScore = (cls, r) => {
  const [kind, lo, hi] = SCORE_CLASSES[cls];
  const u = kind === "prod" ? r() * r() : (r() + r()) / 2;
  return Math.round((lo + (hi - lo) * u) * 100) / 100;
};

const scoreCdf = ([kind, lo, hi], x) => {
  if (x <= lo) return 0;
  if (x >= hi) return 1;
  const y = (x - lo) / (hi - lo);
  if (kind === "prod") return y - y * Math.log(y);
  return y < 0.5 ? 2 * y * y : 1 - 2 * (1 - y) ** 2;
};

const scoreHists = new Map();
export const scoreHist = (cls) => {
  const hit = scoreHists.get(cls);
  if (hit) return hit;
  const spec = SCORE_CLASSES[cls];
  const hist = new Float64Array(101);
  for (let i = 0; i <= 100; i++)
    hist[i] = scoreCdf(spec, (i + 0.5) / 100) - scoreCdf(spec, (i - 0.5) / 100);
  scoreHists.set(cls, hist);
  return hist;
};

const erf = (x) => {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-a * a);
  return s * y;
};
const phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

export const sampleSolve = ([median, sigma], r) => {
  const z = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return Math.max(120, Math.round(median * Math.exp(sigma * z)));
};

const solveHists = new Map();
export const solveHist = (cls) => {
  const id = `${cls[0]}:${cls[1]}`;
  const hit = solveHists.get(id);
  if (hit) return hit;
  const [median, sigma] = cls;
  const hist = new Float64Array(1201);
  let prev = 0;
  for (let i = 0; i < 1200; i++) {
    const next = phi(Math.log(((i + 1) * 50) / median) / sigma);
    hist[i] = next - prev;
    prev = next;
  }
  hist[1200] = 1 - prev;
  solveHists.set(id, hist);
  return hist;
};
export const solveMean = ([median, sigma]) =>
  median * Math.exp((sigma * sigma) / 2);

const pick = (r, list) => {
  let total = 0;
  for (const x of list) total += x[1];
  let v = r() * total;
  for (const x of list) {
    v -= x[1];
    if (v <= 0) return x;
  }
  return list[0];
};
const one = (r, list) => list[Math.floor(r() * list.length)];
const lognormal = (r, sigma) =>
  Math.exp(
    sigma * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()),
  );

export const SEED_KEYS = [
  {
    siteKey: "c4f1a9e27b",
    name: "Website",
    weekend: 0.78,
    ageDays: 96,
    monthly: 15_400_000,
    origins: [
      ["www.example.com", 91],
      ["app.example.com", 9],
    ],
    bots: { scraper: 0.028, stealth: 0.045, agent: 0.012, solver: 0.014 },
    bursts: { stealth: [0.32, 7, 14], scraper: [0.18, 4, 8] },
    config: {
      hashwxDifficulty: 3_000_000,
      behavior: "block",
      blockAutomatedBrowsers: true,
      detectAutomatedInteractions: true,
      blockAutomatedInteractions: true,
      blockAgents: "identified",
      allowVerifiedAgents: false,
      corsOrigins: ["www.example.com", "app.example.com"],
      signalActions: { webdriver_stripped: "block" },
      requiredHeaders: ["accept-language"],
    },
    rules: ["blocklist", "headless", "harder", "flagScore", "office", "shell"],
  },
  {
    siteKey: "8d03be6f52",
    name: "Checkout",
    weekend: 1.6,
    ageDays: 210,
    monthly: 8_700_000,
    origins: [["shop.example.com", 100]],
    bots: { scraper: 0.02, stealth: 0.016, agent: 0.034, solver: 0.006 },
    bursts: { solver: [0.2, 8, 10], stealth: [0.12, 5, 6] },
    config: {
      hashwxDifficulty: 800_000,
      behavior: "report",
      blockAutomatedBrowsers: true,
      blockAgents: "off",
      allowVerifiedAgents: false,
      corsOrigins: ["shop.example.com"],
      agentActions: { "browser-use": "block", "cdp-automation": "block" },
    },
    rules: ["harder", "flagScore"],
  },
  {
    siteKey: "e7a2c90d14",
    name: "Downloads",
    weekend: 1.38,
    ageDays: 288,
    monthly: 6_100_000,
    origins: [
      ["example.com", 72],
      ["app.example.com", 28],
    ],
    bots: { scraper: 0.05, stealth: 0.02, agent: 0.006, solver: 0.04 },
    bursts: { solver: [0.28, 6, 9], scraper: [0.25, 5, 7] },
    config: {
      behavior: "block",
      blockAutomatedBrowsers: true,
      blockAgents: "all",
      allowVerifiedAgents: false,
      blockNonBrowserUA: true,
      ratelimitMax: 20,
      ratelimitDuration: 10000,
      hashwxDifficulty: 1_500_000,
      corsOrigins: ["example.com", "app.example.com"],
    },
    rules: ["blocklist", "headless", "flagScore"],
  },
  {
    siteKey: "5b98f3a0c6",
    name: "Comments",
    weekend: 1.65,
    ageDays: 345,
    monthly: 4_100_000,
    origins: [
      ["blog.example.com", 80],
      ["community.example.com", 20],
    ],
    bots: { scraper: 0.065, stealth: 0.01, agent: 0.012, solver: 0.02 },
    bursts: { scraper: [0.26, 6, 9] },
    config: {
      hashwxDifficulty: 600_000,
      behavior: "report",
      blockAutomatedBrowsers: true,
      blockNonBrowserUA: true,
      protocol: "sha256-pow",
      difficulty: 4,
      challengeCount: 50,
    },
    rules: ["headless"],
  },
  {
    siteKey: "a06d4e81f3",
    name: "Contact form",
    weekend: 0.88,
    ageDays: 412,
    monthly: 86_000,
    origins: [["example.com", 100]],
    bots: { scraper: 0.09, stealth: 0.005, agent: 0.008, solver: 0.012 },
    bursts: { scraper: [0.15, 4, 6] },
    config: {
      behavior: "off",
      blockAutomatedBrowsers: true,
      blockNonBrowserUA: true,
    },
    rules: [],
  },
];

export const RULE_IDS = {
  blocklist: "blocklist",
  headless: "r_4be1907dc26a",
  harder: "r_d03f58a96e17",
  flagScore: "r_71c9e24bf085",
  office: "r_a86d13f7509e",
  shell: "r_2f5a8bc4e63d",
};
const TZ = {
  US: -6,
  CA: -5,
  MX: -6,
  BR: -3,
  AR: -3,
  GB: 0,
  IE: 0,
  NG: 1,
  DE: 1,
  FR: 1,
  ES: 1,
  IT: 1,
  NL: 1,
  PL: 1,
  SE: 1,
  CH: 1,
  BE: 1,
  AT: 1,
  ZA: 2,
  EG: 2,
  UA: 2,
  XK: 1,
  TR: 3,
  RU: 3,
  IN: 5.5,
  ID: 7,
  VN: 7,
  SG: 8,
  PH: 8,
  CN: 8,
  TW: 8,
  JP: 9,
  KR: 9,
  AU: 10,
  NZ: 12,
};
const WEEKDAY_SHAPE = [
  0.36, 0.22, 0.15, 0.11, 0.1, 0.13, 0.25, 0.47, 0.71, 0.87, 0.94, 0.97, 0.9,
  0.95, 1, 0.98, 0.94, 0.91, 0.93, 1.01, 1.06, 1, 0.81, 0.57,
];
const WEEKEND_SHAPE = [
  0.47, 0.33, 0.22, 0.15, 0.12, 0.11, 0.15, 0.25, 0.41, 0.6, 0.77, 0.87, 0.91,
  0.9, 0.88, 0.86, 0.86, 0.88, 0.92, 0.98, 1, 0.93, 0.77, 0.6,
];
const DAY_LEVEL = [0.81, 1.04, 1.08, 1.07, 1.03, 0.97, 0.83];

const localLoad = (dow, hour, weekend) => {
  const i = Math.floor(hour);
  const f = hour - i;
  const at = (n) => {
    const d = (((dow + Math.floor(n / 24)) % 7) + 7) % 7;
    const off = d === 0 || d === 6;
    return (
      (off ? WEEKEND_SHAPE : WEEKDAY_SHAPE)[((n % 24) + 24) % 24] *
      DAY_LEVEL[d] *
      (off ? weekend : 1)
    );
  };
  return at(i) * (1 - f) + at(i + 1) * f;
};

const weekShapes = new Map();
const weekShape = (k, weekend = 1) => {
  const hit = weekShapes.get(k);
  if (hit) return hit;
  const r = prng(h2(0x7a11, k));
  const mixture = COUNTRIES.map(([c, w]) => [TZ[c] ?? 1, w * (0.5 + r())]);
  const tilt = Array.from({ length: 24 }, () => 0.9 + 0.2 * r());
  const out = new Float64Array(168);
  for (let dow = 0; dow < 7; dow++)
    for (let h = 0; h < 24; h++) {
      let load = 0;
      for (const [off, w] of mixture)
        load += w * localLoad(dow, h + off, weekend);
      out[dow * 24 + h] = load * tilt[h];
    }
  const mean = out.reduce((x, y) => x + y) / 168;
  for (let i = 0; i < 168; i++) out[i] /= mean;
  weekShapes.set(k, out);
  return out;
};

const wobble = (k, salt, x) => {
  const i = Math.floor(x);
  const f = x - i;
  const a = unit(h3(k, salt, i));
  const b = unit(h3(k, salt, i + 1));
  return a + (b - a) * f * f * (3 - 2 * f);
};

const CAMPAIGNS = {
  1: { block: 5, active: 0.45, idle: 0.08 },
  2: { block: 30, active: 0.55, idle: 0.12 },
  4: { block: 9, active: 0.35, idle: 0.05 },
};

function buildKey(def, k) {
  const r = prng(h2(0x5eed, k));
  const usedPrefixes = new Set();
  const prefix = () => {
    for (;;) {
      const a = 12 + Math.floor(r() * 210);
      if ([100, 127, 169, 172, 192, 198, 203].includes(a)) continue;
      const b = Math.floor(r() * 256);
      const id = `${a}.${b}`;
      if (usedPrefixes.has(id)) continue;
      usedPrefixes.add(id);
      return { a, b, off: Math.floor(r() * POOL) };
    }
  };
  const stealthLimit = def.config.ratelimitMax ? 0.12 : 0.08;
  const shares = {
    human: 1 - Object.values(def.bots).reduce((a, b) => a + b, 0),
    ...def.bots,
  };
  const cohorts = [];
  const profileWeights = PROFILES.map(() => 0);
  const origin = () => pick(r, def.origins)[0];
  const cv = () => `${148 + Math.floor(r() * 3)}.0.0.0`;

  const addCohort = (p, attrs, weight, U) => {
    const ua = attrs.ua.replaceAll("{cv}", attrs.cv ?? CV());
    const cohort = {
      i: cohorts.length,
      p,
      weight,
      ...attrs,
      ua,
      ...parseUA(ua),
      U: Math.max(1, Math.min(POOL, Math.round(U))),
      ...prefix(),
      ...cityFor(attrs.country, cohorts.length),
      get tz() {
        return zoneFor(this);
      },
    };
    cohorts.push(cohort);
    return cohort;
  };

  const act = (cohort, face, steps, pace = null) => {
    const total = steps.reduce((sum, [, w]) => sum + w, 0);
    Object.assign(cohort, {
      face: { marks: [], moves: [], score: null, verdict: "", ...face },
      steps: steps.map(([step, w]) => [step, w / total]),
      pace,
    });
    cohort.bot = botId(cohort.face.marks);
    profileWeights[cohort.p] += cohort.weight;
  };

  for (let n = 0; n < 230; n++) {
    const [country, , langs, isps] = pick(r, COUNTRIES);
    const [asn, org] = one(r, isps);
    const lang = r() < 0.12 ? "en-US" : one(r, langs);
    const weight = lognormal(r, 1.05);
    const cohort = addCohort(
      0,
      {
        country,
        asn,
        org,
        lang,
        origin: origin(),
        ua: pick(r, HUMAN_UAS)[0],
        cv: cv(),
        kind: "human",
      },
      weight,
      0,
    );
    act(
      cohort,
      { score: "clean", verdict: "ok" },
      [
        ["solve", 0.856],
        ...WEAK_FLAGS.map(([flag, w]) => [`weak:${flag}`, 0.03 * w]),
        ["unverified", 0.035],
        ["gone", 0.045],
        ["fail:expired", 0.006],
        ["fail:already_redeemed", 0.003],
        ["fail:invalid_solution", 0.003],
        ["late", 0.004],
        ["limit", def.config.ratelimitMax ? 0.005 : 0.002],
      ],
      cohort.platform === "Phone"
        ? [2500, 0.5]
        : cohort.platform === "Tablet"
          ? [2000, 0.46]
          : [1450, 0.42],
    );
  }

  const dcCohort = (p, kind, ua, weight, U) => {
    const [asn, org, countries] = pick(r, DATACENTERS);
    return addCohort(
      p,
      {
        country: one(r, countries),
        asn,
        org,
        lang: r() < 0.7 || !/^(nonbrowser|blocked)$/.test(kind) ? "en-US" : "",
        origin: origin(),
        ua,
        cv: cv(),
        kind,
        dc: true,
      },
      weight,
      U,
    );
  };
  const residential = (p, kind, ua, weight, U) => {
    const [country, , langs, isps] = pick(r, COUNTRIES);
    const [asn, org] = one(r, isps);
    return addCohort(
      p,
      {
        country,
        asn,
        org,
        lang: one(r, langs),
        origin: origin(),
        ua,
        cv: cv(),
        kind,
      },
      weight,
      U,
    );
  };
  const scraperPace = [900, 0.35];
  const scriptSteps = [
    ["gone", 0.75],
    ["fail:invalid_solution", 0.25],
  ];

  for (let n = 0; n < 34; n++) {
    const kind = pick(r, [
      ["headless", 3],
      ["nonbrowser", 3],
      ["webdriver", 3],
      ["tamper", 2],
    ])[0];
    const weight = lognormal(r, 0.9);
    const U = 4 + r() * 180;
    if (kind === "headless") {
      const cohort = dcCohort(1, kind, HEADLESS_UA, weight, U);
      act(
        cohort,
        {
          marks: HEADLESS_MARKS[n % HEADLESS_MARKS.length],
          score: "scraperHigh",
          verdict: "automated",
        },
        [
          ["solve", 0.91],
          ["limit", 0.09],
        ],
        scraperPace,
      );
      continue;
    }
    if (kind === "nonbrowser") {
      act(
        dcCohort(1, kind, pick(r, NON_BROWSER_UAS)[0], weight, U),
        {},
        scriptSteps,
      );
      continue;
    }
    const residentialProxy = r() < 0.35;
    const ua = pick(r, DESKTOP_UAS)[0];
    const cohort = residentialProxy
      ? residential(1, kind, ua, weight, U * 20)
      : dcCohort(1, kind, ua, weight, U);
    if (kind === "webdriver")
      act(
        cohort,
        {
          marks: WEBDRIVER_MARKS[Math.floor(r() * WEBDRIVER_MARKS.length)],
          score: "scraperLow",
          verdict: "ok",
        },
        [
          ["solve", 0.82],
          ["fail:invalid_solution", 0.05],
          ["gone", 0.07],
          ["limit", 0.06],
        ],
        scraperPace,
      );
    else
      act(
        cohort,
        {
          marks: ["native_tamper"],
          moves: ["bh_untrusted_activation"],
          score: "scraperHigh",
          verdict: "automated",
        },
        [
          ["solve", 0.9],
          ["limit", 0.1],
        ],
        scraperPace,
      );
  }

  const STEALTH = [
    [["bh_warp_click", "bh_instant_press", "bh_center_hit"], "stealthMid", 4],
    [["bh_linear_path", "bh_instant_press"], "stealthHigh", 3],
    [["viewport_override", "bh_warp_click"], "stealthMid", 2],
    [["geometry_quantized", "bh_center_hit"], "stealthMid", 2],
    [["chrome_runtime_forged", "bh_linear_path"], "stealthHigh", 1.5],
  ];
  for (let n = 0; n < 30; n++) {
    const [flags, cls] = pick(
      r,
      STEALTH.map((s) => [s, s[2]]),
    )[0];
    const cohort = residential(
      2,
      "stealth",
      pick(r, DESKTOP_UAS)[0],
      lognormal(r, 0.8),
      300 + r() * 6000,
    );
    act(
      cohort,
      {
        marks: flags.filter((f) => !f.startsWith("bh_")),
        moves: flags.filter((f) => f.startsWith("bh_")),
        score: cls,
        verdict: SCORE_CLASSES[cls][1] >= 0.75 ? "automated" : "suspicious",
      },
      [
        ["solve", 0.84],
        ["fail:invalid_solution", 0.04],
        ["gone", 0.04],
        ["limit", stealthLimit],
      ],
      [1700, 0.38],
    );
  }

  for (let n = 0; n < 18; n++) {
    const [agent, , confidence] = pick(r, AGENTS);
    const signed = SIGNED_AGENTS.has(agent);
    const cloud =
      signed ||
      ["browser-use", "stagehand", "skyvern", "cdp-automation"].includes(agent);
    const cohort = cloud
      ? dcCohort(
          3,
          "agent",
          pick(r, DESKTOP_UAS)[0],
          lognormal(r, 0.8),
          20 + r() * 400,
        )
      : residential(
          3,
          "agent",
          pick(r, HUMAN_UAS.slice(0, 2))[0],
          lognormal(r, 0.8),
          200 + r() * 3000,
        );
    cohort.agent = agent;
    act(
      cohort,
      {
        agent,
        agent_confidence: confidence,
        agent_verified: signed && r() < 0.9,
        moves:
          r() < 0.5
            ? ["bh_warp_click", "bh_center_hit"]
            : ["bh_idle_then_act", "bh_warp_click"],
        score: "agent",
        verdict: "agent",
      },
      [
        ["solve", 0.9],
        ["gone", 0.07],
        ["fail:expired", 0.03],
      ],
      [3400, 0.5],
    );
  }

  for (let n = 0; n < 14; n++) {
    const twoCaptcha = r() < 0.35;
    const cohort =
      r() < 0.6
        ? dcCohort(
            4,
            "solver",
            pick(r, DESKTOP_UAS)[0],
            lognormal(r, 0.7),
            10 + r() * 200,
          )
        : residential(
            4,
            "solver",
            pick(r, DESKTOP_UAS)[0],
            lognormal(r, 0.7),
            400 + r() * 4000,
          );
    act(
      cohort,
      {
        moves: twoCaptcha
          ? ["bh_too_fast", "bh_warp_click"]
          : ["bh_polynomial_path", "bh_too_fast"],
        score: "solver",
        verdict: "automated",
        ...(twoCaptcha && {
          agent: "2captcha-solver",
          agent_confidence: "high",
        }),
      },
      [
        ["solve", 0.88],
        ["fail:invalid_solution", 0.06],
        ["limit", 0.06],
      ],
      [520, 0.3],
    );
  }

  for (const { weights, ua, ...face } of TOOLS)
    for (const weight of weights)
      act(
        dcCohort(
          1,
          "webdriver",
          ua ?? pick(r, DESKTOP_UAS)[0],
          weight * (0.7 + 0.6 * r()),
          20 + r() * 160,
        ),
        face,
        [
          ["solve", 0.84],
          ["fail:invalid_solution", 0.04],
          ["gone", 0.07],
          ["limit", 0.05],
        ],
        scraperPace,
      );

  if (def.rules.includes("blocklist"))
    act(
      dcCohort(1, "blocked", pick(r, NON_BROWSER_UAS)[0], 1.4, 6),
      {},
      scriptSteps,
    );

  const monthlyVisits = def.monthly;
  for (const c of cohorts) {
    c.weight /= profileWeights[c.p];
    const share = shares[PROFILES[c.p]];
    if (c.p === 0)
      c.U = Math.min(
        POOL - 1,
        Math.max(40, Math.round((monthlyVisits * share * c.weight) / 3.2)),
      );
  }
  for (const p of [2, 4]) {
    const crew = cohorts
      .filter((c) => c.p === p && !c.dc && !c.bot && !c.agent && !c.face.agent)
      .slice(0, 9);
    for (const [i, c] of crew.entries())
      Object.assign(c, { owner: crew[0].i, U: 3 + ((i * 7) % 5) });
  }

  const base = PROFILES.map(
    (p) => (monthlyVisits * (shares[p] ?? 0)) / (30 * 24),
  );
  return {
    k,
    def,
    siteKey: def.siteKey,
    protocol: def.config.protocol ?? "hashwx",
    cohorts,
    base,
    born: bornAt[k],
    rates: new Map(),
    plans: new Map(),
    classes: [],
    templates: [],
    visits: new Map(),
  };
}

const STEPS_PER_COHORT = 12;
const ALWAYS = [[0, Infinity]];

const fullEvent = (e, i, solved) => {
  const from = e.type === "siteverify" ? solved : e;
  return {
    i,
    type: e.type,
    outcome: e.outcome,
    reason: e.reason ?? "",
    rule: e.rule ?? "",
    flags: from?.flags ?? [],
    score: from?.score ?? null,
    verdict: from?.verdict ?? "",
    agent: from?.agent ?? "",
    agent_confidence: from?.agent_confidence ?? "",
    agent_verified: !!from?.agent_verified,
    client: e.type !== "siteverify",
  };
};

const interned = () => {
  const known = new Map();
  return (value) => {
    const id = JSON.stringify(value);
    if (!known.has(id)) known.set(id, value);
    return known.get(id);
  };
};

export function setTimeline(model, timeline) {
  const classes = new Map();
  const intern = interned();
  const policies = timeline.map(({ at, rules, config, lists }) => ({
    at,
    base: intern({ rules, config }),
    lists: Object.entries(lists).map(([id, items]) => [id, intern(items)]),
  }));
  model.templates = [];
  model.visits = new Map();
  model.plans.clear();
  for (const cohort of model.cohorts) {
    const versions = new Map();
    const held = new Map();
    const judged = new Map();
    const inList = (items) => {
      if (!held.has(items)) held.set(items, holds(cohort, items));
      return held.get(items);
    };
    const versionOf = ({ base, lists }) => {
      const on = lists.filter(([, items]) => inList(items)).map(([id]) => id);
      const found = judged.get(base) ?? new Map();
      judged.set(base, found);
      const id = on.join();
      if (!found.has(id)) {
        const version = pathsFor(cohort, {
          ...base,
          lists: Object.fromEntries(on.map((list) => [list, true])),
        });
        found.set(id, [JSON.stringify(version), version]);
      }
      return found.get(id);
    };
    for (const [i, policy] of policies.entries()) {
      const [id, version] = versionOf(policy);
      const known = versions.get(id) ?? { ...version, spans: [] };
      const from = i ? policy.at : 0;
      const to = timeline[i + 1]?.at ?? Infinity;
      const last = known.spans.at(-1);
      if (last?.[1] === from) last[1] = to;
      else known.spans.push([from, to]);
      versions.set(id, known);
    }
    for (const { paths, solve, spans } of versions.values()) {
      const id = `${cohort.p}|${cohort.bot ?? ""}|${spans.join()}`;
      if (!classes.has(id))
        classes.set(id, {
          i: classes.size,
          p: cohort.p,
          rate: rateOf(model, cohort.p, cohort.bot),
          spans: spans.join() === ALWAYS.join() ? null : spans,
        });
      for (const [step, path] of paths.entries()) {
        if (!path) continue;
        const solved = path[0].find((e) => e.type === "redeem");
        const t = {
          j: cohort.i * STEPS_PER_COHORT + step,
          c: cohort.i,
          p: classes.get(id).i,
          w: cohort.weight * path[1],
          events: path[0].map((e, i) => fullEvent(e, i, solved)),
          solve,
        };
        model.templates.push(t);
        model.visits.set(t.j, [...(model.visits.get(t.j) ?? []), t]);
      }
    }
  }
  model.classes = [...classes.values()];
}

const during = (spans, ts) =>
  !spans || spans.some(([from, to]) => ts >= from && ts < to);

export const overlap = (spans, from, to) => {
  if (!spans) return to - from;
  return spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
    0,
  );
};

let built = null;
export const models = () => {
  built ??= SEED_KEYS.map(buildKey);
  return built;
};
export const modelFor = (siteKey) =>
  models().find((m) => m.siteKey === siteKey) ?? null;

let prefixIndex = null;
export const cohortsByPrefix = () => {
  if (prefixIndex) return prefixIndex;
  prefixIndex = new Map();
  for (const model of models())
    for (const c of model.cohorts) prefixIndex.set(`${c.a}.${c.b}`, [model, c]);
  return prefixIndex;
};

const BURST_PROFILE = { scraper: 1, stealth: 2, agent: 3, solver: 4 };
const NOW_HOUR = Math.floor(Date.now() / HOUR);
export const createdAt = ({ ageDays }, k) =>
  (Math.floor(NOW_HOUR / 24) - ageDays) * DAY + 9 * HOUR + k * 1_234_567;
const bornAt = SEED_KEYS.map((def, k) => Math.floor(createdAt(def, k) / HOUR));

const byHour = (k, make) => {
  const first = bornAt[k];
  const known = new Float64Array(NOW_HOUR + 72 - first).fill(-1);
  return (h) => {
    if (h < first) return 0;
    const hit = known[h - first];
    if (hit >= 0) return hit;
    const value = make(h);
    known[h - first] = value;
    return value;
  };
};

const SPIKES = [
  [334, 2.6, 1.5],
  [301, 1.2, 3],
  [262, 3.4, 2],
  [214, 6.5, 2.5],
  [176, 1.6, 4],
  [139, 4.2, 1.5],
  [97, 2.4, 3],
  [61, 3.1, 2],
  [33, 1.5, 1],
  [12, 2.2, 1.5],
];
const STEPS = [
  [365, 0.018],
  [334, 0.03],
  [262, 0.045],
  [214, 0.11],
  [176, 0.15],
  [139, 0.24],
  [97, 0.36],
  [61, 0.55],
  [33, 0.78],
  [12, 1],
];

const growthAt = (k, h) => {
  const age = (NOW_HOUR - h) / 24;
  if (age <= 0) return 1;
  const at = STEPS.findLastIndex(([from]) => age <= from);
  if (at < 0) return 0.012;
  const [from, level] = STEPS[at];
  const next = STEPS[at + 1];
  const t = next ? (from - age) / (from - next[0]) : 1;
  let g = level * (next ? (next[1] / level) ** (t * t * 0.6) : 1);
  for (const [day, amp, tau] of SPIKES) {
    const since = day - age;
    if (since >= 0 && since < tau * 6) g *= 1 + amp * Math.exp(-since / tau);
  }
  const d = Math.floor(age);
  return g * (0.78 + 0.44 * unit(h3(k, 0x5a, d)));
};

const grown = SEED_KEYS.map((_, k) => byHour(k, (h) => growthAt(k, h)));
const growth = (k, h) => grown[k](h);

const NEWCOMER = "20095";

const botActive = (id, day) => {
  const age = Math.floor(NOW_HOUR / 24) - day;
  if (age <= 7) return true;
  if (id === NEWCOMER) return age <= 10;
  const seed = Number.parseInt(id, 16);
  const kind = h3(seed, 5, 3) % 4;
  if (kind === 0) return false;
  if (kind === 1) return age >= 29 && age <= 47;
  return kind === 2 || unit(h3(seed, Math.floor(age / 4), 11)) < 0.4;
};

const botPace = (k, id, h) => {
  const seed = Number.parseInt(id, 16);
  const day = Math.floor(h / 24);
  return botActive(id, day)
    ? (0.8 + 1.4 * wobble(k, seed, h / 7)) *
        (0.75 + 0.5 * unit(h3(k, seed ^ 0x3d, day)))
    : 0;
};

const rateOf = (model, p, bot) => {
  const id = bot ?? p;
  if (!model.rates.has(id))
    model.rates.set(
      id,
      byHour(model.k, (h) =>
        bot
          ? steadyRate(model, p, h) * botPace(model.k, bot, h)
          : profileRate(model, p, h),
      ),
    );
  return model.rates.get(id);
};

export const hourRate = (model, c, h) => model.classes[c].rate(h);

const outageAt = ({ k }, h) => {
  const hod = h % 24;
  const day = Math.floor(h / 24);
  if (unit(h3(k, 0x0d, day)) >= 0.02) return 1;
  const start = Math.floor(unit(h3(k, 0x0e, day)) * 24);
  const length = 1 + Math.floor(unit(h3(k, 0x0f, day)) * 3);
  return hod >= start && hod < start + length
    ? 0.06 + 0.25 * unit(h3(k, 0x10, h))
    : 1;
};

const steadyRate = (model, p, h) => {
  const dow = (Math.floor(h / 24) + 4) % 7;
  const human = weekShape(model.k, model.def.weekend)[dow * 24 + (h % 24)];
  return (
    model.base[p] *
    (0.5 + 0.5 * human) *
    outageAt(model, h) *
    growth(model.k, h)
  );
};

function profileRate(model, p, h) {
  const k = model.k;
  const hod = ((h % 24) + 24) % 24;
  const day = Math.floor(h / 24);
  const dow = (day + 4) % 7;
  const human = weekShape(k, model.def.weekend)[dow * 24 + hod];

  const outage = outageAt(model, h);

  let rate;
  if (p === 0) {
    const date = new Date(h * HOUR);
    const holiday =
      (date.getUTCMonth() === 11 && date.getUTCDate() === 25) ||
      (date.getUTCMonth() === 0 && date.getUTCDate() === 1)
        ? 0.62
        : 1;
    rate =
      human *
      holiday *
      (0.86 + 0.28 * wobble(k, 0x11, h / 216)) *
      (0.92 + 0.16 * wobble(k, 0x12, h / 5)) *
      (0.93 + 0.14 * unit(h3(k, 0x13, day))) *
      (1 + 0.08 * (unit(h3(k, 0x14, h)) + unit(h3(k, 0x15, h)) - 1));
    for (let d = day - 1; d <= day; d++) {
      if (unit(h3(k, 0x21, d)) >= 0.07) continue;
      const since = h - (d * 24 + Math.floor(unit(h3(k, 0x22, d)) * 24));
      if (since < 0 || since > 14) continue;
      rate *= 1 + (0.4 + 1.5 * unit(h3(k, 0x23, d))) * Math.exp(-since / 3);
    }
  } else if (p === 3) {
    rate =
      (0.35 + 0.65 * human) *
      (1 + 0.25 * (2 * unit(h3(k, p, h)) - 1)) *
      (0.85 + 0.3 * wobble(k, 0x31, h / 40));
  } else {
    const c = CAMPAIGNS[p];
    const block = Math.floor(h / c.block);
    const level = 0.6 + 2.4 * unit(h3(k, p * 41 + 1, block)) ** 2;
    const on = unit(h3(k, p * 41, block)) < c.active;
    rate =
      ((on ? level : c.idle) * (1 + 0.25 * (2 * unit(h3(k, p, h)) - 1))) /
      (c.active * 1.4 + (1 - c.active) * c.idle);
    const name = PROFILES[p];
    const burst = model.def.bursts?.[name];
    if (burst && BURST_PROFILE[name] === p) {
      const [chance, maxHours, maxMult] = burst;
      if (unit(h3(k, p * 31 + 7, day)) < chance) {
        const start = Math.floor(unit(h3(k, p, day + 911)) * 22);
        const length =
          2 + Math.floor(unit(h3(k, p, day + 1733)) * (maxHours - 1));
        if (hod >= start && hod < start + length)
          rate *= 2.5 + unit(h3(k, p, day + 2741)) * (maxMult - 2.5);
      }
    }
  }
  return model.base[p] * rate * outage * growth(k, h);
}

export function minuteRate(model, p, m) {
  const h = Math.floor(m / 60);
  const rate = hourRate(model, p, h);
  if (!rate) return 0;
  const start = (hourRate(model, p, h - 1) + rate) / 2;
  const end = (rate + hourRate(model, p, h + 1)) / 2;
  const peak = Math.max(0, 2 * rate - (start + end) / 2);
  const x = (m - h * 60 + 0.5) / 60;
  const value =
    x < 0.5
      ? start + (peak - start) * 2 * x
      : peak + (end - peak) * (2 * x - 1);
  return value / 60;
}

export function visitCount(model, t, m, rates) {
  const lambda = rates[t.p] * t.w;
  return Math.floor(lambda + unit(h4(model.k, m, t.j, 0x51)));
}

export function visitAt(model, m, t, s) {
  const { j } = t;
  const cohort = model.cohorts[t.c];
  const r = prng(h4(model.k, m, j, s + 1));
  const t0 = m * MIN + Math.floor(r() * MIN);
  const idx = Math.floor(r() * cohort.U);
  const redeemEvent = t.events.find((e) => e.type === "redeem");
  const score =
    redeemEvent?.score != null ? sampleScore(redeemEvent.score, r) : null;
  const solve = t.solve ? Math.min(30_000, sampleSolve(t.solve, r)) : null;
  const d1 = (solve ?? 900) + 200 + Math.floor(r() * 2600);
  const d2 = 150 + Math.floor(r() * 1500);
  const times = t.events.map((e) =>
    e.type === "challenge" ? t0 : e.type === "redeem" ? t0 + d1 : t0 + d1 + d2,
  );
  const decided = redeemEvent ? times[redeemEvent.i] : t0;
  return {
    model,
    m,
    j,
    s,
    t,
    cohort,
    idx,
    score,
    solve,
    times,
    real: during(model.classes[t.p].spans, decided),
  };
}

export const visitFor = (model, { m, j, s }) =>
  model.visits
    .get(j)
    ?.map((t) => visitAt(model, m, t, s))
    .find((v) => v.real) ?? null;

export const quickIdx = (model, m, t, s) => {
  const r = prng(h4(model.k, m, t.j, s + 1));
  r();
  return Math.floor(r() * model.cohorts[t.c].U);
};

export function materialize(v, e) {
  const token = encodeVisit(v.model.k, v.m, v.j, v.s);
  const row = rowOf(v, e);
  return {
    id: encodeEventId(row.ts, token, e),
    ...row,
    token_id: row.type === "challenge" ? null : token,
  };
}

const FLAG_DETAILS = {
  stealth_descriptors: "redefined: navigator.webdriver, navigator.plugins",
  geometry_quantized: "17/17 whole-px, 7 distinct",
  webdriver_true: "webdriver=true",
  headless_token: "HeadlessChrome present",
  chrome_object_missing: "chromium without window.chrome",
  native_tamper: "JS-overridden: Navigator.webdriver",
  os_mismatch: "claims Windows but renders like Linux or macOS",
};

const flagDetails = (ev) =>
  ev.type === "redeem"
    ? ev.flags
        .filter((f) => FLAG_DETAILS[f])
        .map((f) => `${f}: ${FLAG_DETAILS[f]}`)
    : [];

export function rowOf(v, e) {
  const { model, t, cohort } = v;
  const ev = t.events[e];
  const client = ev.client;
  return {
    ts: v.times[e],
    site_key: model.siteKey,
    type: ev.type,
    outcome: ev.outcome,
    reason: ev.reason || null,
    ip: client ? ipOf(cohort, v.idx) : null,
    country: client ? cohort.country || null : null,
    asn: client ? cohort.asn || null : null,
    asn_org: client ? cohort.org || null : null,
    city: client ? cohort.city || null : null,
    lat: client ? (cohort.lat ?? null) : null,
    lon: client ? (cohort.lon ?? null) : null,
    ua: client ? cohort.ua || null : null,
    browser: client ? cohort.browser || null : null,
    os: client ? cohort.os || null : null,
    platform: client ? cohort.platform || null : null,
    origin: cohort.origin || null,
    tz: client && ev.type === "redeem" ? cohort.tz || null : null,
    lang: client ? cohort.lang || null : null,
    fp: client ? fpOf(model.k, cohort, v.idx) : null,
    protocol: model.protocol,
    solve_ms: ev.type === "redeem" ? v.solve : null,
    score: ev.type === "challenge" ? null : ev.score != null ? v.score : null,
    verdict: ev.verdict || null,
    agent: ev.agent || null,
    agent_confidence: ev.agent_confidence || null,
    agent_verified: ev.agent_verified,
    flags: ev.flags,
    flag_details: flagDetails(ev),
    rule: ev.rule || null,
  };
}
