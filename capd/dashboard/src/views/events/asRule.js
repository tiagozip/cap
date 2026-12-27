import { splitFilter } from "./labels.js";

const FIELDS = {
  ip: "ip",
  country: "country",
  asn: "asn",
  asn_org: "asn_org",
  browser: "browser",
  os: "os",
  platform: "platform",
  origin: "origin",
  lang: "lang",
  fp: "visitor",
  verdict: "verdict",
  agent: "agent",
  agent_confidence: "agent_confidence",
  flag: "flag",
};

export function asRule(filters) {
  const groups = new Map();
  for (const f of filters) {
    const { neg, field, value } = splitFilter(f);
    const to = FIELDS[field];
    if (!to || value.includes("*")) return null;
    if (field === "flag" && /^(rule|metric):/.test(value)) return null;
    const id = `${neg}:${to}`;
    if (!groups.has(id)) groups.set(id, { field: to, neg, values: [] });
    groups
      .get(id)
      .values.push(
        field === "origin" ? value.replace(/^https?:\/\//, "") : value,
      );
  }
  if ([...groups.values()].every((g) => g.neg)) return null;
  const conditions = [];
  for (const { field, neg, values } of groups.values()) {
    if (field === "flag") {
      if (values.length > 1 && !neg) return null;
      for (const value of values)
        conditions.push({ field, op: neg ? "not_has" : "has", value });
    } else if (values.length === 1)
      conditions.push({ field, op: neg ? "neq" : "eq", value: values[0] });
    else if (field === "asn" || values.some((v) => v.includes(",")))
      return null;
    else conditions.push({ field, op: neg ? "not_in" : "in", value: values });
  }
  return {
    name: "",
    enabled: true,
    match: "all",
    action: "block",
    conditions,
  };
}
