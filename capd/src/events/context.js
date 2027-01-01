import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { isLoaded as ipdbIsLoaded, lookup as ipLookup } from "#ipdb";
import { socketIp as platformSocketIp, requestGeo, runtime } from "#platform";
import { dottedToHex, isPrivateAddress, unmapIpv4 } from "../policy/address.js";
import { ipv6ToBytes } from "../policy/ip.js";
import { getHeaders } from "../settings-cache.js";

const FORWARDING_HEADERS = ["X-Forwarded-For", "X-Real-IP", "CF-Connecting-IP"];
let warnedForwarding = false;

const proxyHeaders = () =>
  runtime === "cloudflare-workers" ? {} : getHeaders() || {};

const warnForwarding = (request, socketIp) => {
  if (warnedForwarding || !socketIp || !isPrivateAddress(socketIp)) return;
  if (!FORWARDING_HEADERS.some((h) => request.headers.has(h))) return;
  warnedForwarding = true;
  console.warn(
    `[cap] A request from ${socketIp} carried a forwarding header, so Cap is probably behind a proxy. Until you pick your proxy under Instance settings > Data > Your proxy or CDN, every visitor is rate limited as the proxy's IP.`,
  );
};

const withoutPort = (address) =>
  /^\[([^\]]+)\](?::\d{1,5})?$/.exec(address)?.[1] ??
  /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(address)?.[1] ??
  address;

const senders = new WeakMap();
export const sentFrom = (request, ip) => senders.set(request, ip);

export function getClientIp(request, srv) {
  if (senders.has(request)) return senders.get(request);
  const configured = proxyHeaders().ipHeader;
  const entry = configured
    ? request.headers
        .get(configured)
        ?.split(",")
        .map((e) => e.trim())
        .filter(Boolean)
        .at(-1)
    : null;
  const forwarded = entry && withoutPort(entry);
  if (forwarded && isIP(forwarded)) return unmapIpv4(forwarded);
  const socketIp = platformSocketIp(request, srv);
  if (!configured) warnForwarding(request, socketIp);
  return socketIp ? unmapIpv4(socketIp) : null;
}

export function parseUA(raw) {
  if (!raw) return { platform: null, os: null, browser: null };
  const ua = String(raw).slice(0, 512);

  let os = null;
  if (/iPad/.test(ua)) os = "iPadOS";
  else if (/iPhone/.test(ua)) os = "iOS";
  else if (/Android/.test(ua)) os = "Android";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Macintosh|Mac OS X/.test(ua)) os = "macOS";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Linux/.test(ua)) os = "Linux";

  let platform = null;
  if (/iPhone|Android.*Mobile|Mobile.*Android/.test(ua)) platform = "Phone";
  else if (/iPad|Android(?!.*Mobile)|Tablet/.test(ua)) platform = "Tablet";
  else if (/Macintosh|Windows|Linux|CrOS/.test(ua)) platform = "Desktop";

  let browser = null;
  if (/HeadlessChrome/.test(ua)) browser = "HeadlessChrome";
  else if (/\bEdg(e|A|iOS)?\//.test(ua)) browser = "Edge";
  else if (/\bOPR\/|\bOpera\b/.test(ua)) browser = "Opera";
  else if (/SamsungBrowser\//.test(ua)) browser = "Samsung Internet";
  else if (/\bFirefox\/|\bFxiOS\//.test(ua)) browser = "Firefox";
  else if (/\bChrome\/|\bCriOS\//.test(ua)) browser = "Chrome";
  else if (/\bVersion\/\d/.test(ua) && /Safari\//.test(ua)) browser = "Safari";
  else if (/^Mozilla\//.test(ua)) browser = "Other";
  else browser = "Non-browser";

  return { platform, os, browser };
}

export function maskIp(ip, mode) {
  if (!ip || mode === "full") return ip || "";
  if (mode === "none") return "";
  const addr = unmapIpv4(ip);
  const family = isIP(addr);
  if (family === 4) return addr.split(".").slice(0, 3).concat("0").join(".");
  if (family !== 6) return "";
  const bytes = ipv6ToBytes(dottedToHex(addr.split("%")[0]));
  const groups = [0, 2, 4].map((i) =>
    ((bytes[i] << 8) | bytes[i + 1]).toString(16),
  );
  return `${groups.join(":")}::`;
}

const asnNumber = (asn) => {
  const n = Number(String(asn ?? "").replace(/^AS/i, ""));
  return Number.isFinite(n) && n >= 0 && n <= 4294967295 ? Math.trunc(n) : 0;
};

const coord = (v) => {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n)
    ? null
    : Math.round(n * 100) / 100;
};

let salt = null;
export function setVisitorSalt(value) {
  salt = value;
}

export async function requestContext(request, srv) {
  const ip = getClientIp(request, srv) || "";
  const ua = (request.headers.get("user-agent") || "").slice(0, 512);
  const hs = proxyHeaders();
  let country = hs.countryHeader ? request.headers.get(hs.countryHeader) : null;
  let asnRaw = hs.asnHeader ? request.headers.get(hs.asnHeader) : null;
  let asnOrg = null;
  let place = null;
  const geo = requestGeo(request);
  if (geo) {
    if (!country && geo.country) country = geo.country;
    if (geo.city) place = geo;
    if (!asnRaw && geo.asn) {
      asnRaw = geo.asn;
      asnOrg = geo.org;
    }
  }

  if (ip && (!country || !asnRaw || !place) && ipdbIsLoaded()) {
    try {
      const geo = await ipLookup(ip);
      if (!country && geo?.country) country = geo.country;
      if (!place && geo?.city && (!country || geo.country === country))
        place = geo;
      if (!asnRaw && geo?.asn) {
        asnRaw = geo.asn;
        asnOrg = geo.org || null;
      }
    } catch {}
  }

  let origin = "";
  const originHeader =
    request.headers.get("origin") || request.headers.get("referer");
  if (originHeader) {
    try {
      origin = new URL(originHeader).host;
    } catch {}
  }

  const lang = (request.headers.get("accept-language") || "")
    .split(",")[0]
    .split(";")[0]
    .trim()
    .slice(0, 16);

  const asn = asnNumber(asnRaw);
  return {
    ip,
    ua,
    country: country ? String(country).toUpperCase().slice(0, 2) : "",
    asn,
    asn_org: asnOrg || (asn ? `AS${asn}` : asnRaw || ""),
    origin,
    lang,
    nb: networkBrowser(ip, ua, lang),
    city: place?.city ? String(place.city).slice(0, 96) : "",
    lat: coord(place?.lat),
    lon: coord(place?.lon),
    headers: request.headers,
    ...parseUA(ua),
  };
}

export async function sourceOf(request, srv) {
  if (!request) return {};
  try {
    const { ip, country, city, asn, asn_org, browser, os, ua } =
      await requestContext(request, srv);
    const from = {
      ip,
      country,
      city,
      asn,
      org: asn_org,
      browser,
      os,
      ua: ua.slice(0, 300),
    };
    return Object.fromEntries(Object.entries(from).filter(([, v]) => v));
  } catch {
    return {};
  }
}

export const networkBrowser = (ip, ua, lang) =>
  createHash("sha256")
    .update(`${salt ?? ""}|${ip}|${ua}|${lang}`)
    .digest("hex")
    .slice(0, 16);

export async function ipContext(ip, ua = "", lang = "") {
  let geo = null;
  if (ip && ipdbIsLoaded()) geo = await ipLookup(ip).catch(() => null);
  const asn = asnNumber(geo?.asn);
  return {
    ip,
    ua,
    lang,
    country: geo?.country ? String(geo.country).toUpperCase().slice(0, 2) : "",
    asn,
    asn_org: geo?.org || (asn ? `AS${asn}` : ""),
    city: geo?.city ? String(geo.city).slice(0, 96) : "",
    lat: coord(geo?.lat),
    lon: coord(geo?.lon),
    nb: networkBrowser(ip, ua, lang),
    ...parseUA(ua),
  };
}
