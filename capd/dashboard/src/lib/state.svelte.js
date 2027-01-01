import { tick } from "svelte";
import { arrive, prepare } from "./ahead.js";
import { api, hasAuth, rangeEntries, signOut } from "./api.js";
import { loadMe } from "./me.svelte.js";

export const app = $state({
  ready: false,
  keys: [],
  projects: [],
  keysError: null,
  key: null,
  focusHeading: false,
  route: { view: "home" },
  next: null,
  settings: {
    known: false,
    headers: null,
    ratelimit: null,
    cors: null,
    filtering: null,
    ipdb: null,
  },
  createKeyOpen: false,
  createdKey: null,
  createKeyProject: null,
  createProject: false,
  webhookPreset: null,
  updates: null,
});

export const hasGeoSource = () =>
  !app.settings.known ||
  !!(app.settings.headers?.countryHeader || app.settings.ipdb?.mode);

export const hasNetworkSource = () =>
  !app.settings.known ||
  !!(app.settings.headers?.asnHeader || app.settings.ipdb?.mode);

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

export const heading = () => app.next ?? app.route;

let codeFor = () => null;
export const beforePage = (fn) => {
  codeFor = fn;
};

const VISITED = { cap: true };
const scrolls = new Map();
let at = here();
let turn = 0;

const layers = [];
let layerHere = null;
let returning = null;

const pushEntry = (path) => {
  history[layerHere ? "replaceState" : "pushState"](
    VISITED,
    "",
    pageHref(path),
  );
  layerHere = null;
};

export const addEntry = () => pushEntry(here());

export const holdBack = (close) => {
  const layer = { id: Math.random(), close };
  layers.push(layer);
  if (!layerHere && navigator.userActivation?.isActive !== false) {
    layerHere = layer.id;
    history.pushState({ ...VISITED, layer: layer.id }, "");
  }
  return () => {
    layers.splice(layers.indexOf(layer), 1);
    if (layerHere !== layer.id) return;
    returning = { path: here(), next: null };
    history.back();
  };
};

const settleBack = () => {
  const { path, next } = returning;
  returning = null;
  if (here() !== path) history.replaceState(VISITED, "", pageHref(path));
  if (next) go(next);
};

const leftLayer = (state) => {
  const layer = layers.find((l) => l.id === layerHere);
  layerHere = state?.layer ?? null;
  return state?.cap && !layerHere ? layer : null;
};

const main = () => document.getElementById("main");

const leave = () => {
  if (!app.next) scrolls.set(at, main()?.scrollTop ?? 0);
};

let landing = null;

const landAt = async (top, mine) => {
  landing?.stop();
  landing = null;
  await tick();
  const box = main();
  if (!box || mine !== turn) return;
  box.scrollTo({ top });
  if (box.scrollTop >= top - 1) return;
  const events = ["wheel", "touchstart", "pointerdown", "keydown"];
  const ro = new ResizeObserver(() => {
    if (mine === turn) box.scrollTo({ top });
    if (mine !== turn || box.scrollTop >= top - 1) stop();
  });
  const timer = setTimeout(() => stop(), 3000);
  const stop = () => {
    ro.disconnect();
    clearTimeout(timer);
    for (const name of events) removeEventListener(name, stop, true);
    if (landing?.stop === stop) landing = null;
  };
  landing = { top, stop };
  for (const name of events) addEventListener(name, stop, true);
  ro.observe(box.firstElementChild);
};

export const holdPlace = () =>
  landAt(landing?.top ?? main()?.scrollTop ?? 0, turn);

export const swap = (path) => {
  if (app.next) return;
  if (here() !== path) history.replaceState(history.state, "", pageHref(path));
  at = path;
};

const routeOf = (path) => {
  const raw = path.replace(/^\//, "");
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
  if (view === "lists" || (view === "settings" && a === "lists"))
    return { view: "home", tab: "lists" };
  if (view === "api" || (view === "settings" && a === "apikeys"))
    return { view: "settings", section: "api" };
  if (view === "settings")
    return {
      view: "settings",
      section: a || null,
      ...(b && { id: decodeSegment(b) }),
      query: at < 0 ? "" : raw.slice(at + 1),
    };
  if (view === "projects" && a)
    return { view: "project", id: a, section: b || null };
  if (view === "oauth" && a) return { view: "oauth", id: a };
  return { view: "home" };
};

const parseHash = () => {
  const route = routeOf(here());
  const [view, a] = here().slice(1).split(/[/?]/);
  if (view === "keys" && route.view === "home")
    history.replaceState(history.state, "", pageHref("/"));
  if (view === "api" || (view === "settings" && a === "apikeys"))
    history.replaceState(
      history.state,
      "",
      pageHref(`/settings/${route.section}`),
    );
  return route;
};

export const linkRoute = (link) => {
  if (link.origin !== location.origin || link.target) return null;
  if (!pathMode)
    return link.hash.startsWith("#/") ? routeOf(link.hash.slice(1)) : null;
  if (!link.pathname.startsWith(root)) return null;
  return routeOf(`/${link.pathname.slice(root.length)}${link.search}`);
};

export const currentRoute = () => routeOf(here());

export function navigate(route) {
  go(
    route.view === "key"
      ? `/keys/${route.siteKey}/${route.tab || "activity"}${route.id ? `/${encodeURIComponent(route.id)}` : ""}${route.query ? `?${route.query}` : ""}`
      : route.view === "settings"
        ? `/settings${route.section ? `/${route.section}` : ""}${route.id ? `/${encodeURIComponent(route.id)}` : ""}`
        : route.view === "project"
          ? `/projects/${route.id}${route.section ? `/${route.section}` : ""}`
          : "/",
  );
}

export function go(path) {
  if (returning) {
    returning.next = path;
    return;
  }
  leave();
  if (here() !== path) pushEntry(path);
  applyRoute(parseHash());
}

const firstHome = globalThis.CAP_FIRST?.home ?? null;
const lastKey = () => {
  try {
    return localStorage.getItem("cap_last_key") ?? firstHome;
  } catch {
    return firstHome;
  }
};

const WITHOUT_SETTINGS = new Set([
  "activity",
  "events",
  "bots",
  "accounts",
  "users",
]);
let settings = null;

const settingsFor = ({ view, tab }) =>
  app.settings.known ||
  view === "home" ||
  (view === "key" && WITHOUT_SETTINGS.has(tab))
    ? null
    : settings;

async function applyRoute(route, back = false) {
  const mine = ++turn;
  if (route.view === "home" && !route.error && app.keys.length) {
    const last = lastKey();
    const key = app.keys.find((k) => k.siteKey === last) ?? app.keys[0];
    history.replaceState(
      history.state,
      "",
      pageHref(`/keys/${key.siteKey}/${route.tab ?? "activity"}`),
    );
    route = {
      view: "key",
      siteKey: key.siteKey,
      tab: route.tab ?? "activity",
    };
  }
  const draft = !app.keys.length && app.projects.find((p) => !p.keys.length);
  if (route.view === "home" && !route.error && draft) {
    history.replaceState(history.state, "", pageHref(`/projects/${draft.id}`));
    route = { view: "project", id: draft.id };
  }
  at = here();
  const switching = route.view === "key" && app.key?.siteKey !== route.siteKey;
  if (switching && app.ready && !back) prepare(route, [keyPath(route.siteKey)]);
  const code = codeFor(route);
  const prefs = settingsFor(route);
  const waits = switching || !!code || !!prefs;
  arrive(route, back && !waits);
  let key = app.key;
  app.next = null;
  if (waits) {
    app.next = route;
    const [answer] = await Promise.all([
      switching && fetchKey(route.siteKey),
      code,
      prefs,
    ]);
    if (mine !== turn) return;
    if (switching) key = answer.error ? null : answer;
    if (answer.error) {
      route = { view: "home", error: answer.error };
      await codeFor(route);
      if (mine !== turn) return;
    }
    arrive(route, back);
  }
  app.next = null;
  app.key = key;
  app.route = route;
  app.focusHeading = app.ready;
  if (switching && key)
    try {
      localStorage.setItem("cap_last_key", key.siteKey);
      document.cookie = `cap_last=${key.siteKey}; path=${root}; max-age=31536000; samesite=strict`;
    } catch {}
  main()?.scrollTo({ top: 0 });
  const jumps = route.view === "settings" || /(^|&)section=/.test(route.query);
  const top = back && !jumps && scrolls.get(at);
  if (top) landAt(top, mine);
}

export const toQuery = (entries) =>
  new URLSearchParams(entries)
    .toString()
    .replaceAll("%3A", ":")
    .replaceAll("%2C", ",");

export const filterQuery = (filters) =>
  toQuery(
    filters.flatMap((f) => {
      if (f.startsWith("range:")) return rangeEntries(f.slice(6));
      if (!f.startsWith("window:")) return [["f", f]];
      const [from, to] = f.slice(7).split("-");
      return [
        ["from", from],
        ["to", to],
      ];
    }),
  );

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

const NAV_LIMIT = 200_000;

const rememberNav = () => {
  try {
    const nav = JSON.stringify({ keys: app.keys, projects: app.projects });
    if (nav.length > NAV_LIMIT) localStorage.removeItem("cap_nav");
    else localStorage.setItem("cap_nav", nav);
  } catch {}
};

const recallNav = () => {
  try {
    const { keys, projects } = JSON.parse(localStorage.getItem("cap_nav"));
    if (!Array.isArray(keys) || !Array.isArray(projects)) return;
    app.keys = keys;
    app.projects = projects;
  } catch {}
};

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
  rememberNav();
}

export const projectOf = (siteKey) =>
  app.projects.find((p) => p.keys.some((k) => k.siteKey === siteKey)) ??
  (siteKey && siteKey === app.key?.siteKey && app.key.project) ??
  null;

const hostOf = (origin) => origin.replace(/^https?:\/\//, "");

export const ownSite = (siteKey, host) => {
  const key = app.keys.find((k) => k.siteKey === siteKey);
  const config =
    app.key?.siteKey === siteKey ? app.key.config : (key?.config ?? null);
  return !!config?.corsOrigins?.some((o) =>
    hostOf(o).startsWith("*.")
      ? host.endsWith(hostOf(o).slice(1))
      : hostOf(o) === host,
  );
};

export const keyPath = (siteKey) => `/keys/${siteKey}?stats=false`;

let early = null;

async function fetchKey(siteKey) {
  const ready = early?.siteKey === siteKey && early.answer;
  early = null;
  const data = await (ready || api("GET", keyPath(siteKey)));
  return data?.key ?? { error: data?.error || "Couldn't load this key" };
}

export async function refreshSettings() {
  const [headers, ratelimit, cors, filtering, ipdb] = await Promise.all(
    ["headers", "ratelimit", "cors", "filtering", "ipdb"].map((s) =>
      api("GET", `/settings/${s}`),
    ),
  );
  const ok = (r) => (r?.error ? null : r);
  app.settings = {
    known: true,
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
    history.replaceState(history.state, "", pageHref(location.hash.slice(1)));
  history.replaceState(VISITED, "");
  window.addEventListener("popstate", ({ state }) => {
    const layer = leftLayer(state);
    if (returning) return settleBack();
    if (layer) {
      if (here() !== at) history.replaceState(VISITED, "", pageHref(at));
      layer.close();
      return;
    }
    leave();
    if (!state?.cap) history.replaceState(VISITED, "");
    applyRoute(parseHash(), !!state?.cap);
  });
  if (!pathMode)
    document.addEventListener("click", (e) => {
      const link = e.target.closest?.("a[href^='#/']:not([target])");
      if (
        !link ||
        !layerHere ||
        e.defaultPrevented ||
        e.button ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      )
        return;
      e.preventDefault();
      go(link.hash.slice(1));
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
  const last = first.view === "home" && lastKey();
  const guess = last
    ? { view: "key", siteKey: last, tab: "activity", query: "" }
    : first;
  if (guess.view === "key")
    early = {
      siteKey: guess.siteKey,
      answer: api("GET", keyPath(guess.siteKey)),
    };
  if (guess.view !== "oauth") {
    recallNav();
    app.next = guess;
  }
  const keys = Promise.all([loadKeys(), loadMe()]);
  prepare(guess, [], "auto");
  settings = refreshSettings();
  await keys;
  if (app.keysError) {
    app.keys = [];
    app.projects = [];
  }
  await applyRoute(parseHash());
  app.ready = true;
}
