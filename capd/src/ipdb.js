import {
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import maxmind from "maxmind";
import { db } from "#db";
import { parseIntel, setIntel } from "./ipintel.js";
import { rateLimitBucket } from "./ratelimit.js";

const DATA_DIR = process.env.DATA_DIR || join(import.meta.dir, "..", "data");
const COUNTRY_PATH = join(DATA_DIR, "dbip-country.mmdb");
const ASN_PATH = join(DATA_DIR, "dbip-asn.mmdb");
const CITY_PATH = join(DATA_DIR, "dbip-city.mmdb");
const INTEL_FILES = [
  [join(DATA_DIR, "ip-intel.txt")],
  [join(DATA_DIR, "tor-exits.txt"), "tor"],
];
const INTEL_INTERVAL = 10 * 60 * 1000;

let countryReader = null;
let asnReader = null;
let ipdbSettings = null;
let downloadProgress = { active: false, file: "", downloaded: 0, total: 0 };
let lastDownloadError = null;
let reloadTimer = null;
const readerStamps = new Map();
let intelStamp = "";
let intelTimer = null;
const RELOAD_INTERVAL = 2 * 60 * 60 * 1000;

const ipinfoCache = new Map();
const IPINFO_CACHE_TTL = 3600000;
const IPINFO_CACHE_MAX = 10000;
const IPINFO_FAILURE_TTL = 300000;

function checkDataDirWritable() {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    const testPath = join(DATA_DIR, ".write-test");
    writeFileSync(testPath, "");
    unlinkSync(testPath);
    return null;
  } catch (e) {
    return `Cannot write to data directory (${DATA_DIR}): ${e.message}. If you're running in Docker with a bind-mounted volume, ensure the host directory is writable by UID 1000 (the bun user), for example with chown 1000:1000 ./data.`;
  }
}

export const ipdbUnsupported = null;

export async function loadIntel() {
  try {
    const files = INTEL_FILES.filter(([p]) => existsSync(p));
    const stamp = files.map(([p]) => `${p}:${statSync(p).mtimeMs}`).join("|");
    if (stamp === intelStamp) return;
    intelStamp = stamp;
    const texts = await Promise.all(files.map(([p]) => Bun.file(p).text()));
    const n = setIntel(texts.flatMap((t, i) => parseIntel(t, files[i][1])));
    if (n) console.log(`[ipdb] Loaded ${n} IP intelligence entries`);
  } catch (e) {
    console.warn("[ipdb] Failed to load IP intelligence:", e.message);
  }
}

export async function loadIPDB() {
  await loadIntel();
  intelTimer ??= setInterval(loadIntel, INTEL_INTERVAL);
  intelTimer.unref?.();
  try {
    const raw = await db.get("settings:ipdb");
    ipdbSettings = raw ? JSON.parse(raw) : null;
  } catch {
    ipdbSettings = null;
  }

  if (!ipdbSettings?.mode || ipdbSettings.mode === "ipinfo") return;

  const filesExist =
    existsSync(ipdbSettings.cities ? CITY_PATH : COUNTRY_PATH) ||
    existsSync(ASN_PATH);

  if (!filesExist) {
    const writeError = checkDataDirWritable();
    if (writeError) {
      lastDownloadError = writeError;
      console.warn("[ipdb]", writeError);
      return;
    }
    try {
      await downloadDB(ipdbSettings.mode, {
        maxmindAccountId: ipdbSettings.maxmindAccountId || "",
        maxmindKey: ipdbSettings.maxmindKey || "",
        ipinfoToken: ipdbSettings.ipinfoToken || "",
        cities: !!ipdbSettings.cities,
      });
      return;
    } catch (e) {
      console.warn("[ipdb] Auto re-download failed:", e.message);
      return;
    }
  }

  await openReaders();

  if (reloadTimer) clearInterval(reloadTimer);
  reloadTimer = setInterval(async () => {
    if (ipdbSettings?.mode && ipdbSettings.mode !== "ipinfo") {
      await openReaders({ onlyChanged: true });
    }
  }, RELOAD_INTERVAL);
}

async function openReaders({ onlyChanged = false } = {}) {
  let broken = false;
  const open = async (path, current) => {
    if (!existsSync(path)) return current;
    const { mtimeMs, size } = statSync(path);
    const stamp = `${mtimeMs}:${size}`;
    if (onlyChanged && current && readerStamps.get(path) === stamp)
      return current;
    try {
      const reader = await maxmind.open(path);
      readerStamps.set(path, stamp);
      if (onlyChanged) console.log(`[ipdb] Reloaded ${path} after it changed`);
      return reader;
    } catch (e) {
      console.warn(
        `[ipdb] ${path} is unreadable, downloading it again:`,
        e.message,
      );
      try {
        unlinkSync(path);
      } catch {}
      broken = true;
      return null;
    }
  };
  countryReader = await open(
    existsSync(CITY_PATH) ? CITY_PATH : COUNTRY_PATH,
    countryReader,
  );
  asnReader = await open(ASN_PATH, asnReader);
  if (!broken || !ipdbSettings?.mode || ipdbSettings.mode === "ipinfo") return;
  downloadDB(ipdbSettings.mode, {
    maxmindAccountId: ipdbSettings.maxmindAccountId || "",
    maxmindKey: ipdbSettings.maxmindKey || "",
    ipinfoToken: ipdbSettings.ipinfoToken || "",
    cities: !!ipdbSettings.cities,
  }).catch((e) => console.warn("[ipdb] Re-download failed:", e.message));
}

export async function downloadDB(mode, credentials) {
  if (downloadProgress.active) throw new Error("Download already in progress");

  lastDownloadError = null;

  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    lastDownloadError = `Cannot create data directory (${DATA_DIR}): ${e.message}`;
    throw e;
  }

  try {
    if (mode === "ipinfo") {
      ipdbSettings = {
        mode: "ipinfo",
        cities: true,
        maxmindKey: "",
        ipinfoToken: credentials?.ipinfoToken || "",
        lastUpdated: new Date().toISOString(),
      };
      await db.set("settings:ipdb", JSON.stringify(ipdbSettings));
      return;
    }

    const now = new Date();
    const dbipMonths = [];
    for (let i = 0; i < 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      dbipMonths.push({
        year: d.getFullYear(),
        month: String(d.getMonth() + 1).padStart(2, "0"),
      });
    }

    const cities = !!credentials?.cities;
    let files;
    if (mode === "dbip") {
      files = [
        {
          urls: dbipMonths.map(
            ({ year, month }) =>
              `https://download.db-ip.com/free/dbip-${cities ? "city" : "country"}-lite-${year}-${month}.mmdb.gz`,
          ),
          path: cities ? CITY_PATH : COUNTRY_PATH,
          name: cities ? "city" : "country",
        },
        {
          urls: dbipMonths.map(
            ({ year, month }) =>
              `https://download.db-ip.com/free/dbip-asn-lite-${year}-${month}.mmdb.gz`,
          ),
          path: ASN_PATH,
          name: "asn",
        },
      ];
    } else if (mode === "maxmind") {
      const accountId = credentials?.maxmindAccountId;
      const key = credentials?.maxmindKey;
      if (!accountId || !key)
        throw new Error("MaxMind account ID and license key required");
      const auth = `Basic ${btoa(`${accountId}:${key}`)}`;
      files = [
        {
          urls: [
            `https://download.maxmind.com/geoip/databases/GeoLite2-${cities ? "City" : "Country"}/download?suffix=tar.gz`,
          ],
          path: cities ? CITY_PATH : COUNTRY_PATH,
          name: cities ? "city" : "country",
          isTarGz: true,
          headers: { Authorization: auth },
        },
        {
          urls: [
            "https://download.maxmind.com/geoip/databases/GeoLite2-ASN/download?suffix=tar.gz",
          ],
          path: ASN_PATH,
          name: "asn",
          isTarGz: true,
          headers: { Authorization: auth },
        },
      ];
    } else {
      throw new Error("Invalid mode");
    }

    for (const file of files) {
      downloadProgress = {
        active: true,
        file: file.name,
        downloaded: 0,
        total: 0,
      };

      let response = null;
      let lastUrlError = null;
      for (const url of file.urls) {
        try {
          const r = await fetch(
            url,
            file.headers ? { headers: file.headers } : undefined,
          );
          if (r.ok) {
            response = r;
            break;
          }
          lastUrlError = `HTTP ${r.status} ${r.statusText || ""}`.trim();
          try {
            await r.body?.cancel();
          } catch {}
        } catch (e) {
          lastUrlError = `Network error (${new URL(url).host}): ${e.message}`;
        }
      }
      if (!response) {
        throw new Error(
          `Failed to download ${file.name} database: ${lastUrlError || "no URLs succeeded"}`,
        );
      }

      const contentLength = Number(response.headers.get("content-length")) || 0;
      downloadProgress.total = contentLength;

      const counted = response.body.pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            downloadProgress.downloaded += chunk.byteLength;
            controller.enqueue(chunk);
          },
        }),
      );
      const part = `${file.path}.part`;
      try {
        if (file.isTarGz) {
          const mmdb = extractMMDBFromTar(
            Bun.gunzipSync(
              new Uint8Array(await new Response(counted).arrayBuffer()),
            ),
          );
          if (!mmdb)
            throw new Error(`No .mmdb file found in ${file.name} tar archive`);
          await Bun.write(part, mmdb);
        } else {
          await Bun.write(
            part,
            new Response(counted.pipeThrough(new DecompressionStream("gzip"))),
          );
        }
        renameSync(part, file.path);
      } catch (e) {
        try {
          unlinkSync(part);
        } catch {}
        throw e;
      }
    }

    try {
      const stale = cities ? COUNTRY_PATH : CITY_PATH;
      if (existsSync(stale)) unlinkSync(stale);
    } catch {}

    ipdbSettings = {
      mode,
      cities,
      maxmindAccountId: credentials?.maxmindAccountId || "",
      maxmindKey: credentials?.maxmindKey || "",
      ipinfoToken: credentials?.ipinfoToken || "",
      lastUpdated: new Date().toISOString(),
    };
    await db.set("settings:ipdb", JSON.stringify(ipdbSettings));

    countryReader = null;
    asnReader = null;
    await loadIPDB();
  } catch (e) {
    lastDownloadError = e?.message || String(e);
    throw e;
  } finally {
    downloadProgress = { active: false, file: "", downloaded: 0, total: 0 };
  }
}

function extractMMDBFromTar(tarData) {
  let pos = 0;
  while (pos + 512 <= tarData.length) {
    const header = tarData.subarray(pos, pos + 512);

    let empty = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        empty = false;
        break;
      }
    }
    if (empty) break;

    let nameEnd = 0;
    while (nameEnd < 100 && header[nameEnd] !== 0) nameEnd++;
    const name = new TextDecoder().decode(header.subarray(0, nameEnd));

    let sizeStr = "";
    for (let i = 124; i < 136; i++) {
      const ch = header[i];
      if (ch === 0 || ch === 32) break;
      sizeStr += String.fromCharCode(ch);
    }
    const fileSize = parseInt(sizeStr, 8) || 0;

    pos += 512;

    if (name.endsWith(".mmdb") && fileSize > 0) {
      return tarData.subarray(pos, pos + fileSize);
    }

    pos += Math.ceil(fileSize / 512) * 512;
  }
  return null;
}

export function getDownloadProgress() {
  return { ...downloadProgress, error: lastDownloadError };
}

export function clearDownloadError() {
  lastDownloadError = null;
}

export function getStatus() {
  const cityExists = existsSync(CITY_PATH);
  const countryExists = cityExists || existsSync(COUNTRY_PATH);
  const asnExists = existsSync(ASN_PATH);
  return {
    mode: ipdbSettings?.mode || "",
    cities: !!ipdbSettings?.cities,
    maxmindAccountId: ipdbSettings?.maxmindAccountId || "",
    maxmindKey: ipdbSettings?.maxmindKey
      ? `••••${ipdbSettings.maxmindKey.slice(-4)}`
      : "",
    ipinfoToken: ipdbSettings?.ipinfoToken
      ? `••••${ipdbSettings.ipinfoToken.slice(-4)}`
      : "",
    lastUpdated: ipdbSettings?.lastUpdated || "",
    country: countryExists
      ? {
          exists: true,
          city: cityExists,
          size: statSync(cityExists ? CITY_PATH : COUNTRY_PATH).size,
        }
      : { exists: false },
    asn: asnExists
      ? { exists: true, size: statSync(ASN_PATH).size }
      : { exists: false },
    loaded: { country: !!countryReader, asn: !!asnReader },
    error: lastDownloadError,
  };
}

export async function deleteDB() {
  countryReader = null;
  asnReader = null;
  ipdbSettings = null;
  ipinfoCache.clear();
  lookupFailures = 0;
  if (reloadTimer) {
    clearInterval(reloadTimer);
    reloadTimer = null;
  }
  try {
    if (existsSync(COUNTRY_PATH)) unlinkSync(COUNTRY_PATH);
  } catch {}
  try {
    if (existsSync(ASN_PATH)) unlinkSync(ASN_PATH);
  } catch {}
  try {
    if (existsSync(CITY_PATH)) unlinkSync(CITY_PATH);
  } catch {}
  await db.del("settings:ipdb");
}

let lookupFailures = 0;
const FAILURE_RELOAD_THRESHOLD = 20;

export async function lookup(ip) {
  const result = { country: null, asn: null, org: null };
  if (!ip) return result;

  let lookupIp = ip;
  if (lookupIp.startsWith("::ffff:")) lookupIp = lookupIp.slice(7);

  const isPrivate =
    lookupIp.startsWith("10.") ||
    lookupIp.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lookupIp) ||
    lookupIp === "127.0.0.1" ||
    lookupIp === "::1";

  if (ipdbSettings?.mode === "ipinfo" && ipdbSettings.ipinfoToken) {
    return await ipinfoLookup(lookupIp);
  }

  let gotResult = false;

  if (countryReader) {
    try {
      const c = countryReader.get(lookupIp);
      if (c?.country?.iso_code) {
        result.country = c.country.iso_code;
        gotResult = true;
      }
      if (c?.city?.names?.en) {
        result.city = c.city.names.en;
        result.lat = c.location?.latitude ?? null;
        result.lon = c.location?.longitude ?? null;
      }
    } catch {}
  }
  if (asnReader) {
    try {
      const a = asnReader.get(lookupIp);
      if (a?.autonomous_system_number) {
        result.asn = `AS${a.autonomous_system_number}`;
        gotResult = true;
      }
      if (a?.autonomous_system_organization)
        result.org = a.autonomous_system_organization;
    } catch {}
  }

  if (!isPrivate && (countryReader || asnReader)) {
    if (gotResult) {
      lookupFailures = 0;
    } else {
      lookupFailures++;
      if (lookupFailures >= FAILURE_RELOAD_THRESHOLD) {
        lookupFailures = 0;
        console.warn("[ipdb] Too many empty lookups, reloading readers");
        openReaders();
      }
    }
  }

  return result;
}

async function ipinfoLookup(address) {
  const result = { country: null, asn: null, org: null };
  const ip = rateLimitBucket(address).replace("/64", "");

  const cached = ipinfoCache.get(ip);
  if (cached && Date.now() < cached.expires) return cached.data;
  ipinfoCache.delete(ip);

  let ttl = IPINFO_FAILURE_TTL;
  try {
    const res = await fetch(
      `https://ipinfo.io/${encodeURIComponent(ip)}?token=${ipdbSettings.ipinfoToken}`,
      { signal: AbortSignal.timeout(3_000) },
    );
    if (res.ok) {
      const data = await res.json();
      if (data.country) result.country = data.country;
      if (data.city) {
        const [lat, lon] = String(data.loc ?? "")
          .split(",")
          .map(Number);
        result.city = data.city;
        result.lat = Number.isFinite(lat) ? lat : null;
        result.lon = Number.isFinite(lon) ? lon : null;
      }
      if (data.org) {
        const parts = data.org.split(" ");
        if (parts[0]?.startsWith("AS")) {
          result.asn = parts[0];
          result.org = parts.slice(1).join(" ");
        } else {
          result.org = data.org;
        }
      }
      ttl = IPINFO_CACHE_TTL;
    }
  } catch {}

  while (ipinfoCache.size >= IPINFO_CACHE_MAX)
    ipinfoCache.delete(ipinfoCache.keys().next().value);
  ipinfoCache.set(ip, { expires: Date.now() + ttl, data: result });

  return result;
}

export function isLoaded() {
  return (
    !!countryReader ||
    !!asnReader ||
    (ipdbSettings?.mode === "ipinfo" && !!ipdbSettings?.ipinfoToken)
  );
}
