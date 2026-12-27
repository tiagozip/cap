import { RULE_FIELDS } from "virtual:cap-demo-server";
import {
  isAccountFlag,
  ruleConditions,
} from "../../../capd/src/policy/rule-order.js";
import { strictConfig } from "../../../capd/src/strict.js";
import { DAY, modelFor, setTimeline } from "./model.js";
import { save, state } from "./store.js";

const CONFIG = [
  "agentActions",
  "allowVerifiedAgents",
  "behavior",
  "behaviorThreshold",
  "blockAgents",
  "blockAutomatedBrowsers",
  "blockNonBrowserUA",
  "bypass",
  "harder",
  "hashwxDifficulty",
  "ignore",
  "instrumentation",
  "obviousBots",
  "requiredHeaders",
  "signalActions",
];
const KEPT = 40;
const PAST = 41 * DAY;

export const isAccountRule = (rule) =>
  rule.conditions.some(
    (c) =>
      RULE_FIELDS[c.field]?.stage === "account" ||
      isAccountFlag(c) ||
      c.field.startsWith("metric:"),
  );

const policyAt = (key, at, rules, change) => {
  const config =
    key.strictUntil > at && at >= Date.now() - 1000
      ? strictConfig(key.config)
      : key.config;
  const live = rules.filter((r) => r.enabled !== false && !isAccountRule(r));
  const used = new Set(
    live.flatMap((r) =>
      ruleConditions(r)
        .filter((c) => c.field === "list")
        .map((c) => c.value),
    ),
  );
  return {
    at,
    rules: live.map(({ id, match, action, factor, conditions, unless }) => ({
      id,
      match,
      action,
      factor,
      conditions,
      unless,
    })),
    config: {
      ...Object.fromEntries(CONFIG.map((k) => [k, config[k] ?? null])),
      blockNonBrowserUA:
        config.blockNonBrowserUA ??
        state.settings.filtering?.blockNonBrowserUA ??
        false,
      ...(change && at < change.at && { [change.field]: change.from }),
    },
    lists: Object.fromEntries(
      state.lists
        .filter((l) => used.has(l.id))
        .map((l) => [
          l.id,
          l.items
            .filter(
              (i) =>
                (i.added ?? 0) <= at &&
                (!i.expires || i.expires > at) &&
                i.kind !== "visitor",
            )
            .map(({ kind, value }) => ({ kind, value })),
        ]),
    ),
  };
};

const same = (a, b) =>
  JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });

const itemTimes = () =>
  state.lists.flatMap((l) => l.items.flatMap((i) => [i.added, i.expires]));

const seedTimeline = (key, revisions, now) => {
  const change = state.changes?.[key.siteKey]?.[0]?.changes[0];
  const seeded = change && {
    ...change,
    at: state.changes[key.siteKey][0].at,
  };
  const start = now - PAST;
  const times = [
    start,
    ...revisions.map((r) => r.at),
    ...itemTimes(),
    ...(seeded ? [seeded.at] : []),
  ].filter((at) => at >= start && at <= now);
  return [...new Set(times)]
    .sort((a, b) => a - b)
    .map((at) => {
      const { rules } = revisions.findLast((r) => r.at <= at) ?? revisions[0];
      return policyAt(key, at, rules, seeded);
    });
};

const thin = (timeline) =>
  timeline.filter((p, i) => !i || !same(p, timeline[i - 1]));

export function syncPolicy(key, revisions) {
  const model = modelFor(key.siteKey);
  if (!model) return;
  const now = Date.now();
  state.policy ??= {};
  const past = (
    state.policy[key.siteKey] ?? seedTimeline(key, revisions, now)
  ).filter((p) => p.at <= now);
  const rules = state.rules[key.siteKey] ?? [];
  const ahead = [...new Set([key.strictUntil, ...itemTimes()])]
    .filter((at) => at > now)
    .sort((a, b) => a - b);
  const timeline = thin([
    ...past,
    ...[now, ...ahead].map((at) => policyAt(key, at, rules)),
  ]);
  if (timeline.length > KEPT) timeline.splice(1, timeline.length - KEPT);
  const before = JSON.stringify(state.policy[key.siteKey]);
  state.policy[key.siteKey] = timeline;
  if (model.templates.length && before === JSON.stringify(timeline)) return;
  setTimeline(model, timeline);
  save();
}
