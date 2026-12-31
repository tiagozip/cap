import { can, managesProject } from "../lib/me.svelte.js";
import { app, projectOf, toQuery } from "../lib/state.svelte.js";
import { GROUP_KINDS } from "./accounts/directory.js";
import { fromExplore } from "./events/filter.js";

const ACCOUNT_TABS = [
  { id: "accounts", label: "Insights" },
  { id: "users", label: "Users" },
  { id: "review", label: "Review" },
  { id: "devices", label: "Devices" },
  { id: "ips", label: "IPs" },
  { id: "networks", label: "Networks" },
  { id: "countries", label: "Countries" },
  { id: "browsers", label: "Browsers" },
  { id: "systems", label: "Operating systems" },
  { id: "domains", label: "Email domains" },
  { id: "endings", label: "Email endings" },
  { id: "clusters", label: "Clusters" },
  { id: "signals", label: "Signals" },
  { id: "account-settings", label: "Protection" },
];

export const DIRECTORY_KINDS = { users: "user", devices: "device", ips: "ip" };

export const DATA_TABS = Object.keys({ ...DIRECTORY_KINDS, ...GROUP_KINDS });

export const PEOPLE_KINDS = [
  { id: "users", label: "Data", tabs: DATA_TABS },
  { id: "clusters", label: "Clusters" },
];

export const ACCOUNT_NAV = [
  { id: "accounts", label: "Insights", tabs: ["accounts"] },
  { id: "users", label: "Data", tabs: [...DATA_TABS, "clusters"] },
  { id: "review", label: "Review", tabs: ["review"] },
  {
    id: "account-settings",
    label: "Protection",
    tabs: ["account-settings", "signals"],
  },
];

export const EVENT_VIEWS = [
  { id: "events", label: "Events" },
  { id: "bots", label: "Signal clusters" },
];

const MOVED = {
  metrics: { tab: "account-settings", query: "section=metrics" },
  signals: { tab: "account-settings", query: "section=checks" },
};

const OLD_SECTIONS = {
  main: "bots",
  defaults: "bots",
  networks: "rules",
  checks: "headless",
};

export const movedTo = ({ tab, id, query, siteKey }) => {
  if (id) return null;
  if (tab === "explore")
    return { tab: "events", query: toQuery(fromExplore(query)) };
  const asked = new URLSearchParams(query);
  if (tab === "domains" && asked.get("by") === "ending")
    return { tab: "endings", query: "" };
  const section = asked.get("section");
  const to =
    MOVED[tab] ??
    (keyTab(tab, siteKey) !== "protection"
      ? null
      : section === "accounts"
        ? MOVED[asked.get("show") ?? "signals"]
        : OLD_SECTIONS[section]
          ? { tab: "protection", query: `section=${OLD_SECTIONS[section]}` }
          : null);
  if (
    (to?.tab ?? tab) === "account-settings" &&
    keyTab("account-settings", siteKey) === "project"
  )
    return { tab: "project", query: "" };
  return to;
};

export const KEY_TABS = [
  { id: "activity", label: "Overview" },
  { id: "events", label: "Events" },
  { id: "bots", label: "Signal clusters" },
  { id: "gate", label: "Gate" },
  ...ACCOUNT_TABS.filter((t) => t.id !== "signals").map((t) => ({
    ...t,
    label:
      t.id === "accounts"
        ? "Accounts"
        : t.id === "account-settings"
          ? "Account protection"
          : t.label,
  })),
  { id: "lists", label: "Lists" },
  { id: "protection", label: "Protection" },
  { id: "configuration", label: "Settings" },
  { id: "audit", label: "Audit log" },
  { id: "project", label: "Project settings" },
];

const ALIASES = {
  rules: "protection",
  detection: "protection",
  integration: "configuration",
  metrics: "account-settings",
};

export const DETAIL_VIEWS = {
  ips: "ip",
  signals: "signal",
  lists: "list",
  clusters: "cluster",
  review: "agentRun",
};

export const isAccountTab = (tab) => ACCOUNT_TABS.some((t) => t.id === tab);

export const accountsOn = (siteKey) =>
  app.keys.find((k) => k.siteKey === siteKey)?.accounts === true;

const AREAS = {
  activity: "events",
  events: "events",
  bots: "events",
  gate: "events",
  lists: "rules",
  protection: "rules",
  configuration: "keys",
};

export const canOpen = (tab, siteKey) => {
  if (tab === "project")
    return can("keys", 2, siteKey) || managesProject(projectOf(siteKey)?.id);
  if (tab === "audit")
    return can("rules", 1, siteKey) && can("personal", 1, siteKey);
  return can(AREAS[tab] ?? "accounts", 1, siteKey);
};

const SAME_AREA = { "account-settings": "accounts", signals: "accounts" };

export const viewOnly = (tab, siteKey) => {
  const area = AREAS[tab] ?? SAME_AREA[tab];
  return !!area && area !== "events" && !can(area, 2, siteKey);
};

const place = (tab, siteKey) => {
  const t = ALIASES[tab] ?? tab;
  if (t !== "signals" && !KEY_TABS.some((x) => x.id === t)) return "activity";
  if (!isAccountTab(t) || !app.keys.length || accountsOn(siteKey)) return t;
  return t === "account-settings" ? "project" : "activity";
};

export const keyTab = (tab, siteKey = app.route.siteKey) => {
  const t = place(tab, siteKey);
  if (canOpen(t, siteKey)) return t;
  return (
    ["activity", "accounts", "lists", "configuration"].find(
      (id) =>
        canOpen(id, siteKey) && (id !== "accounts" || accountsOn(siteKey)),
    ) ?? "activity"
  );
};

export const PROJECT_SETTINGS_TABS = [
  { id: "project", label: "Settings" },
  { id: "audit", label: "Audit log" },
];
