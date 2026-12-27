import { api } from "../../lib/api.js";
import { projectOf } from "../../lib/state.svelte.js";

const HOLD = 60_000;
const KEPT = 40;
const MINUTE = 60_000;
const PER_MINUTE = 40;
const LISTS_HOLD = 10_000;
const REST = 60;
const kept = new Map();
const flights = new Map();
let sent = [];
let lists = null;

export const eventPath = (siteKey, id) =>
  `/keys/${siteKey}/events/${encodeURIComponent(id)}`;

const held = (path) => {
  const hit = kept.get(path);
  return hit && Date.now() - hit.at < HOLD ? hit.found : null;
};

export const recall = (path) => {
  const found = held(path);
  return found?.ctx ? found : null;
};

const keep = (path, found) => {
  kept.delete(path);
  kept.set(path, { at: Date.now(), found });
  if (kept.size > KEPT) kept.delete(kept.keys().next().value);
};

export const readEvent = (path) => {
  const known = flights.get(path);
  if (known) return known;
  const res = held(path)?.res;
  const event = res ? Promise.resolve(res) : api("GET", `${path}?lists=true`);
  const about = api("GET", `${path}/context`).then((r) =>
    r && !r.error && r.success !== false ? r : null,
  );
  const flight = { event, about };
  flights.set(path, flight);
  Promise.all([event, about]).then(([res, ctx]) => {
    if (flights.get(path) !== flight) return;
    flights.delete(path);
    if (res?.event) keep(path, { res, ctx });
  });
  return flight;
};

export const readyEvent = (siteKey, id) => {
  const path = eventPath(siteKey, id);
  if (navigator.connection?.saveData || recall(path) || flights.has(path))
    return;
  const now = Date.now();
  sent = sent.filter((at) => now - at < MINUTE);
  if (sent.length >= PER_MINUTE) return;
  sent.push(now);
  readEvent(path);
};

export const readyOnRest = (siteKey, id) => (node) => {
  let resting;
  const near = ({ pointerType }) => {
    if (pointerType !== "touch")
      resting = setTimeout(readyEvent, REST, siteKey, id);
  };
  const away = () => clearTimeout(resting);
  node.addEventListener("pointerenter", near);
  node.addEventListener("pointerleave", away);
  return () => {
    away();
    node.removeEventListener("pointerenter", near);
    node.removeEventListener("pointerleave", away);
  };
};

export const scopeOf = (siteKey) => projectOf(siteKey)?.id ?? siteKey;

export const heldLists = (siteKey) =>
  lists?.scope === scopeOf(siteKey) ? lists.found : null;

export const readLists = (siteKey) => {
  const scope = scopeOf(siteKey);
  if (lists?.scope === scope && Date.now() - lists.at < LISTS_HOLD)
    return lists.answer;
  const mine = { scope, at: Date.now(), found: heldLists(siteKey) };
  mine.answer = api("GET", `/lists?project=${siteKey}`).then((found) => {
    if (Array.isArray(found)) {
      mine.found = found;
      return found;
    }
    if (lists === mine) lists = null;
    return null;
  });
  lists = mine;
  return mine.answer;
};

export const forgetEvents = () => {
  kept.clear();
  flights.clear();
  lists = null;
};
