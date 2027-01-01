import { pawName } from "../../../../src/policy/pawname.js";
import { settingWords } from "../../../../src/setting-words.js";
import { countryName } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";

export const actorName = (a) => {
  if (!a) return "Cap";
  if (a.type === "api") return `API key ${a.name || ""}`.trim();
  if (a.type === "mcp") return a.name || "An MCP app";
  if (a.type === "feed") return `Ban feed ${a.name || ""}`.trim();
  if (a.type === "sync") return "Your site's sync";
  if (a.type === "unknown") return a.name || "Unknown";
  if (a.type === "cap") return a.name || "Cap";
  return a.name === "Dashboard" && a.via ? a.via : a.name || "Dashboard";
};

export const actorUser = (a) => {
  if (a?.person) return a.person;
  return a?.type === "dashboard" && a.name !== "Dashboard" ? a.name : "";
};

export const actorDetail = (a) =>
  [a?.via, a?.device].filter(Boolean).join(", ");

export const fieldName = (k) =>
  settingWords(k).replace(/^./, (c) => c.toUpperCase());

export const valueText = (v) =>
  v === null || v === undefined
    ? "default"
    : typeof v === "object"
      ? JSON.stringify(v)
      : typeof v === "boolean"
        ? v
          ? "on"
          : "off"
        : typeof v === "number"
          ? v.toLocaleString(locale)
          : String(v);

export const entryName = (entry) => {
  const { kind, value } =
    typeof entry === "string"
      ? {
          kind: entry.split(" ")[0],
          value: entry.slice(entry.indexOf(" ") + 1),
        }
      : entry;
  if (kind === "asn") return `AS${String(value).replace(/^AS/i, "")}`;
  if (kind === "country") return countryName(value) || value;
  if (kind === "visitor" || kind === "device") return pawName(value);
  if (kind === "account" || kind === "user")
    return `user ${String(value).slice(0, 8)}`;
  return value;
};

const isObject = (v) => v !== null && typeof v === "object";

export const isSignIn = (e) => /^(failed_)?signins$/.test(e.kind);

export const hasDetail = ({ detail: d, from }) => {
  if (from) return true;
  if (!d) return false;
  const named = [d.added, d.removed, d.changed].reduce(
    (n, list) => n + (list?.length ?? 0),
    0,
  );
  return !!(
    d.note ||
    named > 1 ||
    d.sample?.length > 1 ||
    d.changes?.length > 1 ||
    d.changes?.some((c) => isObject(c.from) || isObject(c.to))
  );
};

export const lowerFirst = (text = "") =>
  text.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
