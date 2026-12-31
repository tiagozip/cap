import { firstVisit } from "../../../src/first-visit.js";
import {
  entitiesPath,
  GROUP_KINDS,
  groupsPath,
} from "../views/accounts/directory.js";
import { RANGES, rangeIn } from "../views/accounts/range.svelte.js";
import { read as readFilters } from "../views/events/filter.js";
import {
  authHash,
  authHeader,
  patientFetch,
  qs,
  signOut,
  spanOf,
  url,
  useReads,
} from "./api.js";
import { can, me } from "./me.svelte.js";

const FRESH = 10_000;
const CALM_FRESH = 30_000;
const ARRIVAL = 3000;
const MAX_PATHS = 20;
const MINUTE = 60_000;
const PER_MINUTE = 150;
const WARM_PER_MINUTE = 90;
const UNREPEATABLE =
  /[?&](from|to|cursor|q)=|"(from|to|cursor|page)":|\/accounts\/labels\?|\/(secret|export|progress)(\?|$)|\/events\/(?!sample)|^\/oauth\/(?!grants$)|^\/keys\/[^/]+$/;

const FIGURES =
  /^\/keys\/[^/]+\/(analytics(\/(top|insights|movers|checks))?|gate|events|accounts\/(overview|insight))(\?|$)/;
const CALM =
  /^\/(about|policy\/catalog|settings\/(analytics|assets)|lists\?project=[^&]+|keys\/[^/]+\/(rules|custom-signals|entity-lists|lists|panels|shares|webhooks|feeds|connectors|metrics\?top=0))$/;
const PROBE = /[?&]limit=[01](&|$)/;
const AT_HAND = 1000;
const TAKEN_WITHIN = 50;
const RECENT = 60_000;
const MAX_ANSWERS = 40;
const MAX_LENGTH = 2_000_000;

const MOVED = {
  rules: "protection",
  detection: "protection",
  integration: "configuration",
  metrics: "account-settings",
  signals: "account-settings",
};
const KINDS = {
  "key/users": "user",
  "key/devices": "device",
  "key/ips": "ip",
};
const OUTCOME = /^outcome:(pass|allowed|flagged|fail|challenge|block|limit)$/;
const ONCE = /^\/(policy\/catalog|keys\/[^/]+\/(rules|custom-signals))$/;
const READS_RULES = new Set([
  "key/protection",
  "key/account-settings",
  "key/lists",
]);
const PICKED =
  /(\/(?:entities\/\w+|email-domains|user-groups|clusters|accounts\/(?:overview|insight))\?range=)\w+/;

const ASKED = /(\/explore \{"range":")\w+/;

const KEPT = "cap_recipes";

const remembered = () => {
  try {
    return JSON.parse(localStorage.getItem(KEPT)).map(
      ([name, siteKey, paths]) => [
        name,
        { name, siteKey, paths: new Set(paths) },
      ],
    );
  } catch {
    return [];
  }
};

const recipes = new Map(remembered());
let saving = null;

const remember = () => {
  clearTimeout(saving);
  saving = setTimeout(() => {
    try {
      localStorage.setItem(
        KEPT,
        JSON.stringify(
          [...recipes.values()].map(({ name, siteKey, paths }) => [
            name,
            siteKey,
            [...paths],
          ]),
        ),
      );
    } catch {}
  }, 1000);
};

const usual = ({ name, siteKey, paths }) =>
  firstVisit({ name, siteKey }).every(
    (path) => !path.includes("range=") || paths.has(path),
  );

let telling = null;
const tellServer = () => {
  clearTimeout(telling);
  telling = setTimeout(() => {
    const own = [...recipes.values()].filter((r) => !usual(r));
    const root = new URL(document.baseURI).pathname;
    document.cookie = `cap_own=${own.map((r) => r.name).join(".")}; path=${root}; max-age=31536000; samesite=strict`;
  }, ARRIVAL);
};

const answers = new Map();
const given = globalThis.CAP_FIRST;
const waiting = new Map(
  given && authHash() === given.hash
    ? [...given.answers].map(([path, { answer }]) => [
        path,
        {
          at: Date.now(),
          turn: -1,
          first: true,
          auth: authHeader(),
          abort: new AbortController(),
          answer,
        },
      ])
    : [],
);
let here = null;
let turn = 0;
let warming = 0;
let sent = [];
let restUntil = 0;
let era = 0;
let cameBack = 0;
let owed = new Map();
const fresh = new Map();
let round = 0;
let due = false;
let host = null;

const loaded = new Map();
const lastPart = (path) => path.slice(path.lastIndexOf("/"));

const pageOf = ({ view, siteKey = null, tab, section, id, query }) => {
  if (id) return null;
  const params = new URLSearchParams(query);
  params.delete("section");
  const part = /^(audit|history)$/.test(section) ? section : "";
  const at = MOVED[tab] ?? tab ?? part;
  return { name: `${view}/${at}`, siteKey, query: params.toString() };
};

const same = (a, b) =>
  !!a &&
  !!b &&
  a.name === b.name &&
  a.siteKey === b.siteKey &&
  a.query === b.query;

const EVERYONES =
  /^\/settings\/(headers|ratelimit|cors|filtering|ipdb|analytics|assets|sessions|apikeys)$/;
const askable = (path) => {
  if (me.admin) return true;
  const [, siteKey, own] =
    /^\/keys\/([^/]+)\/(webhooks|shares)/.exec(path) ?? [];
  if (own === "webhooks")
    return (
      can("keys", 2, siteKey) &&
      can("events", 1, siteKey) &&
      can("accounts", 1, siteKey)
    );
  if (own === "shares")
    return can("keys", 1, siteKey) && can("events", 1, siteKey);
  return (
    !(path.startsWith("/settings/") || path.startsWith("/audit")) ||
    EVERYONES.test(path)
  );
};

const knownPaths = (page) => {
  const recipe = recipes.get(page.name);
  if (!recipe) return firstVisit(page);
  if (recipe.siteKey === page.siteKey) return [...recipe.paths];
  const own = `/keys/${recipe.siteKey}/`;
  return [...recipe.paths]
    .filter((path) => !path.startsWith("/projects/"))
    .map((path) =>
      path.startsWith(own)
        ? `/keys/${page.siteKey}/${path.slice(own.length)}`
        : path,
    );
};

const usualPaths = (page) => knownPaths(page).filter(askable);

const eventPaths = ({ siteKey, query }, usual) => {
  const known = readFilters(query);
  const { filters, range, q, tree, slice, keys, by, show, view } = known;
  if (q || tree || slice || keys || by || show || view) return [];
  const found = filters.filter((f) => f.startsWith("outcome:"));
  const outcome = found.length === 1 && found[0].match(OUTCOME)?.[1];
  const rest = outcome ? filters.filter((f) => f !== found[0]) : filters;
  const f = outcome
    ? [...rest, `outcome:${outcome === "pass" ? "allowed" : outcome}`]
    : rest;
  const lists = usual.some((path) => path.includes("&lists=true")) || null;
  return [
    `/keys/${siteKey}/events${qs({ range, f, lists, limit: 60 })}`,
    `/keys/${siteKey}/analytics${qs({ range, f: rest })}`,
  ];
};

const askedPaths = (page, usual) => {
  if (page.name === "key/events") return eventPaths(page, usual);
  const params = new URLSearchParams(page.query);
  const kind = KINDS[page.name];
  if (kind)
    return [
      entitiesPath(page.siteKey, kind, {
        range: rangeIn(RANGES),
        preset: params.get("preset") ?? undefined,
        sort: params.get("sort") ?? undefined,
        search: params.get("q"),
        list: params.get("list"),
        f: params.getAll("f"),
      }),
    ];
  const group = GROUP_KINDS[page.name.slice(4)];
  if (group)
    return [
      groupsPath(page.siteKey, group, {
        range: rangeIn(RANGES),
        sort: params.get("sort") ?? undefined,
        search: params.get("q"),
        f: params.getAll("f"),
      }),
    ];
  if (page.name === "key/bots" && !params.has("since"))
    return [
      `/keys/${page.siteKey}/bots${qs({ range: params.get("range") ?? "7d" })}`,
    ];
  return [];
};

const pathsFor = (page) => {
  const usual = usualPaths(page);
  const paths = page.query
    ? [...usual.filter((path) => CALM.test(path)), ...askedPaths(page, usual)]
    : usual.flatMap((path) => {
        const at =
          page.name === "key/accounts" && path.includes("/explore ")
            ? ASKED
            : PICKED;
        const range = rangeIn(RANGES);
        if (spanOf(range) === range) return path.replace(at, `$1${range}`);
        return at.test(path) ? [] : path;
      });
  return paths.filter(
    (path) =>
      loaded.get(lastPart(path)) !== path ||
      (READS_RULES.has(page.name) && path.endsWith("/rules")),
  );
};

const read = (key, auth, signal, priority) => {
  const at = key.indexOf(" ");
  const asking = at > 0;
  return fetch(url(`server${asking ? key.slice(0, at) : key}`), {
    method: asking ? "POST" : "GET",
    headers: {
      Authorization: auth,
      ...(asking && { "Content-Type": "application/json" }),
    },
    body: asking ? key.slice(at + 1) : undefined,
    priority,
    signal,
  })
    .then((res) => {
      if (res.status === 429) restUntil = Date.now() + MINUTE;
      return res.ok ? res.text() : null;
    })
    .catch(() => null);
};

const drop = () => {
  for (const { abort } of waiting.values()) abort.abort();
  waiting.clear();
  warming++;
};

export const forget = () => {
  era++;
  answers.clear();
  fresh.clear();
  drop();
};

const reusable = (path) => FIGURES.test(path) && !PROBE.test(path);

export const keeper = (path, auth) => {
  const began = era;
  return (text) => {
    if (began !== era || !reusable(path) || text.length > MAX_LENGTH) return;
    answers.delete(path);
    answers.set(path, { at: Date.now(), auth, text });
    if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value);
  };
};

const settled = (text) => {
  const answer = JSON.parse(text);
  if (answer?.range?.to) answer.range = { ...answer.range, from: 0, to: 0 };
  return JSON.stringify(answer);
};

const afterDraw = (run) => {
  let ran = false;
  const once = () => {
    if (ran) return;
    ran = true;
    run();
  };
  requestAnimationFrame(() => setTimeout(once));
  setTimeout(once, 250);
};

const reread = async (path, auth) => {
  try {
    const res = await patientFetch(url(`server${path}`), {
      method: "GET",
      headers: { Authorization: auth },
    });
    if (res.status === 401) signOut();
    const text = await res.text();
    return res.ok && !JSON.parse(text)?.error ? text : null;
  } catch {
    return null;
  }
};

export const recheck = async () => {
  due = false;
  const mine = ++round;
  const asked = owed;
  if (!asked.size) return;
  const began = era;
  const found = await Promise.all(
    [...asked].map(async ([path, { auth }]) => ({
      path,
      auth,
      text: await reread(path, auth),
    })),
  );
  if (mine !== round) return;
  if (began !== era) return recheck();
  if (found.some(({ text }) => text === null)) {
    host?.("failed");
    return;
  }
  owed = new Map();
  const changed = found.some(
    ({ path, text }) => settled(text) !== settled(asked.get(path).text),
  );
  for (const { path, auth, text } of found) {
    keeper(path, auth)(text);
    if (changed) fresh.set(path, { at: Date.now(), auth, text });
  }
  if (!changed) {
    host?.("same");
    return;
  }
  dispatchEvent(new Event("cap:newer"));
  await new Promise((resolve) => setTimeout(resolve, TAKEN_WITHIN));
  if (mine !== round) return;
  const missed =
    began !== era ||
    found.some(
      ({ path, text }) =>
        fresh.has(path) && settled(text) !== settled(asked.get(path).text),
    );
  host?.(missed ? "newer" : "same");
};

export const watchReuse = (fn) => {
  host = fn;
  return () => {
    if (host === fn) host = null;
  };
};

export const onNewer = (load) => {
  const take = () => load();
  addEventListener("cap:newer", take);
  return () => removeEventListener("cap:newer", take);
};

const recall = (path, auth) => {
  const next = fresh.get(path);
  fresh.delete(path);
  if (next?.auth === auth && Date.now() - next.at < AT_HAND) return next.text;
  if (Date.now() - cameBack > ARRIVAL) return null;
  const kept = answers.get(path);
  if (kept?.auth !== auth || Date.now() - kept.at > RECENT) return null;
  answers.delete(path);
  owed.set(path, { auth, text: kept.text });
  if (!due) {
    due = true;
    afterDraw(recheck);
  }
  return kept.text;
};

export function arrive(route, back = false) {
  const page = pageOf(route);
  turn++;
  cameBack = back && route.view === "key" ? Date.now() : 0;
  round++;
  owed = new Map();
  fresh.clear();
  here = page && { ...page, at: Date.now(), paths: new Set() };
}

export function note(path) {
  if (ONCE.test(path)) loaded.set(lastPart(path), path);
  if (!here || here.query || Date.now() - here.at > ARRIVAL) return;
  if (UNREPEATABLE.test(path) || here.paths.size >= MAX_PATHS) return;
  here.paths.add(path);
  recipes.set(here.name, here);
  remember();
  tellServer();
}

const stale = (path, { at }) =>
  Date.now() - at >= (CALM.test(path) ? CALM_FRESH : FRESH);

export function take(path, auth) {
  const entry = waiting.get(path);
  if (
    !entry ||
    entry.turn === turn ||
    entry.spent === turn ||
    (!entry.first && (!here || Date.now() - here.at > ARRIVAL))
  )
    return recall(path, auth);
  if (entry.auth !== auth || stale(path, entry)) {
    waiting.delete(path);
    return recall(path, auth);
  }
  if (entry.taken !== turn) {
    const visit = turn;
    entry.taken = visit;
    afterDraw(() => {
      entry.spent = visit;
      if (!CALM.test(path) && waiting.get(path) === entry) waiting.delete(path);
    });
  }
  return entry.answer;
}

let onRead = () => {};
export const watchReads = (fn) => {
  onRead = fn;
  for (const [path, { first, answer }] of waiting)
    if (first) answer.then((text) => text && fn(path, text));
};

const readAhead = (paths, priority, most) => {
  const auth = authHeader();
  const at = Date.now();
  if (!auth || at < restUntil) return [];
  for (const [path, entry] of waiting)
    if (
      stale(path, entry) ||
      entry.auth !== auth ||
      (entry.taken && !CALM.test(path))
    ) {
      entry.abort.abort();
      waiting.delete(path);
    }
  sent = sent.filter((t) => at - t < MINUTE);
  const wanted = [...new Set(paths)]
    .filter((path) => !waiting.has(path))
    .slice(0, Math.max(0, most - sent.length));
  return wanted.map((path) => {
    sent.push(at);
    const abort = new AbortController();
    const answer = read(path, auth, abort.signal, priority);
    waiting.set(path, { at, turn, auth, abort, answer });
    answer.then((text) => text && onRead(path, text));
    return answer;
  });
};

export function prepare(route, extra = [], priority = "low") {
  const page = pageOf(route);
  if (!page || same(page, here)) return;
  readAhead([...extra, ...pathsFor(page)], priority, PER_MINUTE);
}

export async function prepareAll(routes) {
  const mine = ++warming;
  for (const route of routes) {
    const page = pageOf(route);
    if (!page || same(page, here)) continue;
    await Promise.all(readAhead(pathsFor(page), "low", WARM_PER_MINUTE));
    if (mine !== warming) return;
  }
}

useReads({ forget, keeper, note, take });
