import { api } from "../../lib/api.js";
import { navigate } from "../../lib/state.svelte.js";

export const savedViews = $state({
  siteKey: null,
  list: [],
  loaded: false,
  active: null,
  pending: null,
});

let request = 0;

export async function loadViews(siteKey) {
  const my = ++request;
  if (savedViews.siteKey !== siteKey) {
    savedViews.siteKey = siteKey;
    savedViews.list = [];
    savedViews.loaded = false;
    savedViews.active = null;
  }
  const res = await api("GET", `/keys/${siteKey}/explore/views?counts=true`);
  if (my !== request || res?.error) return;
  savedViews.list = res.views ?? [];
  savedViews.loaded = true;
}

export async function saveViews(siteKey, list) {
  const res = await api("PUT", `/keys/${siteKey}/explore/views`, {
    views: list.map(({ count, ...v }) => v),
  });
  if (res?.error || !res?.success) return res?.error ?? "Couldn't save views";
  savedViews.list = list;
  loadViews(siteKey);
  return null;
}

export function openView(siteKey, id) {
  savedViews.pending = id;
  savedViews.active = id;
  navigate({ view: "key", siteKey, tab: "explore" });
  history.replaceState(null, "", `#/keys/${siteKey}/explore?view=${id}`);
}
