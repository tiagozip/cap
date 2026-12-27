import { api } from "../../lib/api.js";

let shared = null;

export const serverSettings = () => {
  if (!shared) {
    shared = api("GET", "/settings/server");
    queueMicrotask(() => {
      shared = null;
    });
  }
  return shared;
};
