import { capAssets, version } from "../../../capd/package.json";
import { laneOrder } from "../../../capd/src/policy/rule-order.js";
import {
  createdAt,
  DATACENTER_ASNS,
  DAY,
  HOUR,
  ipOf,
  models,
  PLAYWRIGHT_SHELL,
  RULE_IDS,
} from "./model.js";

const VERSION = 19;
export const CLAUDE_GRANT = "9c41e7b20fd3a86512be7047";
const PROJECTS = {
  c4f1a9e27b: "Acme app",
  "8d03be6f52": "Acme app",
  e7a2c90d14: "Acme app",
  "5b98f3a0c6": "Acme blog",
  a06d4e81f3: "Acme blog",
};

export const keyDefaults = {
  difficulty: 4,
  challengeCount: 80,
  saltSize: 32,
  instrumentation: true,
  obfuscationLevel: 5,
  blockAutomatedBrowsers: false,
  obviousBots: null,
  detectAutomatedInteractions: false,
  blockAutomatedInteractions: false,
  behavior: "off",
  blockAgents: "off",
  allowVerifiedAgents: false,
  protocol: "hashwx",
  hashwxDifficulty: 1_000_000,
  signalActions: {},
  agentActions: {},
  behaviorThreshold: null,
  behaviorStrict: false,
  requireInteraction: false,
};

const projectId = (sk) =>
  models().find((m) => PROJECTS[m.siteKey] === PROJECTS[sk]).siteKey;

const randomHex = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const randomToken = (bytes) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replace(/\+/g, "")
    .replace(/\//g, "")
    .replace(/=+$/, "");

export const newSecret = () => `sk-${randomToken(32)}`;
export const newHex = randomHex;
export const newToken = randomToken;
export const newBase64Url = (bytes) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const RULES = {
  blocklist: (sk) => ({
    id: RULE_IDS.blocklist,
    name: "Block visitors and IPs on the block list",
    enabled: true,
    match: "all",
    conditions: [
      { field: "list", op: "in_list", value: `blk_${projectId(sk)}` },
    ],
    action: "block",
  }),
  headless: () => ({
    id: RULE_IDS.headless,
    name: "Block HeadlessChrome",
    enabled: true,
    match: "all",
    conditions: [{ field: "browser", op: "eq", value: "HeadlessChrome" }],
    action: "block",
  }),
  shell: () => ({
    id: RULE_IDS.shell,
    name: "Block salty cobalt tern",
    enabled: true,
    match: "all",
    conditions: PLAYWRIGHT_SHELL.map((value) => ({
      field: "flag",
      op: "has",
      value,
    })),
    action: "block",
  }),
  harder: () => ({
    id: RULE_IDS.harder,
    name: "Harder puzzles for datacenter networks",
    enabled: true,
    match: "all",
    conditions: [{ field: "list", op: "in_list", value: "l_datacenters" }],
    action: "harder",
    factor: 3,
  }),
  flagScore: () => ({
    id: RULE_IDS.flagScore,
    name: "Flag risky interaction scores",
    enabled: true,
    match: "all",
    conditions: [{ field: "score", op: "gte", value: 0.45 }],
    action: "flag",
  }),
  office: () => ({
    id: RULE_IDS.office,
    name: "Allow the office network",
    enabled: true,
    match: "any",
    conditions: [
      { field: "list", op: "in_list", value: "l_offices" },
      { field: "ip", op: "in", value: ["203.0.113.0/24"] },
    ],
    unless: [
      {
        match: "all",
        conditions: [{ field: "browser", op: "eq", value: "HeadlessChrome" }],
      },
    ],
    action: "allow",
  }),
};

function seed() {
  const now = Date.now();
  const day = Math.floor(now / DAY) * DAY;
  const keys = models().map((m) => ({
    siteKey: m.siteKey,
    name: m.def.name,
    ...(PROJECTS[m.siteKey] && { project: PROJECTS[m.siteKey] }),
    created: createdAt(m.def, m.k),
    secret: newSecret(),
    config: {
      ...keyDefaults,
      ratelimitMax: null,
      ratelimitDuration: null,
      corsOrigins: null,
      blockNonBrowserUA: null,
      requiredHeaders: null,
      ...m.def.config,
      account: { mode: "enforce", ...m.def.config?.account, enabled: true },
      name: m.def.name,
    },
  }));
  const rules = Object.fromEntries(
    models().map((m) => [
      m.siteKey,
      laneOrder(m.def.rules.map((r) => RULES[r](m.siteKey))),
    ]),
  );
  const item = (kind, value, note, ageHours, ttlDays = 0) => ({
    kind,
    value,
    note,
    added: now - ageHours * HOUR,
    expires: ttlDays ? now - ageHours * HOUR + ttlDays * DAY : null,
  });
  const lists = [
    {
      id: "l_datacenters",
      project: "c4f1a9e27b",
      name: "Datacenter networks",
      description:
        "Cloud and hosting providers that real customers rarely browse from",
      created: day - 80 * DAY,
      items: DATACENTER_ASNS.map(([asn, org], i) =>
        item("asn", String(asn), org, 80 * 24 - i * 7),
      ),
    },
    {
      id: "l_offices",
      project: "c4f1a9e27b",
      name: "Office networks",
      description: "Our own offices and VPN exits",
      created: day - 64 * DAY,
      items: [
        item("cidr", "203.0.113.0/24", "Lisbon office", 64 * 24),
        item("cidr", "198.51.100.0/24", "Berlin office", 50 * 24),
        item("cidr", "2001:db8:4::/48", "Corporate VPN", 31 * 24),
      ],
    },
    {
      id: "l_crawlers",
      project: "c4f1a9e27b",
      name: "Search engines",
      description: "",
      created: day - 46 * DAY,
      kind: "ip",
      url: "https://developers.google.com/static/crawling/ipranges/common-crawlers.json",
      hours: 24,
      refreshed: now - 5 * HOUR,
      items: [
        ...[
          "66.249.64.0/27",
          "66.249.64.32/27",
          "66.249.66.0/27",
          "66.249.79.0/27",
          "2001:4860:4801:10::/64",
          "2001:4860:4801:12::/64",
        ].map((value, i) => ({
          ...item("cidr", value, "", 46 * 24 - i * 90),
          downloaded: true,
        })),
        item("cidr", "157.55.39.0/24", "Bingbot", 12 * 24),
      ],
    },
    {
      id: "l_scripts",
      project: "c4f1a9e27b",
      name: "Scripted clients",
      description: "User agents from HTTP libraries and scrapers",
      created: day - 40 * DAY,
      items: [
        item("ua", "python-requests", "", 40 * 24),
        item("ua", "Go-http-client", "", 40 * 24 - 2),
        item("ua", "Scrapy", "", 33 * 24),
        item("ua", "curl/", "", 21 * 24),
      ],
    },
  ];
  for (const m of models()) {
    if (!m.def.rules.includes("blocklist")) continue;
    const blocked = m.cohorts.find((c) => c.kind === "blocked");
    const project = projectId(m.siteKey);
    const id = `blk_${project}`;
    let list = lists.find((l) => l.id === id);
    if (!list) {
      list = {
        id,
        project,
        name: `Blocked on ${PROJECTS[project] ?? m.def.name}`,
        description: "Created from this key's IP blocking rules",
        created: day - 30 * DAY,
        items: [],
      };
      lists.push(list);
    }
    const held = new Set(list.items.map((i) => `${i.kind}:${i.value}`));
    list.items.push(
      ...[
        ...Array.from({ length: blocked?.U ?? 0 }, (_, i) =>
          item(
            "ip",
            ipOf(blocked, i),
            i ? "" : "Credential stuffing",
            20 * 24 - i * 30,
          ),
        ),
        item(
          "cidr",
          `${blocked.a}.${blocked.b}.0.0/16`,
          "Same hosting range",
          6 * 24,
          30,
        ),
        item("country", "KP", "", 29 * 24),
        item("asn", "9009", "Proxy network", 3 * 24 + 5 - 100 / 60, 30),
      ].filter((i) => !held.has(`${i.kind}:${i.value}`)),
    );
  }
  const webhooks = {
    c4f1a9e27b: [
      {
        id: "wh_3f9a1c2b7d4e",
        name: "#security on Discord",
        service: "discord",
        url: "",
        config: {
          url: "https://discord.com/api/webhooks/1187263511/demo-token-not-real",
        },
        triggers: ["block", "flagged"],
        digest: 300,
        enabled: true,
        created: day - 41 * DAY,
        secret: `whsec_${newBase64Url(24)}`,
      },
      {
        id: "wh_81d07e5ac29f",
        name: "SIEM export",
        url: "https://siem.example.com/ingest/cap",
        triggers: ["all"],
        enabled: false,
        created: day - 12 * DAY,
        secret: `whsec_${newBase64Url(24)}`,
      },
    ],
    "8d03be6f52": [
      {
        id: "wh_5ac2e9017b3d",
        name: "Agent checkouts",
        url: "https://ingest.example.com/cap/agents",
        triggers: ["agent"],
        enabled: true,
        created: day - 18 * DAY,
        secret: `whsec_${newBase64Url(24)}`,
      },
    ],
    "@instance": [
      {
        id: "wh_0b7e44c1d9a2",
        name: "Ops alerts",
        service: "telegram",
        url: "",
        config: { token: "123456:demo-token-not-real", chats: "-1001234567" },
        triggers: ["login_failed", "automation", "security"],
        digest: 0,
        enabled: true,
        created: day - 9 * DAY,
        secret: `whsec_${newBase64Url(24)}`,
      },
    ],
  };
  return {
    v: VERSION,
    keys,
    changes: {
      c4f1a9e27b: [
        {
          at: now - 9.2 * HOUR,
          changes: [
            { field: "hashwxDifficulty", from: 750_000, to: 1_000_000 },
          ],
        },
      ],
    },
    rules,
    lists,
    webhooks,
    deliveries: {},
    apikeys: [
      {
        id: newHex(16),
        name: "Deploy pipeline",
        created: now - 58 * DAY,
        lastUsed: now - 0.2 * DAY,
        siteKeys: null,
        readonly: false,
      },
      {
        id: newHex(16),
        name: "Grafana dashboard",
        created: now - 23 * DAY,
        lastUsed: now - 90_000,
        siteKeys: null,
        readonly: true,
      },
      {
        id: newHex(16),
        name: "Checkout team",
        created: now - 9 * DAY,
        siteKeys: ["8d03be6f52"],
        readonly: false,
        app: { grant: CLAUDE_GRANT, name: "Claude Code" },
      },
    ],
    sessions: [
      {
        token: "7be1f04c92da63",
        created: now - 2 * HOUR,
        expires: now + 7 * DAY - 2 * HOUR,
        seen: now - 4 * 60_000,
        ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
        browser: "Chrome",
        os: "macOS",
        country: "PT",
        ip: "203.0.113.24",
      },
      {
        token: newHex(7),
        created: now - 3 * DAY,
        expires: now + 4 * DAY,
        seen: now - 5 * HOUR,
        ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
        browser: "Safari",
        os: "iOS",
        method: "Passkey",
        country: "GB",
        ip: "198.51.100.77",
      },
      {
        token: newHex(7),
        created: now - 6 * DAY,
        expires: now + DAY,
        seen: now - 2 * DAY,
        ua: "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0",
        browser: "Firefox",
        os: "Linux",
        personId: "mika",
        country: "DE",
        ip: "203.0.113.190",
      },
    ],
    shares: {
      c4f1a9e27b: [
        {
          id: newHex(8),
          name: "Marketing team",
          token: newBase64Url(24),
          created: now - 33 * DAY,
          expires: null,
        },
        {
          id: newHex(8),
          name: "Quarterly review",
          token: newBase64Url(24),
          created: now - 5 * DAY,
          expires: now + 25 * DAY,
        },
      ],
    },
    settings: {
      headers: {
        ipHeader: "CF-Connecting-IP",
        countryHeader: "",
        asnHeader: "",
      },
      ratelimit: { max: 30, duration: 5000 },
      cors: { origins: null },
      filtering: { blockNonBrowserUA: false, requiredHeaders: [] },
      analytics: {
        retentionDays: 0,
        anonymizeDays: 60,
        ipMode: "full",
        logChallenges: true,
      },
      assets: {
        enabled: false,
        autoUpdate: true,
        widget: capAssets.widget,
        wasm: capAssets.wasm,
      },
      assetsCachedAt: null,
      server: {
        webBotAuthHosts: [],
        webhookAllowPrivate: false,
        duckdbMemoryLimit: "256MB",
        duckdbThreads: 2,
        disposableUpdates: true,
        disposableUrl: "",
        ipListUpdates: true,
        eventMap: true,
        eventMapUrl: "",
      },
      proxyAuth: {
        mode: "off",
        header: "X-Cap-Proxy-Secret",
        hasSecret: false,
      },
      ipdb: {
        mode: "dbip",
        cities: true,
        maxmindAccountId: "",
        maxmindKey: "",
        ipinfoToken: "",
        lastUpdated: new Date(now - 3 * DAY - 5 * HOUR).toISOString(),
        country: { exists: true, city: true, size: 126_873_350 },
        asn: { exists: true, size: 9_871_204 },
        loaded: { country: true, asn: true },
        error: null,
      },
    },
    download: null,
  };
}

const load = () => {
  const saved = globalThis.demoSaved;
  return saved?.v === VERSION ? saved : seed();
};

export const state = load();
if (globalThis.demoEmpty) state.keys = [];

let saving = false;
export const save = () => {
  if (saving) return;
  saving = true;
  setTimeout(() => {
    saving = false;
    postMessage({ save: state });
  }, 100);
};

export const about = {
  ver: version,
  bun: "1.5.0",
  capAssets,
};
