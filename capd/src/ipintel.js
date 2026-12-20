import { ipInCidr, isIp, parseCidr } from "./policy/ip.js";

export const IP_KINDS = ["datacenter", "tor", "vpn", "proxy"];

const DATACENTER_ASNS = [
  16509, 14618, 15169, 19527, 396982, 8075, 14061, 20473, 24940, 213230, 16276,
  63949, 12876, 51167, 31898, 36352, 46606, 62240, 53667, 45102, 37963, 132203,
  45090, 136907, 55990, 197540, 8560, 47583, 202425, 49981, 30633, 60781, 28753,
  40676, 29802, 54290, 22612, 8100, 25820, 34665, 216368, 206728, 205090, 43350,
  49505, 9009, 60068, 212238,
];
const VPN_ASNS = [9009, 60068, 212238, 39351, 136787, 147049, 13335, 36183];
const TOR_ASNS = [205100, 60729, 198093, 396507, 208323, 210731];
const TOR_CIDRS = ["185.220.100.0/22", "171.25.193.0/24", "23.129.64.0/24"];

const ORG_PATTERNS = [
  [/\bvpn\b/i, "vpn"],
  [/\btor\b|torservers/i, "tor"],
  [/prox(y|ies)/i, "proxy"],
  [
    /hosting|data ?cent(er|re)|\bvps\b|colocation|dedicated|\bservers?\b|\bcloud\b/i,
    "datacenter",
  ],
];

const PROXY_HEADERS = [
  "proxy-connection",
  "x-proxy-id",
  "x-bluecoat-via",
  "x-proxyuser-ip",
];

const builtinAsns = new Map();
for (const [kind, list] of [
  ["datacenter", DATACENTER_ASNS],
  ["vpn", VPN_ASNS],
  ["tor", TOR_ASNS],
])
  for (const asn of list)
    builtinAsns.set(asn, [...(builtinAsns.get(asn) ?? []), kind]);

const builtinCidrs = TOR_CIDRS.map((c) => [parseCidr(c), "tor"]);

let extra = { ips: new Map(), cidrs: [], asns: new Map() };

export function setIntel(entries) {
  const next = { ips: new Map(), cidrs: [], asns: new Map() };
  const add = (map, key, kind) =>
    map.set(key, [...new Set([...(map.get(key) ?? []), kind])]);
  for (const [kind, raw] of entries) {
    if (!IP_KINDS.includes(kind)) continue;
    const value = String(raw ?? "").trim();
    const asn = /^(AS)?(\d+)$/i.exec(value);
    if (asn) add(next.asns, Number(asn[2]), kind);
    else if (value.includes("/")) {
      const parsed = parseCidr(value);
      if (parsed) next.cidrs.push([parsed, kind]);
    } else if (isIp(value)) add(next.ips, value.toLowerCase(), kind);
  }
  extra = next;
  return next.ips.size + next.cidrs.length + next.asns.size;
}

export function parseIntel(text, kind) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => (kind ? [kind, l] : l.split(/\s+/)));
}

export function ipKinds({ ip, asn, asn_org, country } = {}, headers) {
  const kinds = new Set();
  if (country === "T1") kinds.add("tor");
  const addr = String(ip ?? "").toLowerCase();
  const n = Number(asn) || 0;
  for (const k of builtinAsns.get(n) ?? []) kinds.add(k);
  for (const k of extra.asns.get(n) ?? []) kinds.add(k);
  for (const k of extra.ips.get(addr) ?? []) kinds.add(k);
  for (const [cidr, k] of [...builtinCidrs, ...extra.cidrs])
    if (ipInCidr(addr, cidr)) kinds.add(k);
  if (asn_org && !/^AS\d+$/i.test(asn_org))
    for (const [re, k] of ORG_PATTERNS) if (re.test(asn_org)) kinds.add(k);
  if (PROXY_HEADERS.some((h) => headers?.has?.(h))) kinds.add("proxy");
  return IP_KINDS.filter((k) => kinds.has(k));
}
