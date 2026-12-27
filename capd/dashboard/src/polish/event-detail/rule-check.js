import { conditionParts, groupText } from "../../views/rules/rules.js";
import {
  appliesTo,
  compileRule,
  isListField,
  listIdsOf,
  stageOf,
} from "../protection/impact.js";

const FINAL = new Set(["allow", "block"]);

export const checkable = (rule) => stageOf(rule) !== "account";

export const listsFor = (rules) => [...new Set(rules.flatMap(listIdsOf))];

const tooEarly = (rule, event) =>
  stageOf(rule) === "redeem" && event.type === "challenge";

export const SHORTENED = /(^\d+\.\d+\.\d+\.0|^[\da-f:]+::)$/;

const groupOf = ({ match, conditions }, action, event, lists) => {
  const rows = conditions.map((c) => {
    const { test } = compileRule(
      { match: "all", action, conditions: [c] },
      lists,
    );
    const ok = test ? test(event) : null;
    const byIp = c.field === "ip" || lists[c.value]?.ips?.size > 0;
    const unsure =
      byIp && SHORTENED.test(event.ip) && ok === /^(neq|not_)/.test(c.op);
    return { condition: c, ok: unsure ? null : ok };
  });
  const oks = rows.map((r) => r.ok);
  const matched =
    match === "any"
      ? oks.includes(true) || (oks.includes(null) ? null : false)
      : oks.includes(false)
        ? false
        : oks.includes(null)
          ? null
          : true;
  return { rows, matched };
};

const verdictOf = (rule, event, lists) => {
  const { rows, matched } = groupOf(rule, rule.action, event, lists);
  if (matched === false) return { rows, matched };
  const strictness = rule.action === "allow" ? "block" : "allow";
  const groups = (rule.unless ?? [])
    .filter((group) => appliesTo(group, event))
    .map((group) => ({
      group,
      matched: groupOf(group, strictness, event, lists).matched,
    }));
  const except = groups.find((g) => g.matched)?.group;
  if (except) return { rows, matched: false, except };
  return {
    rows,
    matched: groups.some((g) => g.matched === null) ? null : matched,
  };
};

export function checkRule(rule, rules, event, lists, named) {
  const seen = { ...event, flags: event.flags ?? [] };
  if (tooEarly(rule, seen)) return { early: true, rows: [] };
  const { rows, matched, except } = verdictOf(rule, seen, lists);
  const first =
    matched === false
      ? null
      : rules
          .slice(0, rules.indexOf(rule))
          .find(
            (r) =>
              r.enabled &&
              FINAL.has(r.action) &&
              checkable(r) &&
              !tooEarly(r, seen) &&
              verdictOf(r, seen, lists).matched,
          );
  return {
    matched,
    first,
    except: except && groupText(except, named),
    rows: rows.map(({ condition: c, ok }) => ({
      ...conditionParts(c, named),
      ok,
      name: c.field,
      actual:
        c.field === "flag" || isListField(c.field) || ok == null
          ? undefined
          : c.field === "visitor"
            ? seen.fp
            : seen[c.field],
    })),
  };
}
