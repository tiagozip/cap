import { dateFmt, minuteFmt } from "../../lib/format.js";

export const PROVIDERS = [
  ["claude", "Claude API"],
  ["claude-code", "Claude Code"],
  ["codex", "Codex"],
  ["compatible", "Other"],
];
export const CLIS = { "claude-code": "claude", codex: "codex" };
export const MODELS = [
  ["claude-opus-5-6", "Claude Opus 5.6"],
  ["claude-sonnet-5-6", "Claude Sonnet 5.6"],
  ["claude-haiku-5-5", "Claude Haiku 5.5"],
];
export const EFFORTS = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
];
export const DECISIONS = {
  block: { icon: "ban", name: "Block", done: "Blocked" },
  challenge: {
    icon: "passcode",
    name: "Ask for a code",
    done: "Asked for a code",
  },
  allow: { icon: "shieldCheck", name: "Mark safe", done: "Marked safe" },
  unsure: { icon: "eye", name: "Unsure", done: "Unsure" },
};

const NAMES = Object.fromEntries(MODELS);

export const providerName = (id) =>
  PROVIDERS.find(([p]) => p === id)?.[1] ?? id;
export const modelName = (model) => NAMES[model] ?? model;
export const startedAt = (ts) =>
  `${dateFmt.format(ts)}, ${minuteFmt.format(ts)}`;
export const runHref = (siteKey, id, account) =>
  `/keys/${siteKey}/review/${id}${account ? `?user=${account}` : ""}`;
