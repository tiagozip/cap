import { db } from "#db";
import { keysOf, scopeOf } from "../account/scope.js";

export const AREAS = ["events", "rules", "accounts", "keys"];
export const ROLES = ["admin", "editor", "viewer"];

const ROLE_ACCESS = {
  admin: {
    events: 1,
    rules: 2,
    accounts: 2,
    keys: 2,
    personal: true,
    secrets: true,
    manage: true,
  },
  editor: {
    events: 1,
    rules: 2,
    accounts: 2,
    keys: 2,
    personal: true,
    secrets: true,
    manage: false,
  },
  viewer: {
    events: 1,
    rules: 1,
    accounts: 1,
    keys: 1,
    personal: false,
    secrets: false,
    manage: false,
  },
};

const NOTHING = {
  events: 0,
  rules: 0,
  accounts: 0,
  keys: 0,
  personal: false,
  secrets: false,
  manage: false,
};

const level = (value, most) =>
  Number.isInteger(value) ? Math.min(Math.max(value, 0), most) : undefined;

export function cleanGrant(grant) {
  if (!grant || !ROLES.includes(grant.role)) return null;
  const out = { role: grant.role };
  if (grant.role === "admin") return out;
  const base = ROLE_ACCESS[grant.role];
  const areas = {};
  for (const area of AREAS) {
    const value = level(grant.areas?.[area], area === "events" ? 1 : 2);
    if (value !== undefined && value !== base[area]) areas[area] = value;
  }
  for (const flag of ["personal", "secrets"])
    if (
      typeof grant.areas?.[flag] === "boolean" &&
      grant.areas[flag] !== base[flag]
    )
      areas[flag] = grant.areas[flag];
  if (Object.keys(areas).length) out.areas = areas;
  const keys = [...new Set(grant.keys ?? [])].filter(
    (k) => typeof k === "string" && k.length <= 64,
  );
  if (keys.length) out.keys = keys;
  return out;
}

export function accessOf(grant) {
  const base = ROLE_ACCESS[grant?.role];
  if (!base) return NOTHING;
  if (grant.role === "admin") return base;
  const access = { ...base, ...grant.areas };
  if (!grant.keys?.length) return access;
  return { ...access, rules: 0, accounts: 0, limited: true };
}

export function cleanAccess(access) {
  const all = cleanGrant(access?.all);
  if (all) delete all.keys;
  return {
    ...(all && { all }),
    projects: Object.fromEntries(
      Object.entries(access?.projects ?? {})
        .map(([pid, grant]) => [pid, cleanGrant(grant)])
        .filter(([pid, grant]) => grant && pid.length <= 64),
    ),
  };
}

export const grantFor = (access, pid) =>
  Object.hasOwn(access.projects, pid) ? access.projects[pid] : access.all;

export async function personScope(person) {
  if (person.admin) return undefined;
  const { access } = person;
  const keyAccess = new Map();
  const candidates = access.all
    ? await db.smembers("keys")
    : (await Promise.all(Object.keys(access.projects).map(keysOf))).flat();
  await Promise.all(
    candidates.map(async (sk) => {
      const grant = grantFor(access, await scopeOf(sk));
      if (!grant || (grant.keys && !grant.keys.includes(sk))) return;
      keyAccess.set(sk, accessOf(grant));
    }),
  );
  return {
    person: person.id,
    siteKeys: [...keyAccess.keys()],
    keyAccess,
    projectAccess: async (pid) => {
      const granted = accessOf(grantFor(access, pid));
      return granted.limited ? NOTHING : granted;
    },
    everyProject: accessOf(access.all),
  };
}

export function narrowScope(owner, limits) {
  if (!owner) return limits;
  const siteKeys = limits.siteKeys
    ? owner.siteKeys.filter((k) => limits.siteKeys.includes(k))
    : owner.siteKeys;
  const partial = !!limits.siteKeys;
  const covers = async (pid) =>
    (await keysOf(pid)).every((k) => siteKeys.includes(k));
  return {
    ...limits,
    person: owner.person,
    siteKeys,
    keyAccess: owner.keyAccess,
    partial,
    projectAccess: async (pid) =>
      !partial || (await covers(pid)) ? owner.projectAccess(pid) : NOTHING,
    everyProject: partial ? NOTHING : owner.everyProject,
  };
}

const VIEW = 1;
const EDIT = 2;

const on = (area, need, extra) => ({ [area]: need, ...extra });
const personal = { personal: true };
const everything = { events: VIEW, accounts: VIEW };

const KEY_ROUTES = [
  ["GET", "", {}],
  ["DELETE", "", { manage: true }],
  ["PUT", "config", "config"],
  ["PUT|DELETE", "strict", on("rules", EDIT)],
  ["POST", "rotate-secret", on("keys", EDIT, { secrets: true })],
  ["GET", "secret", on("keys", VIEW, { secrets: true })],
  ["GET", "geo-stats", on("events", VIEW)],
  ["GET", "gate", on("events", VIEW)],
  ["GET", "analytics(/.*)?", on("events", VIEW)],
  ["GET", "events/export", on("events", VIEW, personal)],
  ["GET", "events(/.*)?", on("events", VIEW)],
  ["GET", "bots(/.*)?", on("events", VIEW)],
  ["POST", "bots/:id/blocks", on("rules", EDIT)],
  ["GET", "explore/(schema|views)", on("events", VIEW)],
  ["POST", "explore", on("events", VIEW)],
  ["PUT", "explore/views", on("rules", EDIT)],
  [
    "GET",
    "query/schema",
    on("events", VIEW, { accounts: VIEW, personal: true }),
  ],
  ["POST", "query", on("events", VIEW, { accounts: VIEW, personal: true })],
  ["POST", "act", on("rules", EDIT, { accounts: EDIT, personal: true })],
  ["POST", "(block|unblock)-ip", on("rules", EDIT)],
  ["GET", "blocked-ips", on("rules", VIEW)],
  ["GET", "lists(/.*)?", on("rules", VIEW)],
  ["GET", "audit", on("rules", VIEW, personal)],
  ["POST", "rules/(preview|backtest)", on("rules", VIEW)],
  ["GET", "rules(/.*)?", on("rules", VIEW)],
  ["PUT", "rules", on("rules", EDIT)],
  ["POST", "rules/revisions/:revision/restore", on("rules", EDIT)],
  ["DELETE", "accounts(/data)?", { manage: true }],
  ["GET", "accounts/(export|lookup)", on("accounts", VIEW, personal)],
  ["POST", "accounts/lookup", on("accounts", VIEW, personal)],
  ["GET", "entities/:kind/export", on("accounts", VIEW, personal)],
  ["GET", "users/:account/export", on("accounts", VIEW, personal)],
  ["GET", "ips/:ip", on("accounts", VIEW, personal)],
  ["GET", "panels/:id/users/:account", on("accounts", VIEW, personal)],
  ["POST", "panels/:id/users/:account/actions", on("accounts", EDIT, personal)],
  ["GET", "panels", on("accounts", VIEW)],
  ["POST|PUT|DELETE", "panels(/:id)?", { manage: true }],
  ["PUT", "review/agent", { manage: true }],
  ["POST|DELETE", "review/agent/worker", { manage: true }],
  ["GET", "review/agent/runs/.*", on("accounts", VIEW, personal)],
  [
    "GET",
    "(accounts|users|devices|entities|entity-lists|clusters|email-domains|user-groups|signals|signal-weights|custom-signals|metrics|review|blocks)(/.*)?",
    on("accounts", VIEW),
  ],
  [
    "POST|PUT|DELETE",
    "(accounts|users|signal-weights|custom-signals|metrics|review|blocks|flags)(/.*)?",
    on("accounts", EDIT),
  ],
  ["GET", "connectors", on("keys", EDIT, { accounts: VIEW })],
  [
    "PUT|DELETE|POST",
    "connectors/.*",
    on("keys", EDIT, { accounts: EDIT, personal: true }),
  ],
  ["GET", "webhooks", on("keys", EDIT, everything)],
  ["GET", "feeds", on("keys", EDIT, { rules: VIEW })],
  [
    "POST|PUT|DELETE",
    "feeds(/.*)?",
    on("keys", EDIT, { rules: EDIT, personal: true }),
  ],
  [
    "GET",
    "webhooks/:id/deliveries",
    on("keys", EDIT, { ...everything, ...personal }),
  ],
  [
    "POST|PUT|DELETE",
    "webhooks(/.*)?",
    on("keys", EDIT, { ...everything, ...personal }),
  ],
  ["GET", "shares", on("keys", VIEW, { events: VIEW })],
  ["POST|DELETE", "shares(/:id)?", on("keys", EDIT, { events: VIEW })],
].map(([methods, path, need]) => [
  new RegExp(`^(${methods})$`),
  new RegExp(`^${path}$`),
  need,
]);

const ANYONE = new Set([
  "GET /keys",
  "GET /keys/activity",
  "GET /projects",
  "GET /policy/catalog",
  "GET /about",
  "GET /docs",
  "GET /api-docs",
  "GET /lists",
  "POST /logout",
  "GET /settings/headers",
  "GET /settings/ratelimit",
  "GET /settings/cors",
  "GET /settings/filtering",
  "GET /settings/ipdb",
  "GET /settings/analytics",
  "GET /settings/assets",
  "GET /settings/sessions",
  "GET /settings/apikeys",
  "POST /settings/apikeys",
  "DELETE /settings/apikeys/:id",
]);

const OWN_PAGES = /^(\/me|\/people|\/oauth)(\/|$)/;

const KEY_FIELDS = new Set([
  "name",
  "corsOrigins",
  "ratelimitMax",
  "ratelimitDuration",
  "requiredHeaders",
  "blockNonBrowserUA",
]);

const configNeeds = (body, access) => {
  const need = {};
  for (const field of Object.keys(body ?? {})) {
    if (field === "account") need.accounts = EDIT;
    else if (KEY_FIELDS.has(field) || access.limited) need.keys = EDIT;
    else need.rules = EDIT;
  }
  return Object.keys(need).length ? need : { keys: EDIT };
};

export const allows = (access, need) =>
  Object.entries(need).every(([name, value]) =>
    value === true ? access[name] === true : (access[name] ?? 0) >= value,
  );

const WHAT = {
  events: "events and charts",
  rules: "rules and lists",
  accounts: "accounts",
  keys: "keys, webhooks and connectors",
  personal: "visitors' emails and IPs",
  secrets: "secret keys",
  manage: "this project's people and data",
};

const refuse = (set, access, need) => {
  set.status = 403;
  const [missing, value] =
    Object.entries(need ?? {}).find(
      ([name, v]) => !allows(access ?? NOTHING, { [name]: v }),
    ) ?? [];
  const verb =
    missing === "manage" ? "manage" : value === EDIT ? "change" : "see";
  return {
    success: false,
    error: missing
      ? `You don't have access to ${verb} ${WHAT[missing]}.`
      : "Only instance admins can do this.",
    code: "NO_ACCESS",
  };
};

const routeNeeds = (method, rest, body, access) => {
  const found = KEY_ROUTES.find(([m, p]) => m.test(method) && p.test(rest));
  if (!found) return null;
  return found[2] === "config" ? configNeeds(body, access) : found[2];
};

const methodOf = (request) =>
  request.method === "HEAD" ? "GET" : request.method;

export async function personGuard(ctx, listProject) {
  const { scope, request, route, params, body, set } = ctx;
  if (!scope?.person || !scope.keyAccess) return;
  const method = methodOf(request);
  const path = String(route ?? "").replace(/^\/server(?=\/)/, "");
  if (ANYONE.has(`${method} ${path}`) || OWN_PAGES.test(path)) return;

  if (path === "/live") {
    const access = scope.keyAccess.get(params?.siteKey);
    return allows(access ?? NOTHING, { events: VIEW })
      ? undefined
      : refuse(set, access, { events: VIEW });
  }

  if (path.startsWith("/keys/:siteKey")) {
    const access =
      scope.siteKeys.includes(params?.siteKey) &&
      scope.keyAccess.get(params.siteKey);
    if (!access) {
      set.status = 403;
      return {
        success: false,
        error: "You don't have access to this site key.",
        code: "NO_ACCESS",
      };
    }
    const need = routeNeeds(
      method,
      path.slice("/keys/:siteKey".length).replace(/^\//, ""),
      body,
      access,
    );
    if (!need) return refuse(set);
    ctx.access = access;
    if (!allows(access, need)) return refuse(set, access, need);
    const others = Array.isArray(body?.keys) ? body.keys : [];
    for (const sk of path.includes("/webhooks") ? others : [])
      if (!allows(scope.keyAccess.get(sk) ?? NOTHING, need))
        return refuse(set, scope.keyAccess.get(sk), need);
    return;
  }

  if (path === "/keys" && method === "POST") {
    const need = { keys: EDIT, secrets: true };
    const pid = body?.project;
    const access = pid
      ? await scope.projectAccess(await projectOf(pid))
      : scope.everyProject;
    return allows(access, need) ? undefined : refuse(set, access, need);
  }

  if (path === "/projects" && method === "POST") {
    const need = { manage: true };
    return allows(scope.everyProject, need)
      ? undefined
      : refuse(set, scope.everyProject, need);
  }

  if (path.startsWith("/projects/:pid")) {
    const access = await scope.projectAccess(await projectOf(params.pid));
    if (path === "/projects/:pid" && method === "GET")
      return allows(access, { events: VIEW }) ||
        AREAS.some((area) => access[area])
        ? undefined
        : refuse(set, access, { events: VIEW });
    if (path === "/projects/:pid/audit") {
      const need = { rules: VIEW, personal: true };
      return allows(access, need) ? undefined : refuse(set, access, need);
    }
    if (path === "/projects/:pid" && method === "PATCH") {
      const need = {
        ...(body?.account && { accounts: EDIT }),
        ...(body?.name !== undefined && { manage: true }),
      };
      return Object.keys(need).length && allows(access, need)
        ? undefined
        : refuse(set, access, need);
    }
    const need = { manage: true };
    if (!allows(access, need)) return refuse(set, access, need);
    const moved = body?.siteKey ?? params.sk;
    if (moved) {
      const from = await scope.projectAccess(await scopeOf(moved));
      if (!allows(from, need)) return refuse(set, from, need);
    }
    return;
  }

  if (path === "/lists" && method === "POST") {
    const need = { rules: EDIT };
    if (!body?.project) {
      set.status = 400;
      return {
        success: false,
        error: "Send the project this list belongs to.",
      };
    }
    const access = await scope.projectAccess(await scopeOf(body.project));
    return allows(access, need) ? undefined : refuse(set, access, need);
  }

  if (path.startsWith("/lists/:id")) {
    const need = { rules: method === "GET" ? VIEW : EDIT };
    const project = await listProject(params.id);
    const access = project ? await scope.projectAccess(project) : NOTHING;
    ctx.access = access;
    return allows(access, need) ? undefined : refuse(set, access, need);
  }

  return refuse(set);
}

async function projectOf(id) {
  const [name, to] = await db.hmget(`project:${id}`, ["name", "to"]);
  if (to) return scopeOf(to);
  return name ? id : scopeOf(String(id));
}

export const canSeeLists = async (scope, project) =>
  !scope?.projectAccess ||
  allows(await scope.projectAccess(project), { rules: VIEW });

export const hidesPersonal = ({ scope, access }) =>
  !!scope?.keyAccess &&
  (access
    ? !access.personal
    : [...scope.keyAccess.values()].some((a) => !a.personal));

export const reachesKeys = (scope) =>
  !scope?.siteKeys || (!!scope.person && !scope.partial);
