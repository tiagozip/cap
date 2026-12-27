const DAY = 24 * 3_600_000;
const start = Date.UTC(2026, 0, 5);
const iso = (t) => new Date(t).toISOString();
const soon = () => Date.now() + 9 * DAY;

const NAMES = [
  "United States",
  "Germany",
  "United Kingdom",
  "India",
  "Brazil",
  "France",
  "Japan",
  "Canada",
];

const breakdown = NAMES.map((value, i) => ({
  value,
  name: value,
  n: Math.round(900 / (1 + i * 0.6)),
  blocked: 20,
  flagged: 10,
}));

export const samples = {
  breakdown,
  apiKeys: [
    {
      id: "sample-1",
      name: "deploy script",
      created: iso(start),
      siteKeys: null,
      readonly: false,
    },
    {
      id: "sample-2",
      name: "read-only reports",
      created: iso(start),
      siteKeys: ["0000000000"],
      readonly: true,
    },
  ],
  sessions: [
    { token: "AAAAAAAAAAAAAA", expires: iso(soon()) },
    { token: "BBBBBBBBBBBBBB", expires: iso(soon()) },
  ],
  storage: {
    status: {
      backend: "duckdb",
      configured: "duckdb",
      healthy: true,
      lastError: null,
      buffered: 0,
      dropped: 0,
      info: { events: 136_000, bytes: 56_000_000 },
    },
    form: {
      retentionDays: 0,
      anonymizeDays: 60,
      ipMode: "full",
      logChallenges: true,
    },
  },
  widgetFiles: {
    enabled: false,
    autoUpdate: true,
    widget: "0.1.63",
    wasm: "0.0.8",
    builtWith: { widget: "0.1.63", wasm: "0.0.8" },
    source: "https://cdn.jsdelivr.net",
    cached: null,
    updating: false,
    error: null,
  },
  about: { ver: "3.1.17", bun: "1.3.12" },
};
