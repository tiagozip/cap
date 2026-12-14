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

const pathMode = !!document.querySelector("base[href]");
const root = new URL(document.baseURI).pathname;

export const pageHref = (path) =>
  pathMode ? path.replace(/^\//, "") || "./" : `#${path}`;

export const here = () =>
  pathMode
    ? `/${location.pathname.slice(root.length)}${location.search}`
    : location.hash.slice(1) || "/";

export const pageQuery = () => new URLSearchParams(here().split("?")[1] ?? "");

export const swap = (path) => {
  if (here() !== path) history.replaceState(null, "", pageHref(path));
};

const parseHash = () => {
  const raw = here().replace(/^\//, "");
  const at = raw.indexOf("?");
  const [view, a, b, c] = (at < 0 ? raw : raw.slice(0, at)).split("/");
  if (view === "keys" && a)
    return {
      view: "key",
      siteKey: a,
      tab: b || "activity",
      query: at < 0 ? "" : raw.slice(at + 1),
      ...(c && { id: decodeSegment(c) }),
    };
  if (view === "keys") {
    history.replaceState(null, "", pageHref("/"));
    return { view: "home" };
  }
  if (view === "lists") {
    history.replaceState(null, "", pageHref("/settings/lists"));
    return { view: "settings", section: "lists" };
  }
  if (view === "settings" && a === "apikeys") {
    history.replaceState(null, "", pageHref("/api"));
    return { view: "api" };
  }
  if (view === "settings") return { view: "settings", section: a || null };
  if (view === "api") return { view: "api" };
  if (view === "projects" && a) return { view: "project", id: a };
  if (view === "oauth" && a) return { view: "oauth", id: a };
  return { view: "home" };
};

export function navigate(route) {
  go(
    route.view === "key"
      ? `/keys/${route.siteKey}/${route.tab || "activity"}${route.id ? `/${encodeURIComponent(route.id)}` : ""}${route.query ? `?${route.query}` : ""}`
      : route.view === "settings"
        ? `/settings${route.section ? `/${route.section}` : ""}`
        : route.view === "api"
          ? "/api"
          : route.view === "project"
            ? `/projects/${route.id}`
            : "/",
  );
}

export function go(path) {
  if (here() !== path) history.pushState(null, "", pageHref(path));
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
    history.replaceState(null, "", pageHref(`/keys/${key.siteKey}/activity`));
    route = { view: "key", siteKey: key.siteKey, tab: "activity" };
  }
  const draft = !app.keys.length && app.projects.find((p) => !p.keys.length);
  if (route.view === "home" && !route.error && draft) {
    history.replaceState(null, "", pageHref(`/projects/${draft.id}`));
    route = { view: "project", id: draft.id };
  }
  app.route = route;
  document.getElementById("main")?.scrollTo({ top: 0 });
  if (route.view === "key" && app.key?.siteKey !== route.siteKey)
    await loadKey(route.siteKey);
}

export const toQuery = (entries) =>
  new URLSearchParams(entries)
    .toString()
    .replaceAll("%3A", ":")
    .replaceAll("%2C", ",");

export const filterQuery = (filters) =>
  toQuery(
    filters.flatMap((f) => {
      if (f.startsWith("range:")) return [["range", f.slice(6)]];
      if (!f.startsWith("window:")) return [["f", f]];
      const [from, to] = f.slice(7).split("-");
      return [
        ["from", from],
        ["to", to],
      ];
    }),
  );

export const hashFilters = (query) => {
  const q = new URLSearchParams(query);
  return [
    ...q.getAll("f"),
    q.get("range") && `range:${q.get("range")}`,
    q.get("from") && q.get("to") && `window:${q.get("from")}-${q.get("to")}`,
  ].filter(Boolean);
};

export const keyHref = (tab, filters = [], siteKey = app.key?.siteKey) => {
  const query = filterQuery(filters);
  return pageHref(`/keys/${siteKey}/${tab}${query ? `?${query}` : ""}`);
};

export function setQuery(query) {
  const r = app.route;
  if (r.view !== "key") return;
  swap(
    `/keys/${r.siteKey}/${r.tab}${r.id ? `/${encodeURIComponent(r.id)}` : ""}${query ? `?${query}` : ""}`,
  );
  r.query = query;
}

export function openEvents(filters = [], siteKey = app.key.siteKey) {
  navigate({
    view: "key",
    siteKey,
    tab: "events",
    query: filterQuery(filters),
  });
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
  const [keys, list] = await Promise.all([
    api("GET", "/keys"),
    api("GET", "/projects"),
  ]);
  if (keys?.error) {
    app.keysError = keys.error;
    return;
  }
  app.keysError = null;
  app.keys = keys;
  await loadProjects(list);
}

export async function loadProjects(prefetched) {
  const list = prefetched ?? (await api("GET", "/projects"));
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
  if (pathMode && location.hash.startsWith("#/"))
    history.replaceState(null, "", pageHref(location.hash.slice(1)));
  window.addEventListener("popstate", () => {
    app.focusHeading = true;
    applyRoute(parseHash());
  });
  if (pathMode)
    document.addEventListener("click", (e) => {
      if (
        e.defaultPrevented ||
        e.button ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      )
        return;
      const a = e.target.closest?.("a[href]");
      if (
        !a ||
        a.target ||
        a.hasAttribute("download") ||
        a.origin !== location.origin
      )
        return;
      const path = a.pathname.slice(root.length);
      if (
        !a.pathname.startsWith(root) ||
        !/^(keys|settings|api|projects|oauth)(\/|$)|^$/.test(path)
      )
        return;
      if (a.hash && a.pathname === location.pathname) return;
      e.preventDefault();
      go(`/${path}${a.search}`);
    });
  const first = parseHash();
  await Promise.all([
    refreshSettings(),
    loadKeys(),
    first.view === "key" && loadKey(first.siteKey),
  ]);
  await applyRoute(parseHash());
  app.ready = true;
}
