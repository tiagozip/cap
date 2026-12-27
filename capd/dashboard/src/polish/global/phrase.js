import { countryNames } from "../../lib/geo.js";
import { parseTarget } from "../key-settings/target.js";
import { plain } from "./match.js";

const LEAD = /^(block|ban|deny|unblock|unban|allow)\s+(.+)$/i;
const TRAIL = /^(.+?)\s+(block|ban|unblock|unban)$/i;
const WHY =
  /\b(why|was|is|were|did|does|this|that|the|get|gets|got|getting|being|be|blocked|block|by|cap|from|visitor|ip|user|someone)\b|[?!]/gi;
const FILLER =
  /^(?:(?:all|the|an?|ip|ips|country|network|asn|traffic|visitors|everyone|from|address)\s+)+/i;

const VERBS = {
  block: "block",
  ban: "block",
  deny: "block",
  unblock: "unblock",
  unban: "unblock",
  allow: "unblock",
};

export function readPhrase(query) {
  const q = query.trim();
  if (/^why\b/i.test(q) || /\bblocked\b/i.test(q))
    return {
      verb: "why",
      rest: q.replace(WHY, " ").replace(/\s+/g, " ").trim(),
    };
  const lead = q.match(LEAD);
  const trail = !lead && q.match(TRAIL);
  if (!lead && !trail) return { verb: null, rest: q };
  const verb = lead ? lead[1] : trail[2];
  const rest = lead ? lead[2] : trail[1];
  return {
    verb: VERBS[verb.toLowerCase()],
    rest: rest.replace(FILLER, "").trim(),
  };
}

export const targetId = ({ type, value }) =>
  `${type}:${String(value)
    .replace(/^AS(?=\d+$)/i, "")
    .toLowerCase()}`;

const country = (code, exact) => ({
  type: "country",
  value: code,
  name: countryNames[code],
  filter: `country:${code}`,
  exact,
});

export function findTargets(text, { networks = [], short = false } = {}) {
  const q = text.trim();
  if (!q) return [];
  const t = parseTarget(q);
  if (t?.type === "ip")
    return [{ ...t, name: t.value, filter: `ip:${t.value}`, exact: true }];
  if (t?.type === "cidr") return [{ ...t, name: t.value, exact: true }];
  if (/^as\d{1,10}$/i.test(q))
    return [
      {
        type: "asn",
        value: t.value,
        name: t.value,
        filter: `asn:${t.value.slice(2)}`,
        exact: true,
      },
    ];
  const out = [];
  if (t?.type === "country" && (q.length > 2 || short))
    out.push(country(t.value, true));
  const wanted = plain(q);
  if (wanted.length > 2) {
    for (const [code, name] of Object.entries(countryNames))
      if (
        out.length < 2 &&
        code !== out[0]?.value &&
        plain(name).startsWith(wanted)
      )
        out.push(country(code, false));
    for (const n of networks
      .filter(
        (n) =>
          n.asn &&
          plain(n.name)
            .split(/[^\p{L}\p{N}]+/u)
            .some((w) => w.startsWith(wanted) || plain(n.name) === wanted),
      )
      .slice(0, 3))
      out.push({
        type: "asn",
        value: `AS${n.asn}`,
        name: n.name,
        filter: `asn:${n.asn}`,
        exact: plain(n.name) === wanted,
        seen: n.n,
      });
  }
  return out;
}
