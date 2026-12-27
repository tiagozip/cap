import { GROUP_KINDS } from "../views/accounts/directory.js";
import { DETAIL_VIEWS, DIRECTORY_KINDS, keyTab } from "../views/keyTabs.js";

const configuration = () => import("../views/config/Configuration.svelte");
const accountSettings = () => import("../views/config/AccountSettings.svelte");

const PAGES = {
  activity: () => import("../views/activity/Activity.svelte"),
  events: () => import("../views/events/Events.svelte"),
  bots: () => import("../views/bots/Bots.svelte"),
  gate: () => import("../views/gate/Gate.svelte"),
  accounts: () => import("../views/accounts/Accounts.svelte"),
  users: () => import("../views/accounts/UserProfile.svelte"),
  devices: () => import("../views/accounts/DeviceProfile.svelte"),
  directory: () => import("../views/accounts/Directory.svelte"),
  review: () => import("../views/accounts/Review.svelte"),
  agentRuns: () => import("../views/accounts/AgentRuns.svelte"),
  agentRun: () => import("../views/accounts/AgentRun.svelte"),
  signals: accountSettings,
  ip: () => import("../views/accounts/IpProfile.svelte"),
  groups: () => import("../views/accounts/Groups.svelte"),
  clusters: () => import("../views/accounts/Clusters.svelte"),
  cluster: () => import("../views/accounts/ClusterDetail.svelte"),
  signal: () => import("../views/accounts/SignalDetail.svelte"),
  lists: () => import("../views/accounts/ListsIndex.svelte"),
  list: () => import("../views/accounts/ListDetail.svelte"),
  protection: () => import("../views/protection/Protection.svelte"),
  configuration,
  project: configuration,
  "account-settings": accountSettings,
  audit: () => import("../views/audit/Audit.svelte"),
};

const LOADERS = {
  ...PAGES,
  settings: () => import("../views/settings/Settings.svelte"),
  home: () => import("../views/shell/Home.svelte"),
  createKey: () => import("../views/CreateKey.svelte"),
  start: () => import("../views/shell/ProjectStart.svelte"),
};

const SCREENS = { settings: "settings", home: "home", project: "start" };

export const loaded = $state({});
export const failed = $state({});
const asked = {};

export const pull = (id) => {
  asked[id] ??= LOADERS[id]().then(
    ({ default: View }) => {
      failed[id] = false;
      loaded[id] = View;
    },
    () => {
      failed[id] = true;
      delete asked[id];
    },
  );
  return asked[id];
};

export const pullAll = async (alive) => {
  for (const id of Object.keys(LOADERS)) {
    if (!alive()) return;
    if (!loaded[id]) await pull(id);
  }
};

export const pageId = (page, id) =>
  id
    ? page === "review" && id === "agent"
      ? "agentRuns"
      : (DETAIL_VIEWS[page] ?? page)
    : DIRECTORY_KINDS[page]
      ? "directory"
      : GROUP_KINDS[page]
        ? "groups"
        : page;

const codeOf = ({ view, tab, siteKey, id }) =>
  view === "key" ? pageId(keyTab(tab, siteKey), id) : SCREENS[view];

export const warm = (route) => {
  const id = codeOf(route);
  if (id) pull(id);
};

export const ready = (route) => {
  const id = codeOf(route);
  return !id || loaded[id] ? null : pull(id);
};
