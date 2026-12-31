const DIFFICULTY = 3_000_000;
const FACTOR = 3;
const MAX_COUNT = 500;

export const strictActive = (until) => Number(until) > Date.now();

export const strictConfig = (config) => ({
  ...config,
  hashwxDifficulty: Math.max(DIFFICULTY, Number(config.hashwxDifficulty) || 0),
  challengeCount: Math.min(
    MAX_COUNT,
    (Number(config.challengeCount) || 80) * FACTOR,
  ),
  instrumentation: true,
  blockAutomatedBrowsers: true,
  obviousBots: null,
  detectAutomatedInteractions: true,
  blockAutomatedInteractions: true,
  behavior: "block",
  allowVerifiedAgents: false,
  bypass: [],
  harder: [],
  ignore: [],
});
