import { api, qs } from "../../../lib/api.js";
import { app, keyHref, setQuery } from "../../../lib/state.svelte.js";

export const details = $state({ id: null });

let pending;
export const loadRuleCode = () => {
  pending ??= import("virtual:cap-rule-code").then(
    (m) => m.default,
    (error) => {
      pending = null;
      throw error;
    },
  );
  return pending;
};

const FRESH = 10_000;
let ahead = null;

export const ruleOf = (row) =>
  row.rules?.length === 1 && row.filter ? row.rules[0].id : null;

const askMatches = (filter, range) => {
  const site = `/keys/${app.key.siteKey}`;
  const top = `${site}/analytics/top${qs({ range, f: [filter], dims: "country,asn_org,browser", limit: 3 })}`;
  if (ahead?.top !== top || Date.now() - ahead.at > FRESH)
    ahead = {
      top,
      at: Date.now(),
      answer: Promise.all([
        api("GET", `${site}/rules/stats${qs({ range })}`),
        api("GET", top),
      ]),
    };
  return ahead.answer;
};

export const loadMatches = (filter, range) => {
  const answer = askMatches(filter, range);
  ahead = null;
  return answer;
};

export const preloadDetails = (row) => {
  loadRuleCode().catch(() => {});
  if (ruleOf(row)) askMatches(row.filter, "7d");
};

export const showDetails = (id) => {
  details.id = id;
  setQuery(`rule=${encodeURIComponent(id)}`);
};

export const idOf = (row) => {
  if (row.flag) return row.flag;
  if (row.rules) return row.rules.length === 1 ? row.rules[0].id : null;
  if (row.id.startsWith("signal:")) return row.id.slice(7);
  return row.id.startsWith("agent:") ? row.id : null;
};

export const eventsHref = (row, range = "7d") =>
  row.filter
    ? `${keyHref("events", [row.filter, `range:${range}`].flat())}${row.wide ? "&keys=all" : ""}`
    : null;

const PASTED = ["name", "match", "conditions", "unless", "action", "factor"];
const LINE = 56;

const write = (value, indent = "") => {
  const flat = JSON.stringify(value, null, 1)
    .replace(/\n\s*/g, " ")
    .replace(/^\[ | \]$/g, (end) => end.trim());
  const deep = Object.values(value ?? {}).some(
    (v) => typeof v === "object" && Object.keys(v).length,
  );
  if (typeof value !== "object" || (!deep && flat.length <= LINE)) return flat;
  const inner = `${indent}  `;
  const list = Array.isArray(value);
  const body = Object.entries(value)
    .map(
      ([name, v]) =>
        `${inner}${list ? "" : `${JSON.stringify(name)}: `}${write(v, inner)}`,
    )
    .join(",\n");
  return list ? `[\n${body}\n${indent}]` : `{\n${body}\n${indent}}`;
};

export const ruleJson = (rules) => {
  const kept = rules.map((rule) =>
    Object.fromEntries(
      PASTED.filter(
        (name) =>
          rule[name] != null &&
          !(name === "unless" && !rule.unless.length) &&
          !(name === "factor" && rule.action !== "harder"),
      ).map((name) => [name, rule[name]]),
    ),
  );
  return write(kept.length > 1 ? kept : kept[0]);
};
