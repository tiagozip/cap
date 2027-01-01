import { LEVELS } from "../../../../src/policy/levels.js";

export const PRESETS = [
  {
    id: "relaxed",
    name: "Relaxed",
    text: "Flags bots without blocking them",
    config: LEVELS.relaxed,
  },
  {
    id: "balanced",
    name: "Balanced",
    text: "Blocks obvious bots and flags the rest",
    config: LEVELS.balanced,
  },
  {
    id: "strict",
    name: "Strict",
    text: "Blocks disguised bots too, with longer puzzles",
    config: LEVELS.strict,
  },
];
