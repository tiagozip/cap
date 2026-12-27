import { countryNames } from "../../lib/geo.js";

const codeOf = new Map(
  Object.entries(countryNames).map(([code, name]) => [
    name.toLowerCase(),
    code,
  ]),
);

export const KIND_LABELS = {
  ip: "IP",
  cidr: "IP range",
  asn: "ASN",
  org: "Network name",
  country: "Country",
  ua: "User agent",
  visitor: "Device",
  account: "User",
  email_domain: "Email domain",
  origin: "Website",
  lang: "Language",
};

export const COUNT_LABELS = {
  ip: ["IP", "IPs"],
  cidr: ["IP range", "IP ranges"],
  asn: ["ASN", "ASNs"],
  org: ["network name", "network names"],
  country: ["country", "countries"],
  ua: ["user agent", "user agents"],
  visitor: ["device", "devices"],
  account: ["user", "users"],
  email_domain: ["email domain", "email domains"],
  origin: ["website", "websites"],
  lang: ["language", "languages"],
};

export const KIND_ORDER = [
  "ip",
  "cidr",
  "asn",
  "org",
  "country",
  "ua",
  "visitor",
  "account",
  "email_domain",
  "origin",
  "lang",
];

const DOMAIN =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const languages = new Intl.DisplayNames(["en"], { type: "language" });

export const languageName = (tag) => {
  try {
    const name = languages.of(tag);
    return name && name.toLowerCase() !== tag.toLowerCase() ? name : "";
  } catch {
    return "";
  }
};

const tagOf = new Map(
  "ar bg bn ca cs da de el en es et fa fi fil fr he hi hr hu id it ja ko lt lv ms nl no pl pt ro ru sk sl sr sv ta th tr uk ur vi zh"
    .split(" ")
    .map((tag) => [languageName(tag).toLowerCase(), tag]),
);

const regions = new Intl.DisplayNames(["en"], { type: "region" });

export const countryName = (code) => {
  try {
    const name = regions.of(code);
    return name && name !== code ? name : "";
  } catch {
    return "";
  }
};

const isV4 = (v) => {
  const parts = v.split(".");
  return (
    parts.length === 4 &&
    parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)
  );
};

const isV6 = (v) => {
  if (!v.includes(":") || !/^[0-9a-f:.]+$/i.test(v)) return false;
  try {
    new URL(`http://[${v}]/`);
    return true;
  } catch {
    return false;
  }
};

const unmap = (v) => v.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");

function check(kind, raw) {
  const v = raw.trim();
  if (!v) return { error: "Empty value" };
  if (v.length > 256) return { error: "Longer than 256 characters" };
  if (kind === "ip") {
    const ip = unmap(v).toLowerCase();
    return isV4(ip) || isV6(ip) ? { value: ip } : { error: "Not a valid IP" };
  }
  if (kind === "cidr") {
    const [base, bits, extra] = v.split("/");
    if (extra !== undefined || !/^\d{1,3}$/.test(bits ?? ""))
      return { error: "Not a valid IP range" };
    const n = Number(bits);
    if (isV4(base))
      return n <= 32
        ? { value: v.toLowerCase() }
        : { error: "IPv4 ranges end at /32" };
    if (isV6(base))
      return n <= 128
        ? { value: v.toLowerCase() }
        : { error: "IPv6 ranges end at /128" };
    return { error: "Not a valid IP range" };
  }
  if (kind === "asn") {
    const n = Number(v.replace(/^AS/i, ""));
    return Number.isInteger(n) && n > 0 && n < 2 ** 32
      ? { value: String(n) }
      : { error: "Not a valid ASN" };
  }
  if (kind === "org") return { value: v.toLowerCase() };
  if (kind === "country") {
    if (!/^[A-Za-z]{2}$/.test(v)) return { error: "Use a two-letter code" };
    const code = v.toUpperCase();
    return countryName(code)
      ? { value: code }
      : { value: code, warning: "Unknown country code" };
  }
  if (kind === "ua") return { value: v };
  if (kind === "visitor")
    return /^[0-9a-f]{16}$/.test(v)
      ? { value: v }
      : { error: "Device IDs are 16 hex characters" };
  if (kind === "account") {
    const id = v.toLowerCase();
    return /^[0-9a-f]{16}$/.test(id)
      ? { value: id }
      : { error: "Account hashes are 16 hex characters" };
  }
  if (kind === "email_domain") {
    const d = v.toLowerCase().replace(/^.*@/, "").replace(/\.$/, "");
    return DOMAIN.test(d)
      ? { value: d }
      : { error: "Use a domain like example.com" };
  }
  if (kind === "origin") {
    try {
      const raw = v.toLowerCase().replace(/^\*\./, "");
      const host = new URL(raw.includes("://") ? raw : `http://${raw}`)
        .hostname;
      if (DOMAIN.test(host) || host === "localhost" || isV4(host))
        return { value: host };
    } catch {}
    return { error: "Use a website like example.com" };
  }
  if (kind === "lang") {
    const tag =
      tagOf.get(v.toLowerCase()) ?? v.toLowerCase().replaceAll("_", "-");
    if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(tag) || tag.length > 16)
      return { error: "Use a language like pt or pt-BR" };
    return languageName(tag)
      ? { value: tag }
      : { value: tag, warning: "Unknown language" };
  }
  return { error: "Unknown type" };
}

const ALIASES = {
  domain: "email_domain",
  website: "origin",
  site: "origin",
  language: "lang",
};

const PREFERRED = {
  user: (v) => [/^[0-9a-f]{16}$/i.test(v) ? "account" : "", v],
  device: (v) => [/^[0-9a-f]{16}$/.test(v) ? "visitor" : "", v],
  asn: (v) => [/^(AS)?\d+$/i.test(v) ? "asn" : "org", v],
  country: (v) => ["country", codeOf.get(v.toLowerCase()) ?? v],
  ua: (v) => ["ua", v],
  email_domain: (v) => ["email_domain", v],
  origin: (v) => ["origin", v],
  lang: (v) => ["lang", v],
};

function guess(v, holds) {
  const m = v.match(
    /^(ip|cidr|asn|org|country|ua|visitor|account|email_domain|domain|origin|website|site|lang|language):(.+)$/i,
  );
  if (m) {
    const kind = m[1].toLowerCase();
    return [ALIASES[kind] ?? kind, m[2]];
  }
  const preferred = PREFERRED[holds]?.(v);
  if (preferred?.[0]) return preferred;
  if (v.startsWith("@")) return ["email_domain", v];
  if (/^[0-9a-f:.]+\/\d+$/i.test(v)) return ["cidr", v];
  if (/^[\d.]+$/.test(v) && v.includes(".")) return ["ip", v];
  if (/^[0-9a-f:.]+$/i.test(v) && v.split(":").length > 2) return ["ip", v];
  if (/^(AS)?\d+$/i.test(v)) return ["asn", v];
  if (/^[A-Za-z]{2}$/.test(v)) return ["country", v];
  const code = codeOf.get(v.toLowerCase());
  if (code) return ["country", code];
  if (/^[0-9a-f]{16}$/.test(v)) return ["visitor", v];
  if (/^[^\s/@]+\.[a-z][a-z0-9-]+$/i.test(v)) return ["email_domain", v];
  return ["ua", v];
}

const splitLine = (line) => {
  if (!line.includes(",")) return [line];
  const parts = line.split(",").map((s) => s.trim());
  return parts.every((p) => !/\s/.test(p)) ? parts : [line];
};

export const keyOf = (i) => `${i.kind}:${i.value}`;

export function parseEntries(text, existing, holds) {
  const out = [];
  const seen = new Set();
  const lines = text.split("\n");
  for (let n = 0; n < lines.length; n++) {
    const hash = lines[n].indexOf(" #");
    const body = (
      lines[n].trimStart().startsWith("#")
        ? ""
        : hash >= 0
          ? lines[n].slice(0, hash)
          : lines[n]
    ).trim();
    const note =
      hash >= 0
        ? lines[n]
            .slice(hash + 2)
            .trim()
            .slice(0, 200)
        : "";
    if (!body) continue;
    for (const raw of splitLine(body)) {
      if (!raw) continue;
      const [kind, value] = guess(raw, holds);
      const res = check(kind, value);
      const entry = {
        line: n + 1,
        raw,
        kind,
        value: res.value ?? value.trim(),
        note,
      };
      if (res.error) {
        out.push({ ...entry, status: "invalid", reason: res.error });
        continue;
      }
      const k = keyOf(entry);
      if (seen.has(k)) {
        out.push({ ...entry, status: "duplicate", reason: "Pasted twice" });
        continue;
      }
      seen.add(k);
      if (existing?.has(k)) {
        out.push({
          ...entry,
          status: "existing",
          reason: "Already on this list",
        });
        continue;
      }
      out.push({ ...entry, status: "new", reason: res.warning ?? "" });
    }
  }
  return out;
}

export function stripLines(text, bad) {
  const raws = new Map();
  for (const e of bad) {
    if (raws.has(e.line)) raws.get(e.line).push(e.raw);
    else raws.set(e.line, [e.raw]);
  }
  return text
    .split("\n")
    .flatMap((l, i) => {
      const drop = raws.get(i + 1);
      if (!drop) return [l];
      const parts = splitLine(l.split(" #")[0].trim());
      if (parts.length < 2) return [];
      let at = 0;
      const keep = parts.filter((p) => {
        if (p !== drop[at]) return true;
        at++;
        return false;
      });
      return keep.length ? [keep.join(", ")] : [];
    })
    .join("\n");
}

const toBig = (ip) => {
  if (isV4(ip))
    return [4, ip.split(".").reduce((a, p) => (a << 8n) | BigInt(p), 0n)];
  if (!isV6(ip)) return null;
  let host = ip.toLowerCase();
  const tail = host.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const [a, b, c, d] = tail[1].split(".").map(Number);
    host = host.replace(
      tail[1],
      `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`,
    );
  }
  const [head, rest = ""] = host.split("::");
  const h = head ? head.split(":") : [];
  const r = rest ? rest.split(":") : [];
  const groups = host.includes("::")
    ? [...h, ...Array(8 - h.length - r.length).fill("0"), ...r]
    : h;
  if (groups.length !== 8) return null;
  return [6, groups.reduce((a, g) => (a << 16n) | BigInt(`0x${g || 0}`), 0n)];
};

export function ipProbe(q) {
  const ip = unmap(q.trim()).toLowerCase();
  const big = toBig(ip);
  if (!big) return null;
  return (item) => {
    if (item.kind === "ip") {
      const other = toBig(item.value);
      return !!other && other[0] === big[0] && other[1] === big[1];
    }
    if (item.kind !== "cidr") return false;
    const [base, bits] = item.value.split("/");
    const net = toBig(base);
    if (!net || net[0] !== big[0]) return false;
    const width = big[0] === 4 ? 32n : 128n;
    const shift = width - BigInt(bits);
    return net[1] >> shift === big[1] >> shift;
  };
}
