import { api } from "../../lib/api.js";
import { app } from "../../lib/state.svelte.js";

export const activity = $state({ sites: {}, Drop: null });

let busy = false;

export const refreshActivity = async () => {
  if (busy || document.hidden || !app.keys.length) return;
  busy = true;
  try {
    const sites = await api("GET", "/keys/activity");
    if (!sites || sites.error) return;
    activity.sites = sites;
    for (const listed of app.keys) {
      const site = sites[listed.siteKey];
      if (site) listed.solvesLast24h = site.solves;
    }
    activity.Drop ??= (await import("./SolveDrop.svelte")).default;
  } finally {
    busy = false;
  }
};
