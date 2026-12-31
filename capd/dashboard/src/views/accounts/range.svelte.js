import { spanOf } from "../../lib/api.js";

export const RANGES = [
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
  { id: "all", short: "All", label: "All time", long: "the full history" },
];

const KEY = "cap_accounts_range";

const stored = () => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
};

let current = stored() ?? "7d";

const isDates = (id) => spanOf(id) !== id;

export const setAccountRange = (id) => {
  current = id;
  try {
    sessionStorage.setItem(KEY, id);
  } catch {}
};

export const rangeIn = (ranges) =>
  isDates(current) || ranges.some((r) => r.id === current) ? current : "7d";

export const rangeLong = (id) =>
  isDates(id) ? "the dates you picked" : RANGES.find((r) => r.id === id)?.long;
