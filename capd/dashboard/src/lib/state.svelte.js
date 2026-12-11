import { api, hasAuth, signOut } from "./api.js";

export const app = $state({
  ready: false,
  keys: [],
  projects: [],
  keysError: null,
  key: null,
  loadingKey: false,
  focusHeading: false,
  route: { view: "home" },
  settings: {
    headers: null,
    ratelimit: null,
    cors: null,
    filtering: null,
    ipdb: null,
  },
  eventsPreset: null,
  createKeyOpen: false,
  createKeyProject: null,
  createProject: false,
  webhookPreset: null,
});

export const hasGeoSource = () =>
  !!(app.settings.headers?.countryHeader || app.settings.ipdb?.mode);

const decodeSegment = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const parseHash = () => {
  const [view, a, b, c] = location.hash
    .replace(/^#\/?/, "")
    .split("?")[0]
    .split("/");
  if (view === "keys" && a)
    return {
      view: "key",
      siteKey: a,
      tab: b || "activity",
      ...(c && { id: decodeSegment(c) }),
    };
  if (view === "keys") {
    history.replaceState(null, "", "#/");
    return { view: "home" };
  }
  if (view === "lists") {
    history.replaceState(null, "", "#/settings/lists");
    return { view: "settings", section: "lists" };
  }
  if (view === "settings" && a === "apikeys") {
    history.replaceState(null, "", "#/api");
    return { view: "api" };
  }
  if (view === "settings") return { view: "settings", section: a || null };
  if (view === "api") return { view: "api" };
  if (view === "projects" && a) return { view: "project", id: a };
  if (view === "oauth" && a) return { view: "oauth", id: a };
  return { view: "home" };
};

export function navigate(route) {
  const hash =
    route.view === "key"
      ? `#/keys/${route.siteKey}/${route.tab || "activity"}${route.id ? `/${encodeURIComponent(route.id)}` : ""}`
      : route.view === "settings"
        ? `#/settings${route.section ? `/${route.section}` : ""}`
        : route.view === "api"
          ? "#/api"
          : route.view === "project"
            ? `#/projects/${route.id}`
            : "#/";
  if (location.hash !== hash) history.pushState(null, "", hash);
  app.focusHeading = true;
  applyRoute(parseHash());
}

async function applyRoute(route) {
  if (route.view === "home" && !route.error && app.keys.length) {
    let last = null;
    try {
      last = localStorage.getItem("cap_last_key");
    } catch {}
    const key = app.keys.find((k) => k.siteKey === last) ?? app.keys[0];
    history.replaceState(null, "", `#/keys/${key.siteKey}/activity`);
    route = { view: "key", siteKey: key.siteKey, tab: "activity" };
  }
  const draft = !app.keys.length && app.projects.find((p) => !p.keys.length);
  if (route.view === "home" && !route.error && draft) {
    history.replaceState(null, "", `#/projects/${draft.id}`);
    route = { view: "project", id: draft.id };
  }
  app.route = route;
  document.getElementById("main")?.scrollTo({ top: 0 });
  if (route.view === "key" && app.key?.siteKey !== route.siteKey)
    await loadKey(route.siteKey);
}

export function openEvents(filters = []) {
  app.eventsPreset = filters;
  navigate({ view: "key", siteKey: app.key.siteKey, tab: "events" });
}

export function openAccount(account) {
  navigate({
    view: "key",
    siteKey: app.key.siteKey,
    tab: "users",
    id: account,
  });
}

export async function loadKeys() {
  const keys = await api("GET", "/keys");
  if (keys?.error) {
    app.keysError = keys.error;
    return;
  }
  app.keysError = null;
  app.keys = keys;
  await loadProjects();
}

export async function loadProjects() {
  const list = await api("GET", "/projects");
  app.projects = Array.isArray(list)
    ? list
    : app.keys.map((k) => ({
        id: k.project?.id ?? k.siteKey,
        name: k.project?.name ?? k.name,
        keys: k.project?.keys ?? [{ siteKey: k.siteKey, name: k.name }],
      }));
}

export const projectOf = (siteKey) =>
  app.projects.find((p) => p.keys.some((k) => k.siteKey === siteKey)) ??
  (siteKey && siteKey === app.key?.siteKey && app.key.project) ??
  null;

export const PER_KEY_TABS = [
  "activity",
  "events",
  "protection",
  "configuration",
];

let keyRequest = 0;

export async function loadKey(siteKey, duration) {
  const request = ++keyRequest;
  app.loadingKey = true;
  const data = await api(
    "GET",
    `/keys/${siteKey}${duration ? `?chartDuration=${duration}` : ""}`,
  );
  if (request !== keyRequest) return;
  app.loadingKey = false;
  if (!data || data.error) {
    app.key = null;
    if (app.route.view === "key" && app.route.siteKey === siteKey)
      app.route = {
        view: "home",
        error: data?.error || "Couldn't load this key",
      };
    return;
  }
  try {
    localStorage.setItem("cap_last_key", siteKey);
  } catch {}
  app.key = {
    ...data.key,
    stats: data.stats,
    prevStats: data.prevStats,
    chartData: data.chartData,
  };
}

export async function refreshSettings() {
  const [headers, ratelimit, cors, filtering, ipdb] = await Promise.all(
    ["headers", "ratelimit", "cors", "filtering", "ipdb"].map((s) =>
      api("GET", `/settings/${s}`),
    ),
  );
  const ok = (r) => (r?.error ? null : r);
  app.settings = {
    headers: ok(headers),
    ratelimit: ok(ratelimit),
    cors: ok(cors),
    filtering: ok(filtering),
    ipdb: ok(ipdb),
  };
}

export async function init() {
  if (!hasAuth()) {
    signOut();
    return;
  }
  window.addEventListener("popstate", () => {
    app.focusHeading = true;
    applyRoute(parseHash());
  });
  await Promise.all([refreshSettings(), loadKeys()]);
  await applyRoute(parseHash());
  app.ready = true;
}
