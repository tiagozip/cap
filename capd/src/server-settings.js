import { db } from "#db";
import { deprecated } from "./config.js";

const KEY = "settings:server";
const DEFAULTS = {
  webBotAuthHosts: [],
  webhookAllowPrivate: false,
  duckdbMemoryLimit: "256MB",
  duckdbThreads: 2,
  disposableUpdates: true,
  disposableUrl: "",
  disposableHours: 168,
  ipListUpdates: true,
  ipListHours: 24,
  vpnListUrl: "",
  datacenterListUrl: "",
  torListUrl: "",
  auditDays: 90,
  eventMap: true,
  eventMapUrl: "",
};
const FROM_ENV = [
  [
    "WEB_BOT_AUTH_HOSTS",
    "webBotAuthHosts",
    (v) =>
      v
        .toLowerCase()
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean),
  ],
  ["WEBHOOK_ALLOW_PRIVATE", "webhookAllowPrivate", (v) => v === "true"],
  ["DUCKDB_MEMORY_LIMIT", "duckdbMemoryLimit", (v) => v.trim()],
  [
    "DUCKDB_THREADS",
    "duckdbThreads",
    (v) => Math.max(1, Math.trunc(Number(v)) || 2),
  ],
];

let current = { ...DEFAULTS };

export async function loadServerSettings() {
  let raw;
  try {
    raw = await db.get(KEY);
  } catch {
    return current;
  }
  let saved = {};
  try {
    saved = JSON.parse(raw || "{}");
  } catch {}
  const seeded = {};
  for (const [name, field, parse] of FROM_ENV) {
    if (!process.env[name]) continue;
    const kept = saved[field] !== undefined;
    deprecated(
      name,
      kept
        ? `${name} is deprecated and ignored, because Instance settings already has it. Remove the variable.`
        : `${name} is deprecated. Cap copied it into Instance settings, so change it there and remove the variable.`,
    );
    if (!kept) seeded[field] = parse(process.env[name]);
  }
  if (Object.keys(seeded).length)
    await db.set(KEY, JSON.stringify({ ...saved, ...seeded }));
  current = { ...DEFAULTS, ...saved, ...seeded };
  return current;
}

export const getServerSettings = () => current;

const MAP_ORIGINS = [
  "https://tiles.openfreemap.org",
  "https://tiles.versatiles.org",
];

export const eventMapOrigins = () => {
  if (!current.eventMap) return "";
  const own = URL.parse(current.eventMapUrl)?.origin;
  return [...new Set([...MAP_ORIGINS, own])].filter(Boolean).join(" ");
};

export const eventMapPage = () => {
  if (!current.eventMap) return { eventMap: false };
  return current.eventMapUrl ? { eventMap: current.eventMapUrl } : undefined;
};

export async function saveServerSettings(patch) {
  current = { ...current, ...patch };
  await db.set(KEY, JSON.stringify(current));
  return current;
}
