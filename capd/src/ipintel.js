import { cidrIndex, isIp, parseCidr, parseIp } from "./policy/ip.js";

export const IP_KINDS = ["datacenter", "tor", "vpn", "proxy"];
const DATACENTER = 1;
const TOR = 2;
const VPN = 4;
const PROXY = 8;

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

const RELAY_CIDRS = [
  "104.28.0.0/16",
  "140.248.0.0/16",
  "146.75.0.0/16",
  "172.224.0.0/14",
  "2606:54c0::/30",
  "2a02:26f7::/32",
  "2a04:4e41::/32",
  "2a09:bac2::/31",
];

const ORG_PATTERNS = [
  [/\bvpn\b/i, VPN],
  [/\btor\b|torservers/i, TOR],
  [/prox(y|ies)/i, PROXY],
  [
    /hosting|data ?cent(er|re)|\bvps\b|colocation|dedicated|\bservers?\b|\bcloud\b/i,
    DATACENTER,
  ],
];

const PROXY_HEADERS = [
  "proxy-connection",
  "x-proxy-id",
  "x-bluecoat-via",
  "x-proxyuser-ip",
];

const mark = (map, key, bit) => map.set(key, (map.get(key) ?? 0) | bit);

const builtinAsns = new Map();
for (const asn of DATACENTER_ASNS) mark(builtinAsns, asn, DATACENTER);
for (const asn of VPN_ASNS) mark(builtinAsns, asn, VPN);
for (const asn of TOR_ASNS) mark(builtinAsns, asn, TOR);

const intelCidrs = () => {
  const index = cidrIndex();
  for (const cidr of TOR_CIDRS) index.add(parseCidr(cidr), TOR);
  return index;
};

let extra = { ips: new Map(), cidrs: intelCidrs(), asns: new Map() };

export function setIntel(entries) {
  const next = { ips: new Map(), cidrs: intelCidrs(), asns: new Map() };
  for (const [kind, raw] of entries) {
    const at = IP_KINDS.indexOf(kind);
    if (at < 0) continue;
    const bit = 1 << at;
    const value = String(raw ?? "").trim();
    const asn = /^(AS)?(\d+)$/i.exec(value);
    if (asn) mark(next.asns, Number(asn[2]), bit);
    else if (value.includes("/")) {
      const parsed = parseCidr(value);
      if (parsed) next.cidrs.add(parsed, bit);
    } else if (isIp(value)) mark(next.ips, value.toLowerCase(), bit);
  }
  extra = next;
  return next.ips.size + next.cidrs.size - TOR_CIDRS.length + next.asns.size;
}

const relays = cidrIndex();
for (const cidr of RELAY_CIDRS) relays.add(parseCidr(cidr), true);

let lists = { ips: new Map(), cidrs: cidrIndex() };

export function setIpLists(entries) {
  const next = { ips: new Map(), cidrs: cidrIndex() };
  for (const [kind, value] of entries) {
    const bit = 1 << IP_KINDS.indexOf(kind);
    if (value.includes("/")) next.cidrs.add(parseCidr(value), bit);
    else mark(next.ips, value.toLowerCase(), bit);
  }
  lists = next;
  return next.ips.size + next.cidrs.size;
}

const listed = (addr, parsed) => {
  let mask = lists.ips.get(addr) ?? 0;
  for (const bit of lists.cidrs.find(parsed)) mask |= bit;
  return mask && !relays.find(parsed).length ? mask : 0;
};

export function parseIntel(text, kind) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => (kind ? [kind, l] : l.split(/\s+/)));
}

export function ipKinds({ ip, asn, asn_org, country } = {}, headers) {
  const addr = String(ip ?? "").toLowerCase();
  const parsed = parseIp(addr);
  const n = Number(asn) || 0;
  let mask =
    (country === "T1" ? TOR : 0) |
    (builtinAsns.get(n) ?? 0) |
    (extra.asns.get(n) ?? 0) |
    (extra.ips.get(addr) ?? 0) |
    listed(addr, parsed);
  for (const bit of extra.cidrs.find(parsed)) mask |= bit;
  if (asn_org && !/^AS\d+$/i.test(asn_org))
    for (const [re, bit] of ORG_PATTERNS) if (re.test(asn_org)) mask |= bit;
  if (headers && PROXY_HEADERS.some((h) => headers.has(h))) mask |= PROXY;
  return IP_KINDS.filter((_, i) => mask & (1 << i));
}
