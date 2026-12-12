import { COUNTRY_ZONES, ZONE_ALIASES } from "./zones.js";

const HOUR = 3_600_000;
const offsets = new Map();
let hour = 0;

function offsetOf(zone, now) {
  if (Math.floor(now / HOUR) !== hour) {
    offsets.clear();
    hour = Math.floor(now / HOUR);
  }
  if (offsets.has(zone)) return offsets.get(zone);
  let offset = null;
  try {
    offset =
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        timeZoneName: "longOffset",
      })
        .formatToParts(now)
        .find((p) => p.type === "timeZoneName")?.value ?? null;
  } catch {}
  if (offsets.size > 2000) offsets.clear();
  offsets.set(zone, offset);
  return offset;
}

export function cleanZone(zone) {
  if (typeof zone !== "string" || zone.length > 64) return "";
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone))
    return "";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return "";
  }
}

export function zoneMismatch(zone, country, now = Date.now()) {
  if (typeof zone !== "string" || zone.length > 64 || !country) return false;
  if (/^(Etc\/)?(UTC|GMT|UCT|Universal|Zulu)/i.test(zone)) return false;
  const zones = COUNTRY_ZONES[country];
  if (!zones) return false;
  const name = ZONE_ALIASES[zone] ?? zone;
  if (zones.includes(name)) return false;
  const own = offsetOf(name, now);
  if (own == null) return false;
  return !zones.some((z) => offsetOf(z, now) === own);
}
