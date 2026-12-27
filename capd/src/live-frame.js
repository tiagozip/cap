import path from "node:path";
import { pathToFileURL } from "node:url";

const MAIN = {
  activity: ["analytics?range=:range"],
  events: ["events?", "analytics?"],
  users: ["entities/user?"],
  accounts: ["accounts/overview?", "accounts/insight?"],
  protection: ["rules"],
  review: ["review?range=all&limit=50"],
};
const ALWAYS = ["/keys", "/projects", "/policy/catalog"];
const RANGES = new Set(["24h", "7d", "30d", "90d", "1y", "all"]);
const VIEWS = new Set(["list", "top", "map", "hours"]);
const COLUMNS = /^[a-z]{2,12}(,[a-z]{2,12}){0,20}$/;
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
const DEADLINE = 600;
const TOO_LATE = 3000;
const FOLD = 768;

const within = (value, least, most, usual) => {
  const n = Number(value);
  return n >= least && n <= most ? n : usual;
};

const zoneOf = (name) => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions()
      .timeZone;
  } catch {
    return null;
  }
};

export const viewOf = (text) => {
  if (typeof text !== "string" || text.length > 400) return null;
  const said = new URLSearchParams(text);
  const width = within(said.get("w"), 320, 8000, 0);
  const zone = said.get("z") && zoneOf(said.get("z"));
  const languages = (said.get("l") ?? "")
    .split(",")
    .filter((tag) => LANGUAGE.test(tag));
  if (!width || !zone || !languages.length) return null;
  const range = said.get("r");
  return {
    width,
    zone,
    languages: languages.slice(0, 4),
    flag: said.get("f") === "1",
    dpr: within(said.get("d"), 0.5, 5, 1),
    range: RANGES.has(range) ? range : "7d",
    stored: [
      ["cap_auth", "{}"],
      ["cap_overview_compare", said.get("c") === "1" ? "1" : null],
      ["cap_events_view", VIEWS.has(said.get("v")) ? said.get("v") : null],
      ["cap_events_dense", said.get("n") === "0" ? "0" : null],
      [
        "cap_events_columns",
        COLUMNS.test(said.get("k")) ? said.get("k") : null,
      ],
      ["cap_sidebar", said.get("s") === "0" ? "0" : null],
      ["cap_sidebar_accounts", said.get("a") === "0" ? "0" : null],
      ["cap_sidebar_width", within(said.get("p"), 200, 360, null)?.toString()],
    ].filter(([, value]) => value),
  };
};

const chartWidth = ({ width, stored }) => {
  if (width < FOLD) return width - 116;
  const kept = Object.fromEntries(stored);
  const side = Math.min(
    Number(kept.cap_sidebar_width ?? 240),
    Math.max(200, width * 0.4),
  );
  return width - (kept.cap_sidebar === "0" ? 8 : side) - 132;
};

let code;
const load = () => {
  code ??= import(
    pathToFileURL(path.resolve("./public/dist/frame/live.mjs")).href
  ).catch(() => null);
  return code;
};

const wait = (ms) =>
  new Promise((done) => {
    setTimeout(done, ms, false).unref?.();
  });

export const liveFrame = async ({ siteKey, tab }, view, paths, read) => {
  if (!Object.hasOwn(MAIN, tab)) return null;
  try {
    const page = await load();
    if (!page) return null;
    const answers = new Map();
    const reads = paths.map(async (path) => {
      const text = await read(path);
      if (text) answers.set(path, text);
    });
    const own = `/keys/${siteKey}/`;
    const main = MAIN[tab].map(
      (path) => `${own}${path.replace(":range", view.range)}`,
    );
    const needed = paths.filter(
      (path) =>
        path === `/keys/${siteKey}?stats=false` ||
        ALWAYS.includes(path) ||
        main.some((m) => (m.endsWith("?") ? path.startsWith(m) : path === m)),
    );
    const late = wait(TOO_LATE);
    const patience = wait(DEADLINE);
    const got = Promise.all(needed.map((path) => reads[paths.indexOf(path)]));
    if ((await Promise.race([got, late])) === false) return null;
    if (needed.some((path) => !answers.has(path))) return null;
    await Promise.race([Promise.all(reads), patience]);
    const frame = page.open(view);
    for (const [name, value] of view.stored) frame.stored.set(name, value);
    for (const [path, text] of answers) frame.answers.set(path, text);
    frame.size.width = view.width;
    const html = await frame.draw({ siteKey, tab }, frame.answers, {
      chart: chartWidth(view),
      dpr: view.dpr,
      flag: view.flag,
    });
    return html
      .replace(/<!--.*?-->/g, "")
      .replaceAll("http://localhost/", "")
      .replace('"sidebar-wrapper"', '"sidebar-wrapper" data-inset="true"');
  } catch {
    return null;
  }
};
