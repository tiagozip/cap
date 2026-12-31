const DIMS =
  "country%2Casn_org%2Cflag%2Cagent%2Creason%2Cbrowser%2Cos%2Cplatform%2Corigin%2Clang";

const RULES = [
  "/policy/catalog",
  "rules",
  "/lists?project=:key",
  "rules/stats?range=7d",
  "metrics?top=0",
  "custom-signals",
];

const PAGES = {
  "key/activity": [
    "/policy/catalog",
    "/settings/analytics",
    "rules",
    "custom-signals",
    "analytics?range=7d",
    `analytics/top?range=7d&dims=${DIMS}&limit=60`,
    "bots?range=7d",
    "analytics/insights?range=7d",
    "analytics?range=1h",
  ],
  "key/events": [
    "/policy/catalog",
    "rules",
    "custom-signals",
    "events?range=24h&limit=60",
    "analytics?range=24h",
  ],
  "key/bots": ["/policy/catalog", "bots?range=7d"],
  "key/gate": ["gate?range=24h"],
  "key/accounts": [
    "/about",
    "rules",
    "custom-signals",
    "accounts/integration",
    "accounts/insight?range=7d&event=login",
    "accounts/insight?range=7d&event=signup",
    "accounts/overview?range=7d&only=risk",
    "review?range=all&limit=0",
  ],
  "key/users": [
    "rules",
    "custom-signals",
    "entity-lists",
    "entities/user?range=7d&preset=all&sort=risk&page=1&limit=100",
  ],
  "key/devices": [
    "entity-lists",
    "entities/device?range=7d&preset=all&sort=risk&page=1&limit=50",
  ],
  "key/ips": [
    "entity-lists",
    "entities/ip?range=7d&preset=all&sort=risk&page=1&limit=50",
  ],
  "key/domains": [
    "email-domains?range=7d&by=domain&sort=users&page=1&limit=50",
  ],
  "key/networks": [
    "user-groups?range=7d&by=network&sort=users&page=1&limit=50",
  ],
  "key/countries": [
    "user-groups?range=7d&by=country&sort=users&page=1&limit=50",
  ],
  "key/browsers": [
    "user-groups?range=7d&by=browser&sort=users&page=1&limit=50",
  ],
  "key/systems": ["user-groups?range=7d&by=os&sort=users&page=1&limit=50"],
  "key/endings": [
    "email-domains?range=7d&by=ending&sort=users&page=1&limit=50",
  ],
  "key/clusters": ["clusters?range=7d&sort=risk&limit=50&offset=0"],
  "key/review": ["panels", "custom-signals", "review?range=all&limit=50"],
  "key/protection": [
    ...RULES,
    "analytics/checks?range=7d",
    "analytics/top?range=7d&dims=reason&f=type%3Aredeem&f=outcome%3Ablock&limit=100",
  ],
  "key/account-settings": [
    ...RULES,
    "signals?range=7d",
    "review/quality",
    "analytics/top?range=7d&dims=flag&f=action%3Asignup&limit=100&keys=all",
    "connectors",
  ],
  "key/lists": [...RULES, "lists"],
  "key/configuration": [
    "/settings/assets",
    "events?range=30d&limit=1&f=type%3Aredeem&f=outcome%3Apass&f=-origin%3A:host",
    "events?range=30d&limit=1&f=type%3Asiteverify",
    "analytics/unchecked-sites",
    "shares",
    "analytics/insights?range=7d&only=solve",
  ],
  "key/project": ["/policy/catalog", "/about", "webhooks", "feeds", "panels"],
  "settings/audit": ["/audit?limit=50"],
  "settings/": [
    "/settings/apikeys",
    "/oauth/grants",
    "/settings/webhooks",
    "/policy/catalog",
    "/settings/ipdb",
    "/settings/analytics",
    "/settings/server",
    "/settings/sessions",
    "/settings/proxy-auth",
    "/settings/login-background",
    "/settings/assets",
    "/settings/update-check",
    "/settings/updates",
    "/about",
  ],
};

const START = [
  "/me",
  "/keys",
  "/projects",
  "/settings/headers",
  "/settings/ratelimit",
  "/settings/cors",
  "/settings/filtering",
  "/settings/ipdb",
  "/settings/updates",
  "/settings/assets",
];

const ALIASES = { overview: "activity" };

export const pageAt = (path, search = "") => {
  const [view, siteKey, tab = "activity", ...more] = path
    .split("/")
    .filter(Boolean);
  if (view !== "keys" || !siteKey || more.length || search) return null;
  if (!/^[\w-]{1,64}$/.test(siteKey)) return null;
  const name = `key/${ALIASES[tab] ?? tab}`;
  return Object.hasOwn(PAGES, name) ? { name, siteKey } : null;
};

export const startOf = (page) => [
  ...(page ? [`/keys/${page.siteKey}?stats=false`] : []),
  ...START,
  ...(page?.name === "key/activity" ? ["/keys/activity"] : []),
];

export const firstVisit = (
  { name, siteKey },
  host = globalThis.location?.host,
) =>
  (PAGES[name] ?? []).map((path) =>
    (path[0] === "/" ? path : `/keys/:key/${path}`)
      .replace(":key", siteKey)
      .replace(":host", () => encodeURIComponent(host)),
  );
