import { api } from "../../lib/api.js";
import { navigate } from "../../lib/state.svelte.js";

export const KIND_TABS = { user: "users", device: "devices", ip: "ips" };
export const LIST_KINDS = { user: "account", device: "visitor", ip: "ip" };

export const entityLists = $state({
  siteKey: null,
  list: [],
  loaded: false,
  filter: "",
});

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

export const hashList = () =>
  new URLSearchParams(location.hash.split("?")[1] ?? "").get("list") ?? "";

export function setListFilter(siteKey, tab, id) {
  entityLists.filter = id;
  const q = id ? `?list=${encodeURIComponent(id)}` : "";
  history.replaceState(null, "", `#/keys/${siteKey}/${tab}${q}`);
}

export function openList(siteKey, list) {
  const tab = KIND_TABS[list.kind] ?? "users";
  entityLists.filter = list.id;
  navigate({ view: "key", siteKey, tab });
  setListFilter(siteKey, tab, list.id);
}
