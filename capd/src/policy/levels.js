export const LEVELS = {
  relaxed: {
    protocol: "hashwx",
    hashwxDifficulty: 500_000,
    instrumentation: true,
    obviousBots: null,
    blockAutomatedBrowsers: false,
    blockAutomatedInteractions: false,
    behavior: "off",
    blockAgents: "off",
    sha256Fallback: true,
  },
  balanced: {
    protocol: "hashwx",
    hashwxDifficulty: 1_000_000,
    instrumentation: true,
    obviousBots: "block",
    blockAutomatedBrowsers: false,
    blockAutomatedInteractions: false,
    behavior: "report",
    blockAgents: "off",
    sha256Fallback: false,
  },
  strict: {
    protocol: "hashwx",
    hashwxDifficulty: 3_000_000,
    instrumentation: true,
    obviousBots: null,
    blockAutomatedBrowsers: true,
    blockAutomatedInteractions: true,
    behavior: "block",
    sha256Fallback: false,
  },
};

const FIELDS = [
  "instrumentation",
  "obviousBots",
  "blockAutomatedBrowsers",
  "detectAutomatedInteractions",
  "blockAutomatedInteractions",
  "behavior",
  "blockAgents",
  "allowVerifiedAgents",
  "protocol",
  "hashwxDifficulty",
  "sha256Fallback",
];

export const levelConfig = (body) => ({
  ...LEVELS[body.level],
  ...(body.instrumentation === false && { behavior: "off" }),
  ...Object.fromEntries(
    FIELDS.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]),
  ),
});
