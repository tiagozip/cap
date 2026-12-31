import { LEVELS } from "../../../../src/policy/levels.js";

export const PRESETS = [
  {
    id: "relaxed",
    name: "Relaxed",
    text: "Flags bots and blocks nothing",
    config: LEVELS.relaxed,
  },
  {
    id: "balanced",
    name: "Balanced",
    text: "Blocks obvious bots, such as Puppeteer and Selenium, and flags the rest, with a puzzle twice as long",
    config: LEVELS.balanced,
  },
  {
    id: "strict",
    name: "Strict",
    text: "Blocks every bot Cap detects, scripted clicks and robotic movement, with a puzzle three times as long as Balanced",
    config: LEVELS.strict,
  },
];
