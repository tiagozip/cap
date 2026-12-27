import { api, authHeader, qs, url } from "../../lib/api.js";
import { linkRoute } from "../../lib/state.svelte.js";
import { answersEra } from "./answers.js";
import { RANGES, rangeIn } from "./range.svelte.js";

const LIMIT = 80;
const MINUTE = 60_000;
const HELD = 15_000;
const PER_MINUTE = 80;
const PROFILES = ["users", "devices", "ips", "signals"];
const answers = new Map();
const flights = new Map();
const spots = new Map();
let sent = [];
let restUntil = 0;

export const recall = (key) => answers.get(key) ?? null;

export const keep = (key, data) => {
  answers.delete(key);
  if (!data) return;
  answers.set(key, data);
  if (answers.size > LIMIT) answers.delete(answers.keys().next().value);
};

export const early = (key) => {
  const flight = flights.get(key);
  return flight?.era === answersEra() ? flight.answer : null;
};

const hold = (key, answer, time) => {
  const flight = { era: answersEra(), answer };
  flights.set(key, flight);
  answer.then((data) =>
    setTimeout(
      () => {
        if (flights.get(key) === flight) flights.delete(key);
      },
      data ? time : 0,
    ),
  );
};

const FIELDS = { users: "account", devices: "fp", ips: "ip" };

export const history = async (path, range) => {
  const [, , siteKey, tab, id] = path.split("/");
  const r = await api("POST", `/keys/${siteKey}/explore`, {
    range,
    filters: {
      $and: [{ field: FIELDS[tab], op: "eq", value: decodeURIComponent(id) }],
    },
    groupBy: "rule",
    split: { field: "outcome" },
    pageSize: 20,
  });
  const found = r?.series ? r : null;
  keep(`${path}|${range}|history`, found);
  return found;
};

export const ahead = (key, path) => {
  const now = Date.now();
  const auth = authHeader();
  if (!auth || answers.has(key) || flights.has(key) || now < restUntil) return;
  if (navigator.connection?.saveData) return;
  sent = sent.filter((t) => now - t < MINUTE);
  if (sent.length >= PER_MINUTE) return;
  sent.push(now);
  const [profile, range] = key.split("|");
  const held = FIELDS[profile.split("/")[3]] ? HELD : 0;
  if (held) {
    sent.push(now);
    hold(`${key}|history`, history(profile, range), held);
  }
  const flight = fetch(url(`server${path}`), {
    headers: { Authorization: auth },
  })
    .then((res) => {
      if (res.status === 429) restUntil = Date.now() + MINUTE;
      return res.ok ? res.json() : null;
    })
    .then((data) => {
      if (!data || data.error) return null;
      keep(key, data);
      return data;
    })
    .catch(() => null);
  hold(key, flight, held);
};

export const warm = (link) => {
  const { siteKey, tab, id } = linkRoute(link) ?? {};
  if (!id || !PROFILES.includes(tab)) return;
  const path = `/keys/${siteKey}/${tab}/${encodeURIComponent(id)}`;
  const range = tab === "signals" ? rangeIn(RANGES) : "all";
  ahead(`${path}|${range}`, `${path}${qs({ range })}`);
};

export const holdPlace = () => {
  const main = document.getElementById("main");
  const entry = window.navigation?.currentEntry?.key;
  if (!main || !entry) return;
  const at = spots.get(entry);
  if (at) main.scrollTop = at;
  const save = () => spots.set(entry, main.scrollTop);
  main.addEventListener("scroll", save, { passive: true });
  return () => main.removeEventListener("scroll", save);
};
