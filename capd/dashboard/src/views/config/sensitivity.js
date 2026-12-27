import { ACCOUNT_LIMITS, CODE_LIMIT_FIELDS } from "./form.js";

export const THRESHOLD_FIELDS = Object.keys(ACCOUNT_LIMITS).filter(
  (k) => !CODE_LIMIT_FIELDS.includes(k),
);

const SCORES = ["takeoverScore", "abuseScore", "riskyScore"];
const POINTS = ["fastSolveBot", "agentBot", "verifiedAgentBot"];

export const SENSITIVITY = {
  low: "Low",
  medium: "Medium",
  high: "High",
  custom: "Custom",
};

export const thresholdAt = (k, level) => {
  const [normal, min, max] = ACCOUNT_LIMITS[k];
  if (level === "medium") return normal;
  const up = level === "low";
  const v = SCORES.includes(k)
    ? normal + (up ? 10 : -10)
    : POINTS.includes(k)
      ? Math.round(normal * (up ? 0.5 : 1.5))
      : Math.round(up ? normal * 2 : normal / 2);
  return Math.min(max, Math.max(min, v));
};

export const sensitivityOf = (limits) =>
  ["low", "medium", "high"].find((level) =>
    THRESHOLD_FIELDS.every((k) => Number(limits[k]) === thresholdAt(k, level)),
  ) ?? "custom";
