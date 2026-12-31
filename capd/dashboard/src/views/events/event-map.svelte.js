import { mapStyle } from "./map-styles.js";

let picked = $state.raw();

export const eventMap = () =>
  picked === undefined ? window.CAP_PAGE?.eventMap : picked;

export const needsReload = (url) => {
  if (!window.CAP_SCRIPT_NONCE) return false;
  const loaded = window.CAP_PAGE?.eventMap;
  if (loaded === false) return true;
  if (mapStyle(url)) return false;
  return URL.parse(loaded || "")?.origin !== URL.parse(url)?.origin;
};

export const useEventMap = (shown, url) => {
  picked = shown && url;
};
