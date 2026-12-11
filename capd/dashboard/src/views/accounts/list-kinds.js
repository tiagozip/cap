import { COUNT_LABELS } from "../../polish/lists-hooks/entries.js";

export const HOLDS = {
  user: { label: "Users", noun: ["user", "users"], entry: "account" },
  device: { label: "Devices", noun: ["device", "devices"], entry: "visitor" },
  ip: { label: "IPs", noun: ["IP", "IPs"], entry: "ip" },
};

export const ENTRY_NOUNS = {
  ...COUNT_LABELS,
  account: ["user", "users"],
  visitor: ["device", "devices"],
};

const nf = new Intl.NumberFormat();

export const count = (n, [one, many]) =>
  `${nf.format(n)} ${n === 1 ? one : many}`;

export const holdsLabel = (holds) => {
  if (HOLDS[holds]) return HOLDS[holds].label;
  const many = ENTRY_NOUNS[holds]?.[1];
  return many ? `${many[0].toUpperCase()}${many.slice(1)}` : "Mixed";
};

export const holdsNoun = (holds) =>
  HOLDS[holds]?.noun ?? ENTRY_NOUNS[holds] ?? ["entry", "entries"];

export const sameNames = (lists) => {
  const seen = {};
  for (const l of lists) seen[l.name] = (seen[l.name] ?? 0) + 1;
  return new Set(Object.keys(seen).filter((n) => seen[n] > 1));
};

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export const createdOn = (ts) => (ts ? `created ${dateFmt.format(ts)}` : "");

const EFFECTS = {
  block: (t) => `denies ${t}`,
  allow: (t) => `allows ${t}`,
  flag: (t) => `flags ${t}`,
  harder: (t) => `gives ${t} a harder puzzle`,
  challenge: (t) => `asks ${t} for a code`,
};

export const ruleEffect = (rule) =>
  (EFFECTS[rule.action] ?? ((t) => `matches ${t}`))(
    rule.op === "not_in_list" ? "everything not on it" : "what's on it",
  );
