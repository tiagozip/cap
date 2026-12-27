import { SvelteMap } from "svelte/reactivity";

export const unsaved = new SvelteMap();
export const drafts = new Map();

export const listChange = (key, label, target, before, after, empty) => ({
  key,
  label,
  target,
  added: after.filter((v) => !before.includes(v)),
  removed: before.filter((v) => !after.includes(v)),
  cleared: !after.length,
  empty,
});

export const onOff = (on) => (on ? "On" : "Off");
