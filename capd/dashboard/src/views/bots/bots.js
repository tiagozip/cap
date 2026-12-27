import { laneOrder } from "../../../../src/policy/rule-order.js";
import { api } from "../../lib/api.js";
import { setRuleNames } from "../../lib/catalog.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { pooled } from "../accounts/selection.js";
import { ruleCache } from "../rules/draft.svelte.js";
import { DAY, dayFmt } from "./days.js";

const TELLS = [
  ["geometry_quantized", "Looks like Camoufox"],
  ["juggler_package", "Playwright's Firefox"],
  ["document_intercepted", "Looks like Patchright"],
  ["stealth_patches", "Stealth plugin"],
  ["stealth_descriptors", "Stealth plugin"],
  ["automation_globals", "Automation variables"],
  ["html_automation_attr", "Automation tags"],
  ["webdriver_true", "Says it's automated"],
  ["webdriver_stripped", "Hides automation"],
  ["viewport_override", "Fake window size"],
  ["headless_token", "Headless browser"],
  ["chrome_object_missing", "Missing parts of Chrome"],
  ["gecko_contradiction", "Fake Firefox"],
  ["cdp_console_trap", "DevTools attached"],
  ["devtools_globals", "DevTools variables"],
  ["injected_globals", "Injected variables"],
  ["native_tamper", "Patched browser functions"],
  ["navigator_order", "Edited navigator"],
  ["attach_shadow_patched", "Patched attachShadow"],
  ["signals_bot", "Failed browser checks"],
];

export const tells = (marks) => [
  ...new Set(
    TELLS.filter(([m]) => marks.includes(m)).map(([, words]) => words),
  ),
];

export const isStopped = (bot) => !!(bot.block || bot.setting);
export const getsThrough = (bot) => !isStopped(bot) && bot.passed > 0;

export const guiseName = (g) => {
  const browser =
    g.browser === "HeadlessChrome"
      ? "Headless Chrome"
      : (g.browser ?? "Unknown browser");
  return g.os ? `${browser} on ${g.os}` : browser;
};

export const STATUS = {
  new: { label: "New", tone: "brand" },
  back: { label: "Back", tone: "warning" },
};

export const blockRule = (bot, seconds) => ({
  name: `Block ${bot.name}`,
  enabled: true,
  match: "all",
  action: "block",
  conditions: bot.marks.map((value) => ({ field: "flag", op: "has", value })),
  ...(seconds && { expires: Date.now() + seconds * 1000 }),
});

const CARRIER_ASNS = new Set([6167, 20057, 21928, 22394, 45609, 55836]);
const CARRIER =
  /\b(mobile|mobility|mobil|wireless|cellular|celular|cellco|movil(es)?|móvil(es)?)\b/i;

export const isCarrier = ({ asn, org }) =>
  CARRIER_ASNS.has(Number(asn)) || CARRIER.test(org ?? "");

const rewrite = async (siteKey, change) => {
  const current = await api("GET", `/keys/${siteKey}/rules`);
  if (!Array.isArray(current))
    return { siteKey, error: current?.error || "Couldn't load the rules" };
  const rules = current.map(({ stage, ...rule }) => rule);
  const res = await api("PUT", `/keys/${siteKey}/rules`, {
    rules: change(rules),
    base: current,
  });
  if (!res?.success)
    return { siteKey, error: res?.error || "Couldn't save the rule" };
  ruleCache.delete(siteKey);
  if (siteKey === app.key?.siteKey) setRuleNames(siteKey, res.rules);
  const known = new Set(rules.map((r) => r.id));
  return { siteKey, id: res.rules.find((r) => !known.has(r.id))?.id };
};

export const addRule = async (keys, rule) => {
  const done = await pooled(keys, (siteKey) =>
    rewrite(siteKey, (rules) => laneOrder([...rules, rule])),
  );
  return {
    added: done.filter((d) => !d.error),
    failed: done.filter((d) => d.error),
  };
};

export const dropRule = async (added) => {
  const done = await pooled(added, ({ siteKey, id }) =>
    rewrite(siteKey, (rules) => rules.filter((r) => r.id !== id)),
  );
  return done.filter((d) => d.error);
};

export const stoppedSpan = ({ since, from }) =>
  since == null || since < from
    ? `in the past ${Math.max(1, Math.round((Date.now() - from) / DAY))} days`
    : `since ${dayFmt.format(since)}`;
