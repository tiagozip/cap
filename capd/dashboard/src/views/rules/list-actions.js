import { listOf } from "../../../../src/policy/rule-order.js";

export { listOf };

export const actionIn = (r) => (r.enabled === false ? "none" : r.action);

export const rulesOf = (rules, id) => rules.filter((r) => listOf(r) === id);

export const sharedAction = (own) => {
  const active = [...new Set(own.map(actionIn).filter((a) => a !== "none"))];
  return active.length > 1 ? null : (active[0] ?? "none");
};

export const ACCOUNT_KINDS = new Set(["user", "email_domain"]);

export const aboutAccounts = (r) => r.conditions[0].field === "account_list";

export const listOptions = (own, holds) => {
  const accounts = own.length
    ? own.every(aboutAccounts)
    : ACCOUNT_KINDS.has(holds);
  return ["allow", "none", "flag", accounts ? "challenge" : "harder", "block"];
};

const applied = (r, action) =>
  action === "none" || (action === "harder" && aboutAccounts(r))
    ? { ...r, enabled: false }
    : {
        ...r,
        action,
        enabled: true,
        ...(action === "harder" && { factor: r.factor ?? 2 }),
      };

export const withListAction = (rules, list, action) => {
  const own = rulesOf(rules, list.id);
  if (own.length)
    return rules.map((r) => (own.includes(r) ? applied(r, action) : r));
  if (action === "none") return rules;
  return [
    ...rules,
    applied(
      {
        name: list.name.slice(0, 80),
        match: "all",
        conditions: [
          {
            field: ACCOUNT_KINDS.has(list.holds) ? "account_list" : "list",
            op: "in_list",
            value: list.id,
          },
        ],
      },
      action,
    ),
  ];
};
