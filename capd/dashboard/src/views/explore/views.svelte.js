import { api } from "../../lib/api.js";

export const savedViews = $state({
  siteKey: null,
  list: [],
  loaded: false,
});

let request = 0;

export async function loadViews(siteKey) {
  const my = ++request;
  if (savedViews.siteKey !== siteKey) {
    savedViews.siteKey = siteKey;
    savedViews.list = [];
    savedViews.loaded = false;
  }
  const res = await api("GET", `/keys/${siteKey}/explore/views`);
  if (my !== request || res?.error) return;
  savedViews.list = res.views ?? [];
  savedViews.loaded = true;
}

export async function saveViews(siteKey, list) {
  const res = await api("PUT", `/keys/${siteKey}/explore/views`, {
    views: list,
  });
  if (res?.error || !res?.success) return res?.error ?? "Couldn't save views";
  if (savedViews.siteKey !== siteKey) return null;
  request++;
  savedViews.list = res.views ?? list;
  return null;
}
