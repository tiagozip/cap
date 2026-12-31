export const ROLES = [
  ["viewer", "Viewer"],
  ["editor", "Editor"],
  ["admin", "Admin"],
];

export const roleName = (role) => ROLES.find(([id]) => id === role)?.[1];

const SEE = [
  [0, "Hidden"],
  [1, "View"],
];
const CHANGE = [...SEE, [2, "Edit"]];
const SHOWN = [
  [false, "Hidden"],
  [true, "Shown"],
];

export const AREAS = [
  ["events", "Events and charts", SEE],
  ["rules", "Rules, lists and blocking", CHANGE],
  ["accounts", "Accounts and review", CHANGE],
  ["keys", "Keys, webhooks and connectors", CHANGE],
  ["personal", "Visitor emails and IPs", SHOWN],
  ["secrets", "Secret keys", SHOWN],
];

const DEFAULTS = {
  viewer: {
    events: 1,
    rules: 1,
    accounts: 1,
    keys: 1,
    personal: false,
    secrets: false,
  },
  editor: {
    events: 1,
    rules: 2,
    accounts: 2,
    keys: 2,
    personal: true,
    secrets: true,
  },
};

export const areaValue = (grant, area) =>
  grant.areas?.[area] ?? DEFAULTS[grant.role][area];

export const withArea = (grant, area, value) => {
  const { [area]: _, ...areas } = grant.areas ?? {};
  if (value !== DEFAULTS[grant.role][area]) areas[area] = value;
  return { ...grant, areas };
};

export const describeAccess = ({ admin, access }, names) => {
  if (admin) return "Instance admin";
  if (access.all) return `${roleName(access.all.role)} in all projects`;
  const given = Object.entries(access.projects);
  if (given.length !== 1) return `${given.length} projects`;
  const [[pid, { role }]] = given;
  return `${roleName(role)} in ${names(pid)}`;
};
