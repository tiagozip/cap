import { api, qs } from "../../lib/api.js";
import { navigate, pageHref, pageQuery } from "../../lib/state.svelte.js";

export const KIND_TABS = { user: "users", device: "devices", ip: "ips" };
export const LIST_KINDS = { user: "account", device: "visitor", ip: "ip" };

export const LIST_RANGE = "7d";

export const entityLists = $state({
  siteKey: null,
  list: [],
  loaded: false,
  filter: "",
});

export const listPath = (
  siteKey,
  id,
  { range, search = "", kind = "", page = 1 },
) =>
  `/keys/${siteKey}/lists/${encodeURIComponent(id)}${qs({ range, search, kind, page, limit: 50 })}`;

let request = 0;

export async function loadEntityLists(siteKey) {
  const my = ++request;
  if (entityLists.siteKey !== siteKey) {
    entityLists.siteKey = siteKey;
    entityLists.list = [];
    entityLists.loaded = false;
  }
  const res = await api("GET", `/keys/${siteKey}/entity-lists`);
  if (my !== request || !Array.isArray(res)) return;
  entityLists.list = res.toSorted((a, b) => a.name.localeCompare(b.name));
  entityLists.loaded = true;
}

export const refreshEntityLists = (siteKey) =>
  entityLists.siteKey === siteKey && loadEntityLists(siteKey);

export const hashList = () => pageQuery().get("list") ?? "";

export function setListFilter(siteKey, tab, id) {
  entityLists.filter = id;
  const q = id ? `?list=${encodeURIComponent(id)}` : "";
  history.replaceState(null, "", pageHref(`/keys/${siteKey}/${tab}${q}`));
}

export function openList(siteKey, list) {
  const tab = KIND_TABS[list.kind] ?? "users";
  entityLists.filter = list.id;
  navigate({ view: "key", siteKey, tab });
  setListFilter(siteKey, tab, list.id);
}
