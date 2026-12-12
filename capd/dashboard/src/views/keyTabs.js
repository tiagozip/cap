import { app } from "../lib/state.svelte.js";

export const ACCOUNT_TABS = [
  { id: "accounts", label: "Insights" },
  { id: "explore", label: "Explore" },
  { id: "users", label: "Users" },
  { id: "review", label: "Review" },
  { id: "devices", label: "Devices" },
  { id: "ips", label: "IPs" },
  { id: "clusters", label: "Clusters" },
  { id: "signals", label: "Signals" },
  { id: "lists", label: "Lists" },
  { id: "account-settings", label: "Settings" },
];

export const PEOPLE_KINDS = ACCOUNT_TABS.filter((t) =>
  ["users", "devices", "ips"].includes(t.id),
);

export const ACCOUNT_NAV = [
  { id: "accounts", label: "Insights", tabs: ["accounts"] },
  { id: "clusters", label: "Clusters", tabs: ["clusters"] },
  { id: "explore", label: "Explore", tabs: ["explore"] },
  {
    id: "users",
    label: "Users",
    tabs: ["users", "review", "devices", "ips", "lists"],
  },
  { id: "signals", label: "Signals", tabs: ["signals"] },
  {
    id: "account-settings",
    label: "Settings",
    tabs: ["account-settings"],
  },
];

export const DIRECTORY_KINDS = { users: "user", devices: "device", ips: "ip" };

export const MOVED = { metrics: { tab: "signals", hash: "metrics" } };

export const KEY_TABS = [
  { id: "activity", label: "Overview" },
  { id: "events", label: "Events" },
  { id: "gate", label: "Gate" },
  ...ACCOUNT_TABS.map((t) => ({
    ...t,
    label:
      t.id === "accounts"
        ? "Accounts"
        : t.id === "account-settings"
          ? "Account settings"
          : t.label,
  })),
  { id: "protection", label: "Protection" },
  { id: "configuration", label: "Settings" },
  { id: "audit", label: "Audit log" },
  { id: "project", label: "Project settings" },
];

const ALIASES = {
  rules: "protection",
  detection: "protection",
  integration: "configuration",
  metrics: "signals",
};

export const DETAIL_VIEWS = {
  ips: "ip",
  signals: "signal",
  lists: "list",
  clusters: "cluster",
};

export const isAccountTab = (tab) => ACCOUNT_TABS.some((t) => t.id === tab);

export const accountsOn = (siteKey) =>
  app.keys.find((k) => k.siteKey === siteKey)?.accounts === true;

export const keyTab = (tab, siteKey = app.route.siteKey) => {
  const t = ALIASES[tab] ?? tab;
  if (!KEY_TABS.some((x) => x.id === t)) return "activity";
  return isAccountTab(t) && !accountsOn(siteKey) ? "activity" : t;
};

export const PROJECT_SETTINGS_TABS = [
  { id: "project", label: "Settings" },
  { id: "audit", label: "Audit log" },
];
