import {
  BLOCKED_WITH,
  HARDER_FACTOR,
  OBVIOUS_BOT,
} from "../../../../src/policy/signals.js";
import { PRESETS } from "../config/presets.js";

export { BLOCKED_WITH, HARDER_FACTOR, OBVIOUS_BOT };

const ACTIONS = ["allow", "off", "report", "harder", "block"];

export const DEFAULTS = [
  {
    id: "obvious",
    title: "Obvious bots",
    examples: ["Puppeteer", "Selenium"],
    hover: "Browsers that say they're automated",
    options: ACTIONS,
  },
  {
    id: "automation",
    title: "Disguised bots",
    examples: ["Camoufox", "Stealth plugins"],
    hover: "Browsers that hide or contradict what they are",
    options: ACTIONS,
  },
  {
    id: "scripted",
    title: "Scripted clicks",
    hover: "Clicks and key presses sent by code",
    options: ACTIONS,
  },
  {
    id: "behavior",
    title: "Robotic movement",
    hover: "Mouse paths and typing rhythm",
    options: ACTIONS,
  },
  {
    id: "agents",
    title: "All agents",
    hover: "Applies to every agent you haven't set below",
    options: ACTIONS,
  },
];

export const EXAMPLES = {
  geo_spoofed: ["GeoSpoof"],
  timezone_faked: ["Spoof Timezone"],
  location_faked: ["Location Guard"],
  user_agent_faked: ["User-Agent Switcher", "Random User-Agent"],
  canvas_altered: ["Brave", "CanvasBlocker"],
  canvas_noise: ["LibreWolf", "Tor Browser"],
  canvas_patched: ["Canvas Fingerprint Defender"],
  cores_masked: ["DuckDuckGo"],
  gpu_masked: ["Brave", "LibreWolf", "WebGL Fingerprint Defender"],
  audio_altered: [
    "Brave",
    "CanvasBlocker",
    "AudioContext Fingerprint Defender",
  ],
  font_sizes_patched: ["Font Fingerprint Defender"],
  clock_rounded: ["Tor Browser", "LibreWolf"],
  timezone_country_mismatch: ["Proton VPN", "NordVPN", "LibreWolf"],
};

export const toolTags = (names) =>
  names?.map((name) => ({ text: name, tool: name }));

const AGENTS = {
  allow: "allow",
  ignore: "off",
  off: "report",
  harder: "harder",
};
const AGENT_VALUES = { off: "ignore", report: "off" };

export const actionOf = (form, id) =>
  id === "agents" ? (AGENTS[form.agents] ?? "block") : form[id];

export const withAction = (saved, id, action) => ({
  [id]:
    id !== "agents"
      ? action
      : action !== "block"
        ? (AGENT_VALUES[action] ?? action)
        : saved.agents in AGENTS
          ? "identified"
          : saved.agents,
});

const presetForm = ({ config: c }, form) => ({
  protocol: c.protocol,
  hashwxDifficulty: c.hashwxDifficulty,
  sha256Fallback: c.sha256Fallback,
  obvious: c.obviousBots ?? (c.blockAutomatedBrowsers ? "block" : "report"),
  automation: c.blockAutomatedBrowsers ? "block" : "report",
  scripted: c.blockAutomatedInteractions
    ? "block"
    : form.scripted === "off"
      ? "off"
      : "report",
  behavior: c.behavior,
  agents: c.blockAgents ?? form.agents,
  signedAgents: false,
});

export const levelForm = (id, form) =>
  presetForm(
    PRESETS.find((p) => p.id === id),
    form,
  );

const TRACKED = [
  "protocol",
  "hashwxDifficulty",
  "obvious",
  "automation",
  "scripted",
  "behavior",
  "agents",
  "signedAgents",
];

const changesFrom = (id, form) => {
  const base = levelForm(id, form);
  return TRACKED.filter((k) => String(base[k]) !== String(form[k]));
};

export const matchingLevel = (form) =>
  PRESETS.find((p) => !changesFrom(p.id, form).length)?.id;

const steps = (from, to, by) =>
  Array.from({ length: (to - from) / by }, (_, i) => from + i * by);

export const DIFFICULTIES = [
  ...steps(50_000, 1_000_000, 50_000),
  ...steps(1_000_000, 2_000_000, 100_000),
  ...steps(2_000_000, 5_000_000, 250_000),
  ...steps(5_000_000, 10_000_000, 500_000),
  ...steps(10_000_000, 23_000_000, 1_000_000),
  22_500_000,
];

export const difficultyStep = (difficulty) =>
  DIFFICULTIES.reduce(
    (best, d, i) =>
      Math.abs(d - difficulty) < Math.abs(DIFFICULTIES[best] - difficulty)
        ? i
        : best,
    0,
  );

const seconds = (rate, difficulty) => {
  const s = Number(difficulty) / rate;
  return s < 10 ? Number(s.toFixed(1)) : Math.round(s);
};
export const laptopTime = (d) => seconds(1_480_000, d);
export const phoneTime = (d) => seconds(600_000, d);
