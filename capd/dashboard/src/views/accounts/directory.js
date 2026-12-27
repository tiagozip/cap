import { qs } from "../../lib/api.js";

const DWELL = 60;

export const GROUP_KINDS = {
  networks: "network",
  countries: "country",
  browsers: "browser",
  systems: "os",
  domains: "domain",
  endings: "ending",
};

export const pageSize = (kind) => (kind === "user" ? 100 : 50);

export const entitiesPath = (
  siteKey,
  kind,
  {
    range,
    preset = "all",
    sort = "risk",
    search,
    list,
    f,
    page = 1,
    limit = pageSize(kind),
  },
) =>
  `/keys/${siteKey}/entities/${kind}${qs({ range, preset, sort, search, list, f, page, limit })}`;

export const groupsPath = (
  siteKey,
  kind,
  { range, sort = "users", search, f, page = 1 },
) => {
  const mail = kind === "domain" || kind === "ending";
  return `/keys/${siteKey}/${mail ? "email-domains" : "user-groups"}${qs({ range, by: kind, sort, search, f, page, limit: 50 })}`;
};

export const pointer = () => {
  let timer;
  const leave = () => clearTimeout(timer);
  const rest = (run) => {
    leave();
    timer = setTimeout(run, DWELL);
  };
  return { rest, leave };
};
