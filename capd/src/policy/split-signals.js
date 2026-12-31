export const SPLIT_SIGNALS = {
  stealth_patches: ["iframe_patched", "chrome_runtime_forged"],
  devtools_globals: ["devtools_variable", "event_trust_forged"],
  signals_bot: [
    "node_process",
    "frame_webdriver",
    "math_random_fixed",
    "framework_globals",
    "automation_stack",
    "signals_missing",
  ],
  signals_bot_hints: [
    "embedded_browser",
    "stripped_browser",
    "attack_tool_globals",
  ],
  signals_tamper: [
    "navigator_patched",
    "user_agent_changed",
    "plugin_prototypes_forged",
    "signal_check_threw",
  ],
};

export const SPLIT_LABELS = {
  stealth_patches: "Stealth plugin patches found",
  devtools_globals: "DevTools variables or forged event trust",
  signals_bot: "Failed browser checks",
  signals_bot_hints: "Embedded browser, missing APIs or attack tools",
  signals_tamper: "Patched navigator values or forged prototypes",
};

const SPLIT_FROM = new Map(
  Object.entries(SPLIT_SIGNALS).flatMap(([old, parts]) =>
    parts.map((part) => [part, old]),
  ),
);

export const partsOf = (id) => [id, ...(SPLIT_SIGNALS[id] ?? [])];

export const withSplit = (flags) => {
  const old = new Set(
    flags.map((f) => SPLIT_FROM.get(f)).filter((f) => f && !flags.includes(f)),
  );
  return old.size ? [...flags, ...old] : flags;
};

export const splitActions = (actions) => {
  if (!actions) return {};
  const old = Object.keys(actions).filter((id) =>
    Object.hasOwn(SPLIT_SIGNALS, id),
  );
  if (!old.length) return actions;
  const out = { ...actions };
  for (const id of old) {
    delete out[id];
    for (const part of SPLIT_SIGNALS[id]) out[part] ??= actions[id];
  }
  return out;
};
