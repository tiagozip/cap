import "svelte/internal/flags/async";
import { render } from "svelte/server";
import App from "../src/App.svelte";
import { catalog } from "../src/lib/catalog.svelte.js";
import { drawnSize } from "../src/lib/drawn-size.js";
import { pull } from "../src/lib/pages.svelte.js";
import { app } from "../src/lib/state.svelte.js";
import { kept } from "../src/polish/overview/returning.js";
import { activity } from "../src/polish/shell/activity.svelte.js";
import { nameSignals } from "../src/views/accounts/custom-signals.js";
import { setWaiting } from "../src/views/accounts/waiting.svelte.js";
import { DIRECTORY_KINDS } from "../src/views/keyTabs.js";
import { sidebarWidth } from "../src/views/shell/width.svelte.js";

const SETTINGS = ["headers", "ratelimit", "cors", "filtering", "ipdb"];

export const draw = async ({ siteKey, tab }, answers, size) => {
  const read = (path) => {
    const text = answers.get(path);
    return text ? JSON.parse(text) : null;
  };
  const from = (path) => read(`/keys/${siteKey}/${path}`);
  const { key, ...found } = read(`/keys/${siteKey}?stats=false`);
  Object.assign(drawnSize, {
    chart: size.chart,
    dpr: size.dpr,
    flag: size.flag,
  });
  const side = Number.parseFloat(localStorage.getItem("cap_sidebar_width"));
  sidebarWidth.px = Number.isFinite(side) ? side : null;
  location.hash = `#/keys/${siteKey}/${tab}`;
  const codes = read("/policy/catalog");
  if (codes) Object.assign(catalog, codes, { loaded: true });
  const route = { view: "key", siteKey, tab, query: "" };
  Object.assign(app, {
    ready: true,
    keys: read("/keys"),
    projects: read("/projects"),
    key: { ...key, ...found },
    route,
    settings: {
      known: true,
      ...Object.fromEntries(
        SETTINGS.map((name) => [name, read(`/settings/${name}`)]),
      ),
    },
  });
  activity.sites = read("/keys/activity") ?? {};
  const waiting = from("review?range=all&limit=0")?.total;
  if (typeof waiting === "number") setWaiting(siteKey, waiting);
  nameSignals(from("custom-signals")?.signals ?? []);
  if (tab === "activity")
    kept.set(siteKey, {
      results: new Map(),
      live: from("analytics?range=1h")?.summary?.challenges ?? null,
    });
  await pull(DIRECTORY_KINDS[tab] ? "directory" : tab);
  return (await render(App)).body;
};
