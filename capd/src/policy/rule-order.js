export const LANES = ["allow", "block", "challenge", "harder", "flag"];

export const ruleConditions = (rule) => [
  ...(rule.conditions ?? []),
  ...(rule.unless ?? []).flatMap((group) => group.conditions ?? []),
];

const ACCOUNT_FLAG =
  /^(account|account_observe|auth|email|factor|leaked|method|signal|trigger):/;

export const isAccountFlag = (c) =>
  c?.field === "flag" && ACCOUNT_FLAG.test(c.value ?? "");

export const isPinnedRule = ({ action, conditions = [] }) =>
  action === "block" &&
  conditions.length === 1 &&
  ["list", "account_list"].includes(conditions[0]?.field) &&
  conditions[0].op === "in_list" &&
  String(conditions[0].value).startsWith("blk_");

const rank = (rule) => (isPinnedRule(rule) ? -1 : LANES.indexOf(rule.action));

export const laneOrder = (rules) => rules.toSorted((a, b) => rank(a) - rank(b));

const exceptionOf = ({ match, conditions }) => {
  const group = { match: match === "any" ? "any" : "all", conditions };
  return { group, id: JSON.stringify(group) };
};

export function orderRules(rules, isAccountRule) {
  const listed = rules.map((rule, at) => ({
    rule,
    at,
    rank: rank(rule),
    account: isAccountRule(rule),
  }));
  const sorted = listed.toSorted((a, b) => a.rank - b.rank || a.at - b.at);
  return sorted.map((x, i) => {
    if (!["allow", "block"].includes(x.rule.action)) return x.rule;
    const unless = [...(x.rule.unless ?? [])];
    const known = new Set(unless.map((g) => exceptionOf(g).id));
    for (const y of sorted.slice(i + 1)) {
      if (
        y.at > x.at ||
        y.account !== x.account ||
        y.rule.enabled === false ||
        y.rule.action === x.rule.action ||
        !["allow", "block"].includes(y.rule.action)
      )
        continue;
      y.exception ??= exceptionOf(y.rule);
      const { group, id } = y.exception;
      if (known.has(id)) continue;
      known.add(id);
      unless.push(group);
    }
    return unless.length === (x.rule.unless?.length ?? 0)
      ? x.rule
      : { ...x.rule, unless };
  });
}

const LIST_FIELDS = ["list", "account_list"];

export const listOf = (r) => {
  const [c, ...rest] = r.conditions ?? [];
  return !rest.length &&
    !r.unless?.length &&
    LIST_FIELDS.includes(c?.field) &&
    c.op === "in_list" &&
    c.value
    ? String(c.value)
    : null;
};
