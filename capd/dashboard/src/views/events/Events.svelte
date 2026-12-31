<script>
import { onMount, tick, untrack } from "svelte";
import { cubicOut } from "svelte/easing";
import { botName, namedBotId } from "../../../../src/policy/bots.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Checkbox,
  Empty,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
  PageHeader,
  RangePicker,
  Segmented,
  Table,
  Tabs,
} from "../../components/cap/index.js";
import { swatchFill } from "../../components/ui/chart/colors.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  Kbd,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Toggle,
} from "../../components/ui/index.js";
import { toast as kitToast } from "../../components/ui/toast.svelte.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { onNewer } from "../../lib/ahead.js";
import { api, authHeader, liveEvents, qs, url } from "../../lib/api.js";
import {
  addRuleNames,
  agentName,
  catalog,
  fetchRules,
  isRiskFlag,
  loadCatalog,
  OUTCOMES,
  reasonLabel,
  ruleName,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { firstRows, rowsInView } from "../../lib/first-rows.svelte.js";
import { compact, fullFmt, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import {
  addEntry,
  app,
  hasNetworkSource,
  navigate,
  projectOf,
  setQuery,
  toQuery,
} from "../../lib/state.svelte.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import { isEventId, scrollToTop } from "../../lib/utils.js";
import { readyEvent, readyOnRest } from "../../polish/event-detail/known.js";
import TopView, { TOP_DIMS } from "../../polish/events/TopView.svelte";
import { setup } from "../../polish/first-run/setup.svelte.js";
import { unfoldRow } from "../../polish/settings-c/motion.js";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import { lazy } from "../accounts/lazy.js";
import WorldMap from "../activity/WorldMap.svelte";
import Creature from "../bots/Creature.svelte";
import { ask } from "../explore/answers.js";
import { FIELD_LABELS, GROUPS, lowerLabel, prune } from "../explore/fields.js";
import { loadViews, savedViews, saveViews } from "../explore/views.svelte.js";
import { accountsOn, EVENT_VIEWS } from "../keyTabs.js";
import PageTabs from "../PageTabs.svelte";
import { ruleDraft } from "../rules/draft.svelte.js";
import AddToListModal, { prefetchLists } from "./AddToListModal.svelte";
import { asRule } from "./asRule.js";
import Cell from "./Cell.svelte";
import {
  columnLabel,
  columnsFor,
  defaultColumns,
  inOrder,
  SHORT_FIELDS,
} from "./columns.js";
import EventDrawer from "./EventDrawer.svelte";
import {
  fromView,
  GROUP_IDS,
  hoist,
  read,
  TOKEN_FIELDS,
  toView,
  wholeTree,
  write,
} from "./filter.js";
import { groupRequest } from "./grouped.js";
import Histogram from "./Histogram.svelte";
import HourGrid from "./HourGrid.svelte";
import {
  accountKind,
  CHALLENGE_TTL,
  failedReport,
  groupSolves,
  isFlagged,
} from "./labels.js";
import NetworkLogo from "./NetworkLogo.svelte";
import SearchBar from "./SearchBar.svelte";
import { allowedOf, rejectedOf } from "./tally.js";
import Value from "./Value.svelte";

const RANGES = [
  { id: "1h", short: "1h", label: "Past hour", long: "the last hour" },
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
  { id: "1y", short: "1y", label: "Past year", long: "the last year" },
  { id: "all", short: "All", label: "All time", long: "the full history" },
];
const DECISIONS = {
  issued: ["Issued", "text-muted-foreground"],
  timeout: ["Not solved", "text-muted-foreground"],
  pass: ["Allowed", "text-foreground"],
  flagged: ["Flagged", "font-medium text-warning-ink"],
  fail: ["Failed", "font-medium text-muted-foreground"],
  block: ["Blocked", "font-medium text-destructive"],
  limit: ["Rate limited", "font-medium text-violet"],
  challenge: ["Asked for a code", "font-medium text-warning-ink"],
  gated: ["Challenged", "text-foreground"],
  maze: ["Sent to maze", "font-medium text-warning-ink"],
};
const KINDS = {
  challenge: ["Challenge issued", "radar", "bg-muted text-muted-foreground"],
  redeem: ["Challenge solved", "check", "bg-foreground/8 text-foreground"],
  siteverify: ["Token verified", "key", "bg-foreground/8 text-foreground"],
  gate: ["Page request", "globe", "bg-muted text-muted-foreground"],
};
const clock = new Intl.DateTimeFormat(locale, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat(locale, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const dayOf = (ts) => new Date(ts).toDateString();
const decisionNote = (e) => {
  if (e.type === "gate")
    return e.reason === "trapped" ? "Trapped crawler" : (e.rule ?? "");
  if (e.rule) return ruleName(e.rule) ?? "Matched a rule";
  if (e.agent) return agentName(e.agent);
  if (e.reason && e.reason !== "rate_limited" && !failedReport(e))
    return reasonLabel(e.reason);
  const risks = e.flags?.filter(isRiskFlag) ?? [];
  if (!risks.length) return "";
  const weight = (f) => catalog.risk.weights[f] ?? 0;
  const [first] = risks.toSorted((a, b) => weight(b) - weight(a));
  const { text } = signalInfo(first);
  return risks.length === 1 ? text : `${text}, ${risks.length - 1} more`;
};
const VERBS = { flagged: "Flag", block: "Block", pass: "Allow" };
const withoutVerb = (text, decision) => {
  const verb = VERBS[decision];
  if (!verb || !text.startsWith(`${verb} `)) return text;
  const rest = text.slice(verb.length + 1);
  return rest[0].toUpperCase() + rest.slice(1);
};
const issued = (x) => x.type === "challenge" && x.outcome === "pass";
const STEP_NAMES = {
  challenge: "Challenge request",
  redeem: "Solve",
  siteverify: "Token check",
  gate: "Page request",
};
const failedKind = (x) =>
  x.outcome === "fail" && (x.type === "redeem" || x.type === "siteverify")
    ? [STEP_NAMES[x.type], "x", "bg-muted text-muted-foreground"]
    : null;
const accountOf = (e, g) => {
  const { events } = g;
  const failed = events.some((x) => /:succeeded$/.test(x.action))
    ? null
    : events.find(failedReport);
  return failed ?? (e.type === "account" ? e : null);
};
const failReason = (e) =>
  e.reason && e.reason !== "other" ? reasonLabel(e.reason) : "";
const childName = (e) =>
  failedReport(e) || e.type === "account"
    ? accountKind(e)[0]
    : ((e.outcome === "pass" ? KINDS[e.type]?.[0] : STEP_NAMES[e.type]) ??
      e.type);
const childNote = (e) => {
  if (failedReport(e)) return failReason(e);
  if (e.type === "challenge") return e.origin ?? "";
  if (e.type === "redeem" && e.outcome === "pass" && e.solve_ms)
    return `in ${latency(e.solve_ms)}`;
  return e.outcome !== "pass" && e.reason ? reasonLabel(e.reason) : "";
};
const kindNote = (e) => {
  if (failedReport(e)) return failReason(e);
  if (e.type === "gate") return `${e.origin ?? ""}${e.path ?? ""}`;
  if (e.type === "redeem" && e.outcome === "pass" && e.solve_ms)
    return `Solved in ${latency(e.solve_ms)}`;
  return e.type === "siteverify" ? "From your server" : "";
};
const PAGE = 60;
const KEEP = 200;
const PULL_GAP = 900;
const SHOW_GAP = 250;
const LONGEST_SPREAD = 1500;
const TABS = {
  all: ["All"],
  ...Object.fromEntries(
    ["pass", "flagged", "block", "fail", "limit", "challenge"].map((id) => [
      id,
      [OUTCOMES[id === "pass" ? "allowed" : id].label, OUTCOMES[id].color],
    ]),
  ),
};
const short = (v) => {
  if (v < 1000) return String(v);
  const [size, unit] = v < 999_500 ? [1e3, "k"] : [1e6, "M"];
  return `${Number((v / size).toPrecision(3))}${unit}`;
};

const sk = app.key.siteKey;
const n = (v) => nf.format(v ?? 0);

const people = accountsOn(sk);
const siblings = (projectOf(sk)?.keys ?? []).filter((k) => k.siteKey !== sk);
const SCOPE_KEY = `cap_events_keys:${projectOf(sk)?.id ?? sk}`;
const COLUMNS_KEY = "cap_events_columns";
const stored = (name) => {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
};
const store = (name, value) => {
  try {
    if (value == null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {}
};

const seat = (list) => {
  const found = list.filter((f) => f.startsWith("outcome:"));
  const id = found[0]?.slice(8).replace(/^allowed$/, "pass");
  if (found.length !== 1 || id === "all" || !Object.hasOwn(TABS, id))
    return { outcome: "all", rest: list };
  return { outcome: id, rest: list.filter((f) => f !== found[0]) };
};

let written = app.route.query ?? "";
const initial = read(written);
const seated = seat(initial.filters);

let range = $state(initial.range);
let outcome = $state(seated.outcome);
let filters = $state(seated.rest);
let q = $state(initial.q);
let tree = $state.raw(initial.tree);
let usual = $state(siblings.length > 0 && stored(SCOPE_KEY) === "all");
let project = $state(
  siblings.length > 0 &&
    (initial.keys ? initial.keys === "all" : usual && !written),
);
let by = $state(initial.by);
let split = $state(initial.split);
let limit = $state(initial.limit);
let style = $state(initial.style);
let viewId = $state(null);
let baseline = $state("");
let opening = $state(!!initial.view);
let saving = $state(false);
let naming = $state(false);
let advancing = $state(false);
let everything = $state(false);
let beat = $state(0);
let menu = $state(null);
let columns = $state.raw(stored(COLUMNS_KEY)?.split(",") ?? null);

const PARTS = {
  Advanced: lazy(() => import("./Advanced.svelte")),
  Grouped: lazy(() => import("./Grouped.svelte")),
  SavedView: lazy(() => import("./SavedView.svelte")),
  Selection: lazy(() => import("./Selection.svelte")),
  SplitChart: lazy(() => import("./SplitChart.svelte")),
  ValueMenu: lazy(() => import("../explore/ValueMenu.svelte")),
};
let parts = $state.raw({});
const need = async (id) => {
  if (parts[id]) return;
  try {
    const View = await PARTS[id]();
    parts = { ...parts, [id]: View };
  } catch {
    toast("Couldn't load this part of the page. Try again.", "error");
  }
};

let expanded = $state(new Set());
let rows = $state.raw([]);
let cursor = $state(null);
let trail = $state([{ cursor: null, start: 0 }]);
let page = $state(0);
const start = $derived(trail[page].start);
let before = $state.raw([]);
let loading = $state(true);
let failed = $state("");
let loadingMore = $state(false);
let overview = $state.raw(null);
let custom = $state(null);
let zoomed = $state(false);
let live = $state(false);
let drawerId = $state(null);
let drawerStep = $state(null);
let drawerKey = $state(sk);
let drawerGroup = $state(null);
let drawerOpen = $state(false);
let seq = 0;
let pending = $state.raw([]);
let chosen = $state(new Map());
let anchor = null;
let shifted = false;
let listing = $state(null);
let rate = $state(null);
let beats = [];
let gapped = false;
let coming = [];
let next = 0;
let queued = 0;
let landed = new Set();
let hush = false;
const rateText = (r) =>
  r >= 1000 ? compact(r) : r >= 10 ? String(Math.round(r)) : r.toFixed(1);

const choose = (id, on) => {
  if (everything) {
    everything = false;
    pickPage(true);
  }
  const next = new Map(chosen);
  const ids = mainIds();
  const from = ids.indexOf(anchor);
  const to = ids.indexOf(id);
  const span =
    shifted && from >= 0 && to >= 0
      ? ids.slice(Math.min(from, to), Math.max(from, to) + 1)
      : [id];
  for (const x of span) {
    if (!on) next.delete(x);
    else if (!next.has(x)) next.set(x, clientOf(x));
  }
  anchor = id;
  shifted = false;
  chosen = next;
};

const picked = (id) => everything || chosen.has(id);
const unpick = () => {
  everything = false;
  chosen = new Map();
};

const chosenIds = $derived([
  ...new Set([...chosen].flatMap(([id, c]) => c.ids ?? [id])),
]);
const chosenIps = $derived([
  ...new Set(
    [...chosen.values()]
      .map((w) => (w.type === "siteverify" ? null : w.ip))
      .filter(Boolean),
  ),
]);

async function copyIps() {
  try {
    await writeClipboard(chosenIps.join("\n"));
    toast(
      `Copied ${chosenIps.length} ${chosenIps.length === 1 ? "IP" : "IPs"}`,
    );
  } catch {
    toast("Couldn't copy to the clipboard", "error");
  }
}

const addChosen = () => {
  if (chosenIps.length)
    listing = chosenIps.map((value) => ({ kind: "ip", value }));
};

const held = () => {
  const first = document.querySelector("#evTable tbody tr");
  const bar = document.getElementById("evSticky")?.getBoundingClientRect();
  return !!first && !!bar && first.getBoundingClientRect().top < bar.bottom - 1;
};

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const reading = () =>
  drawerOpen ||
  held() ||
  !!document.querySelector(
    "#evTable tbody:hover, #evTable tbody :focus-visible, #evNew:hover",
  );

function place(list, cut) {
  const next = cut ? list : [...list, ...rows].toSorted((a, b) => b.ts - a.ts);
  rows = next.slice(0, KEEP);
  if (cut || next.length > KEEP) {
    const last = rows.at(-1);
    cursor = `${last.ts}.${last.id}`;
  }
}

const drawn = firstRows(
  () => rowsInView(430, 40),
  () => solves.length,
);

const forget = () => {
  clearTimeout(next);
  next = 0;
  coming = [];
  pending = [];
  gapped = false;
};

const admit = (list, cut) => {
  landed = new Set(list.map((e) => e.id));
  place(list, cut);
};

const wait = () => {
  if (next) return;
  next = setTimeout(show, Math.max(SHOW_GAP, coming[0].due - Date.now()));
};

const show = () => {
  next = 0;
  if (!coming.length) return;
  if (reading()) {
    pending = [...coming.map(({ e }) => e).reverse(), ...pending];
    coming = [];
    return;
  }
  const now = Date.now();
  const later = coming.findIndex(({ due }) => due > now);
  const list = coming.splice(0, later < 0 ? coming.length : later);
  if (list.length) admit(list.map(({ e }) => e));
  if (coming.length) wait();
};

const queue = (list) => {
  const now = Date.now();
  const apart = Math.min(now - queued, LONGEST_SPREAD) / list.length;
  queued = now;
  for (const [i, e] of list.toReversed().entries())
    coming.push({ e, due: now + i * apart });
  wait();
};

const flush = () => {
  const list = [...coming.map(({ e }) => e).reverse(), ...pending];
  const cut = gapped;
  forget();
  if (list.length) admit(list, cut);
};

const flash = (events) => (row) => {
  const fresh = events.filter((e) => landed.delete(e.id));
  if (!fresh.length || calm()) return;
  row.animate([{ backgroundColor: "var(--accent)" }, {}], {
    duration: 400,
    easing: "ease-out",
  });
};

let releasing;
const release = () => {
  clearTimeout(releasing);
  releasing = setTimeout(() => {
    if (live && pending.length && !reading()) flush();
  }, 200);
};

const rise =
  (_, { from = -6 } = {}) =>
  ({ direction }) =>
    calm()
      ? { duration: 100, css: (t) => `opacity:${t}` }
      : direction === "out"
        ? {
            duration: 120,
            easing: cubicOut,
            css: (t, u) =>
              `opacity:${t};transform:translateY(${(u * from) / 2}px)`,
          }
        : {
            duration: 150,
            easing: cubicOut,
            css: (t, u) =>
              `opacity:${t};transform:translateY(${u * from}px) scale(${0.96 + t * 0.04})`,
          };

const fold = (row) => (hush ? { duration: 0 } : unfoldRow(row));

const unfold = async (id, want, quiet = false) => {
  const next = new Set(expanded);
  if (want) next.add(id);
  else next.delete(id);
  hush = quiet;
  expanded = next;
  await tick();
  hush = false;
};
const MAP_DIMS = [["country", "Countries"]];
const VIEWS = { list: "Time", top: "Top", map: "Map", hours: "Hours" };
let view = $state(
  (() => {
    try {
      const v = initial.show ?? localStorage.getItem("cap_events_view");
      return Object.hasOwn(VIEWS, v) ? v : "list";
    } catch {
      return "list";
    }
  })(),
);
let board = $state.raw({ view: null });
let booted = $state(false);
let dense = $state(
  (() => {
    try {
      return localStorage.getItem("cap_events_dense") !== "0";
    } catch {
      return true;
    }
  })(),
);
$effect(() => {
  const v = dense ? "1" : "0";
  try {
    localStorage.setItem("cap_events_dense", v);
  } catch {}
});
const span = () => (custom ? { from: custom.from, to: custom.to } : { range });

const BOARD_HOLD = 30_000;
const boards = new Map();
const boardPath = (want) => {
  const query = { ...span(), f: queryFilters, q, ...where };
  return want === "hours"
    ? `/keys/${sk}/analytics/insights${qs({ ...query, only: "hours" })}`
    : `/keys/${sk}/analytics/top${qs({
        ...query,
        dims:
          want === "top" ? TOP_DIMS.map(([d]) => d).join(",") : "country,city",
        limit: want === "top" ? 5 : 100,
      })}`;
};

const askBoard = (want, again = false) => {
  const path = boardPath(want);
  const hit = boards.get(path);
  if (hit && !again && Date.now() - hit.at < BOARD_HOLD) return hit;
  const entry = { at: Date.now(), res: hit?.res };
  entry.done = api("GET", path).then((res) => {
    if (res && !res.error) entry.res = res;
    else if (boards.get(path) === entry) boards.delete(path);
    return res;
  });
  boards.delete(path);
  boards.set(path, entry);
  if (boards.size > 8) boards.delete(boards.keys().next().value);
  return entry;
};

const readBoard = (want, res) => {
  if (!res || res.error) return { failed: true };
  if (want !== "hours" || outcome === "all") return res;
  return { hours: res.hours.map((h) => ({ ...h, bad: 0 })) };
};

let boardSeq = 0;
async function loadBoard(again = false) {
  const my = ++boardSeq;
  const want = view;
  const entry = askBoard(want, again);
  const show = (res) => {
    board = { view: want, outcome, rangeText, data: readBoard(want, res) };
  };
  if (entry.res) show(entry.res);
  const res = await entry.done;
  if (my === boardSeq) show(res);
}
const shownView = $derived(
  view === "list" ? "list" : (board.view ?? (booted ? "list" : view)),
);

let valuesFor = "";
let values = null;
const SUGGEST_DIMS = `country,asn_org,browser,os,platform,origin,lang,reason,verdict,agent,flag,ip,rule${people ? ",action" : ""}`;
const findUsers = async (search) => {
  const res = await ask(
    "GET",
    `/keys/${sk}/entities/user${qs({ ...span(), search, sort: "events", limit: 6 })}`,
  );
  for (const [id, name] of Object.entries(res?.labels ?? {}))
    accountLabels[id] ??= name;
  return res?.rows?.map((r) => ({ value: r.v, n: r.events }));
};
const suggestValues = () => {
  const at = qs({
    ...span(),
    f: queryFilters,
    ...where,
    dims: SUGGEST_DIMS,
    limit: 40,
  });
  if (at !== valuesFor || !values) {
    valuesFor = at;
    values = api("GET", `/keys/${sk}/analytics/top${at}`).then((res) =>
      res?.error ? null : res,
    );
    values.then((res) => {
      if (!res && valuesFor === at) values = null;
    });
  }
  return values;
};

const setView = (v) => {
  store("cap_events_view", v);
  view = v;
  if (v !== "list") {
    loadBoard();
    return;
  }
  boardSeq++;
  board = { view: null };
};
const warmView = (id) => {
  if (id !== "list" && id !== view) askBoard(id);
};

const pickTop = (next) => setFilters([...filters, ...next]);

const setGroup = (id) => {
  if (id === by) return;
  remember();
  by = id;
  live = false;
  unpick();
  addEntry();
  if (!id) refresh();
};
const warmGroup = (id) => {
  need("Grouped");
  ask(
    "POST",
    `/keys/${sk}/explore`,
    groupRequest({ by: id, tree: whole, range: slot }),
  );
};
const groupings = GROUP_IDS.filter(
  (id) => people || !["account", "action"].includes(id),
);
const splits = [
  "outcome",
  "type",
  "country",
  "browser",
  "os",
  "rule",
  "asn_org",
  "ip",
  "fp",
  ...(people ? ["action", "signal", "account"] : []),
];
const SHOWN = {
  all: "All events",
  captcha: "Captcha events",
  account: "Account events",
};
const TYPE_TOKENS = { captcha: "-type:account", account: "type:account" };
const kindShown = $derived(
  Object.keys(TYPE_TOKENS).find((id) => filters.includes(TYPE_TOKENS[id])) ??
    "all",
);
const showKind = (id) =>
  setFilters([
    ...filters.filter((f) => !Object.values(TYPE_TOKENS).includes(f)),
    ...(TYPE_TOKENS[id] ? [TYPE_TOKENS[id]] : []),
  ]);
const STYLE_LABELS = { bar: "Bars", line: "Lines", top: "Ranking" };
const warmMenu = () => {
  if (savedViews.siteKey !== sk || !savedViews.loaded) loadViews(sk);
};
const PASSED = { field: "outcome", op: "eq", value: "pass" };
const anyPass = (field, value) =>
  field === "outcome" && value === "pass" && outcome === "all";
const alsoMatch = (leaf) => {
  tree = { $and: [...(tree ? (tree.$and ?? [tree]) : []), leaf] };
};
const drillInto = (field, value) =>
  visit(() => {
    by = null;
    if (anyPass(field, value)) {
      alsoMatch(PASSED);
      return;
    }
    const token = `${field}:${value}`;
    if (field === "outcome" && Object.hasOwn(TABS, value)) outcome = value;
    else
      filters = [...filters.filter((f) => !f.startsWith(`${field}:`)), token];
  });

const rangeInfo = $derived(RANGES.find((r) => r.id === range));
const rangeText = $derived(custom ? "this time range" : rangeInfo.long);
const SPLIT = { pass: "allowed" };
const filtersFor = (id) =>
  id === "all" ? filters : [...filters, `outcome:${SPLIT[id] ?? id}`];
const queryFilters = $derived(filtersFor(outcome));
const pruned = $derived(prune(tree));
const where = $derived({
  keys: project ? "all" : undefined,
  tree: pruned ? JSON.stringify(pruned) : undefined,
});
const whole = $derived(
  wholeTree({ filters: queryFilters, q, tree: pruned }, project ? null : sk),
);
const slot = $derived(custom ? { from: custom.from, to: custom.to } : range);
const splitting = $derived(split !== "outcome" || style !== "bar");
const narrowed = $derived(
  outcome !== "all" || filters.length > 0 || !!q || !!pruned,
);
const fresh = $derived.by(() => {
  const s = setup[sk];
  if (!s || s.hidden || s.startedDone || narrowed || custom || project)
    return false;
  const c = s.counts;
  return !!c && c.challenges + c.solved + c.verified === 0;
});
const summary = $derived(overview?.summary);
const COUNTS = {
  all: (x) =>
    x.total ??
    allowedOf(x) +
      x.flagged +
      rejectedOf(x) +
      x.blocked +
      x.limited +
      (x.challenged ?? 0),
  pass: allowedOf,
  flagged: (x) => x.flagged,
  fail: rejectedOf,
  block: (x) => x.blocked,
  limit: (x) => x.limited,
  challenge: (x) => x.challenged ?? 0,
};
const counts = $derived.by(() => {
  if (!summary) return null;
  const parts =
    custom && !zoomed
      ? overview.series.filter((x) => x.b >= custom.from && x.b < custom.to)
      : [summary];
  return Object.fromEntries(
    Object.entries(COUNTS).map(([id, count]) => [
      id,
      parts.reduce((a, x) => a + (count(x) ?? 0), 0),
    ]),
  );
});
const tabs = $derived(
  Object.keys(TABS).filter(
    (id) => id !== "challenge" || outcome === id || counts?.challenge > 0,
  ),
);
const total = $derived(counts?.[outcome] ?? 0);
let grouped = new Map();
const solves = $derived.by(() => {
  const next = groupSolves(rows, Date.now() - CHALLENGE_TTL, before).map(
    (g) => {
      const last = grouped.get(g.id);
      const same =
        last?.ts === g.ts &&
        last.timedOut === g.timedOut &&
        last.events.length === g.events.length &&
        last.events.every((e, i) => e === g.events[i]);
      return same ? last : g;
    },
  );
  grouped = new Map(next.map((g) => [g.id, g]));
  return next;
});
const mainIds = () => solves.map((g) => g.main.id);
const clientOf = (id) => {
  const g = solves.find((x) => x.main.id === id);
  return g ? { ...g.client, ids: g.events.map((e) => e.id) } : {};
};
const pageAll = $derived(
  solves.length > 0 && solves.every((g) => picked(g.main.id)),
);
const pickPage = (v) => {
  everything = false;
  const next = new Map(chosen);
  for (const g of solves) {
    if (v) next.set(g.main.id, clientOf(g.main.id));
    else next.delete(g.main.id);
  }
  chosen = next;
};

const possible = $derived(columnsFor({ people, project }));
const withLists = $derived(!!columns?.includes("lists") || undefined);
let namedOn = $state(false);
$effect(() => {
  if (rows.some((e) => e.account)) namedOn = true;
});
const shownColumns = $derived.by(() => {
  if (columns)
    return possible.filter(
      (id) => id === "time" || id === "event" || columns.includes(id),
    );
  const named = namedOn || rows.some((e) => e.account);
  return defaultColumns({ people, project }).filter(
    (id) => id !== "user" || named,
  );
});
const toggleColumn = (id, on) => {
  const next = on
    ? inOrder([...shownColumns, id])
    : shownColumns.filter((c) => c !== id);
  const usualOnes = defaultColumns({ people, project });
  columns =
    next.length === usualOnes.length && next.every((c) => usualOnes.includes(c))
      ? null
      : next;
  if (!viewId) store(COLUMNS_KEY, columns?.join(","));
  if (id === "lists" && on) refresh();
};

const HEADS = {
  time: "w-px min-w-31 ps-10 max-lg:hidden",
  policy: "w-px min-w-28 max-lg:hidden",
  scores: "w-px min-w-15 max-lg:hidden",
  event: "w-full",
  visitor: "w-px min-w-50 max-lg:hidden",
};
const ASN_SIZES = [
  ["w-64 min-[1400px]:w-76", ""],
  ["w-44 min-[1600px]:w-76", "max-[1599px]:hidden"],
  ["w-44 min-[1800px]:w-76", "max-[1799px]:hidden"],
];
const asnSize = $derived(
  dense
    ? ASN_SIZES[Math.min(2, Math.max(0, shownColumns.length - 6))]
    : ["w-52", ""],
);
const WIDTHS = {
  key: "min-w-40",
  user: "min-w-52",
  device: "min-w-48",
  lists: "min-w-48",
  changes: "min-w-48",
  signals: "min-w-64",
};
const widthOf = (col) =>
  WIDTHS[col] ?? (SHORT_FIELDS.has(col) ? "min-w-40" : "min-w-64");
const seen = (col) =>
  columns
    ? "max-lg:hidden"
    : col === "location"
      ? "max-[1359px]:hidden"
      : col === "user"
        ? "max-xl:hidden"
        : "max-lg:hidden";
const keyName = (id) => app.keys.find((k) => k.siteKey === id)?.name ?? id;
const openMenu = (target) => {
  menu = target;
};

const AHEAD = 10_000;
const ahead = new Map();
const warm = (path) => {
  if (Date.now() - ahead.get(path)?.at < AHEAD) return;
  const entry = { at: Date.now(), answer: api("GET", path) };
  entry.answer.then((res) => {
    if ((!res || res.error) && ahead.get(path) === entry) ahead.delete(path);
  });
  ahead.delete(path);
  ahead.set(path, entry);
  if (ahead.size > 8) ahead.delete(ahead.keys().next().value);
};
const take = (path) => {
  const entry = ahead.get(path);
  ahead.delete(path);
  return entry && Date.now() - entry.at < AHEAD
    ? entry.answer
    : api("GET", path);
};
const pagePath = (params, f = queryFilters) =>
  `/keys/${sk}/events${qs({ ...params, f, q, ...where, lists: withLists, limit: PAGE })}`;

const warmOutcome = (id) => {
  if (id !== outcome && !by && !loading) warm(pagePath(span(), filtersFor(id)));
};

async function fetchPage(params) {
  if (by) return { events: [], next: null, error: "" };
  const res = await take(pagePath(params));
  return {
    events: res.events ?? [],
    next: res.next ?? null,
    error: res.error ?? "",
  };
}

const totalsOnly = $derived(
  overview?.storage === "redis" || overview?.storage === "off",
);

const ruleable = $derived(q || pruned || totalsOnly ? null : asRule(filters));
const makeRule = () => {
  ruleDraft.rule = $state.snapshot(ruleable);
  navigate({ view: "key", siteKey: sk, tab: "protection" });
};

const STEPS = [
  60_000, 300_000, 900_000, 3_600_000, 10_800_000, 21_600_000, 86_400_000,
];

let counted = null;

async function load(slice = null) {
  const my = ++seq;
  custom = slice;
  zoomed = false;
  loading = true;
  forget();
  unpick();
  if (slice) live = false;
  if (view !== "list") loadBoard();
  const length = slice ? slice.to - slice.from : 0;
  const fine = STEPS.find((b) => length / b <= 200) ?? 86_400_000;
  const zoom = length / fine >= 8;
  const path = `/keys/${sk}/analytics${qs({ ...(zoom ? slice : { range }), f: filters, q, ...where })}`;
  const asked = Date.now();
  const known =
    counted?.path === path &&
    counted.outcome !== outcome &&
    asked - counted.at < AHEAD;
  const [res, read] = await Promise.all([
    fetchPage(span()),
    known ? null : api("GET", path),
    loadCatalog(),
  ]);
  if (my !== seq) return;
  const o = known ? overview : read;
  counted = o?.series
    ? { path, outcome, at: known ? counted.at : asked }
    : null;
  const inTable = !!document.activeElement?.closest?.("#evTable, .ev-groups");
  failed = res.error;
  rows = res.events;
  drawn.restart();
  cursor = res.next;
  trail = [{ cursor: null, start: 0 }];
  page = 0;
  before = [];
  expanded = new Set();
  overview = o?.series ? o : null;
  zoomed = zoom && !!overview;
  loading = false;
  const first = !booted;
  booted = true;
  await tick();
  if (inTable && !document.activeElement?.closest?.("#evTable"))
    (mainButtons()[0] ?? document.getElementById("main"))?.focus({
      preventScroll: true,
    });
  if (first || by || !held()) return;
  scrollToTop(document.getElementById("evTable"));
}

const setLive = (on) => {
  live = on;
  if (on && (custom || page)) load();
};

const placeOf = (i) => {
  const at = i > page ? { cursor, start: start + rows.length } : trail[i];
  const edge = Number(at.cursor?.split(".")[0]);
  return {
    at,
    params: at.cursor ? { ...span(), cursor: at.cursor } : span(),
    edge: edge
      ? `/keys/${sk}/events${qs({ from: edge + 1, to: edge + CHALLENGE_TTL, f: ["type:redeem"], keys: where.keys, limit: 200 })}`
      : null,
  };
};

const warmPage = (i) => {
  if (loading || loadingMore || i < 0 || (i > page && !cursor)) return;
  const { params, edge } = placeOf(i);
  warm(pagePath(params));
  if (edge) warm(edge);
};

async function goPage(i) {
  const my = seq;
  if (loadingMore) return false;
  const { at, params, edge } = placeOf(i);
  loadingMore = true;
  const [res, near] = await Promise.all([
    fetchPage(params),
    edge && take(edge),
  ]);
  loadingMore = false;
  if (my !== seq) return false;
  if (res.error) {
    toast(res.error, "error");
    return false;
  }
  forget();
  before = near?.events ?? [];
  if (i > page) trail = [...trail.slice(0, i), at];
  rows = res.events;
  drawn.restart();
  cursor = res.next;
  page = i;
  expanded = new Set();
  scrollToTop(document.getElementById("evTable"));
  return true;
}

let exporting = $state(false);

const EXPORTS = [
  ["csv", "CSV"],
  ["ndjson", "NDJSON"],
  ["sqlite", "SQLite", true],
  ["duckdb", "DuckDB", true],
];

async function exportEvents(format) {
  if (exporting) return;
  exporting = true;
  try {
    const res = await fetch(
      url(
        `server/keys/${sk}/events/export${qs({ ...span(), f: queryFilters, q, ...where, format })}`,
      ),
      { headers: { Authorization: authHeader() } },
    );
    if (res.headers.get("content-type")?.includes("text/html")) {
      toast("Export isn't available on this server", "error");
      return;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      toast(body?.error || "Couldn't export these events", "error");
      return;
    }
    const blob = await res.blob();
    const name =
      /filename="([^"]+)"/.exec(
        res.headers.get("content-disposition") ?? "",
      )?.[1] ?? `cap-events.${format}`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  } catch {
    toast("Couldn't export these events", "error");
  } finally {
    exporting = false;
  }
}

const refresh = () => load(custom);

const search = $derived({
  filters:
    outcome === "all" ? [...filters] : [...filters, `outcome:${outcome}`],
  q,
  tree,
  range,
  by,
  split,
  limit,
  style,
});
const snapshot = () =>
  toView({
    ...search,
    keys: project || !siblings.length ? "all" : "this",
    show: view === "list" ? null : view,
    columns,
  });
const saved = $derived(
  savedViews.siteKey === sk
    ? savedViews.list.find((v) => v.id === viewId)
    : null,
);
const dirty = $derived(!!saved && JSON.stringify(snapshot()) !== baseline);

const queryNow = () => {
  if (saved && !dirty && !custom) return `view=${viewId}`;
  const entries = write({
    ...search,
    slice: custom,
    keys: project ? "all" : null,
    base: saved ? viewId : null,
  });
  return toQuery(
    usual && !project && !entries.length ? [["keys", "this"]] : entries,
  );
};

const PLACE_HOLD = 10 * 60_000;
const PLACES = 12;
const places = new Map();

const remember = () => {
  if (loading || failed || by) return;
  const query = queryNow();
  places.delete(query);
  places.set(query, {
    at: Date.now(),
    rows,
    cursor,
    trail,
    page,
    before,
    expanded,
    overview,
    custom,
    zoomed,
    scroll: document.getElementById("main")?.scrollTop ?? 0,
  });
  if (places.size > PLACES) places.delete(places.keys().next().value);
};

const goBack = async (query) => {
  const place = places.get(query);
  if (!place || by || Date.now() - place.at > PLACE_HOLD) return false;
  seq++;
  counted = null;
  ({ rows, cursor, trail, page, before, expanded, overview, custom, zoomed } =
    place);
  if (custom) live = false;
  forget();
  unpick();
  failed = "";
  loading = false;
  booted = true;
  loadingMore = false;
  if (view !== "list") loadBoard();
  await tick();
  document.getElementById("main")?.scrollTo({ top: place.scroll });
  return true;
};

const visit = (change) => {
  const from = queryNow();
  remember();
  change();
  if (queryNow() === from) return refresh();
  addEntry();
  if (places.has(queryNow())) {
    const back = goBack(queryNow());
    back.then((ok) => (ok ? reread() : refresh()));
    return;
  }
  refresh();
};

const setFilters = (next) =>
  visit(() => {
    filters = [...new Set(next)];
  });

const addFilter = (f) => {
  const { outcome: tab, rest } = seat([f]);
  if (tab !== "all" && !rest.length) {
    visit(() => {
      outcome = tab;
      filters = filters.filter((x) => !x.startsWith("outcome:"));
    });
    return;
  }
  if (filters.includes(f)) return;
  visit(() => {
    if (f.startsWith("outcome:")) outcome = "all";
    filters = [...filters, f];
  });
};

const filterOn = (field, value, neg = false) => {
  const signal = field === "signal";
  const name = signal ? "flag" : field;
  if (
    TOKEN_FIELDS.has(name) &&
    String(value).length <= 180 &&
    (neg || !anyPass(field, value))
  )
    return addFilter(
      `${neg ? "-" : ""}${name}:${signal ? "signal:" : ""}${value}`,
    );
  visit(() => alsoMatch({ field, op: neg ? "neq" : "eq", value }));
};

const setTree = (next) => {
  const at = hoist(next, filters);
  const before = JSON.stringify([pruned, filters]);
  if (JSON.stringify([prune(at.tree), at.filters]) === before) {
    tree = at.tree;
    return tree;
  }
  visit(() => {
    const { outcome: tab, rest } = seat(at.filters);
    if (tab !== "all") outcome = tab;
    filters = rest;
    tree = at.tree;
    if (!tree) advancing = false;
  });
  return at.tree;
};

const resetAll = () => {
  advancing = false;
  visit(() => {
    outcome = "all";
    q = "";
    filters = [];
    tree = null;
  });
};

const setProject = (all) => {
  if (all === project) return;
  usual = all;
  store(SCOPE_KEY, all ? "all" : null);
  const query = project || all ? queryNow() : "keys=this";
  written = query || (all ? "keys=this" : "keys=all");
  setQuery(written);
  visit(() => {
    project = all;
  });
};

const setSplit = (field, look = style) => {
  split = field;
  style = look;
};

const pickSlice = (from, to) =>
  visit(() => {
    custom = { from, to };
    live = false;
  });
const dropSlice = () =>
  visit(() => {
    custom = null;
  });

const savedAs = (v) => {
  const next = fromView(v);
  const { outcome: tab, rest } = seat(next.filters);
  return JSON.stringify(
    toView({
      ...next,
      filters: tab === "all" ? rest : [...rest, `outcome:${tab}`],
      keys: siblings.length && next.keys !== "all" ? "this" : "all",
      show: next.show === "list" ? null : next.show,
    }),
  );
};

const findView = async (id) => {
  if (savedViews.siteKey !== sk || !savedViews.loaded) await loadViews(sk);
  return savedViews.list.find((x) => x.id === id);
};

const keepBase = async (id) => {
  const v = await findView(id);
  if (!v || viewId) return;
  columns = fromView(v).columns;
  viewId = id;
  baseline = savedAs(v);
};

const applyView = (v) => {
  const next = fromView(v);
  const { outcome: tab, rest } = seat(next.filters);
  outcome = tab;
  filters = rest;
  ({ q, tree, range, by, split, limit, style, columns } = next);
  project = siblings.length > 0 && next.keys === "all";
  view = next.show ?? "list";
  if (view === "list") board = { view: null };
  advancing = false;
  viewId = v.id;
  baseline = savedAs(v);
};

async function openView(id) {
  opening = true;
  const v = await findView(id);
  if (v) applyView(v);
  else toast("That preset doesn't exist anymore", "error");
  opening = false;
  load();
}

const pickView = (v) =>
  visit(() => {
    custom = null;
    applyView(v);
  });

const persist = async (list, message) => {
  saving = true;
  const error = await saveViews(sk, list);
  saving = false;
  toast(error ?? message, error ? "error" : "ok");
  return !error;
};

const updateView = async () => {
  const now = snapshot();
  const ok = await persist(
    savedViews.list.map((v) =>
      v.id === viewId ? { id: v.id, name: v.name, ...now } : v,
    ),
    `Updated ${saved.name}`,
  );
  if (ok) baseline = JSON.stringify(now);
};

const closeView = () => {
  viewId = null;
  columns = stored(COLUMNS_KEY)?.split(",") ?? null;
};

const deleteView = async () => {
  const gone = saved;
  const before = savedViews.list;
  saving = true;
  const error = await saveViews(
    sk,
    before.filter((v) => v.id !== gone.id),
  );
  saving = false;
  if (error) {
    toast(error, "error");
    return;
  }
  viewId = null;
  kitToast.success(`Deleted ${gone.name}`, {
    action: {
      label: "Undo",
      run: () =>
        persist(
          savedViews.list.toSpliced(before.indexOf(gone), 0, gone),
          `Restored ${gone.name}`,
        ),
    },
  });
};

$effect(() => {
  if (by) need("Grouped");
  if (splitting) need("SplitChart");
  if (tree || advancing) need("Advanced");
  if (people && chosen.size) need("Selection");
  if (naming) need("SavedView");
  if (menu) need("ValueMenu");
});

$effect(() => {
  if (!people) return;
  const seen = [...new Set(rows.map((e) => e.account).filter(Boolean))];
  untrack(() => seen.length && wantLabels(sk, seen));
});

$effect(() => {
  if (!project) return;
  untrack(async () => {
    const lists = await Promise.all(
      [sk, ...siblings.map((k) => k.siteKey)].map(fetchRules),
    );
    addRuleNames(lists.filter(Array.isArray).flat());
  });
});

onMount(() => {
  if (initial.view) {
    openView(initial.view);
    return;
  }
  load(initial.slice);
  if (initial.base) keepBase(initial.base);
});

const reread = async () => {
  if (loading || custom || page || by) return;
  const my = seq;
  const [res, o] = await Promise.all([
    fetchPage(span()),
    api(
      "GET",
      `/keys/${sk}/analytics${qs({ range, f: filters, q, ...where })}`,
    ),
  ]);
  if (my !== seq || page || res.error) return;
  rows = res.events;
  cursor = res.next;
  forget();
  if (o?.series) overview = o;
};
onMount(() => onNewer(reread));

$effect(() =>
  untrack(() =>
    provideCommands(() => [
      {
        id: "live",
        label: live ? "Pause live updates" : "Follow live events",
        icon: "activity",
        run: () => {
          setLive(!live);
        },
      },
      ...[
        ["map", "Show on map", "globe"],
        ["top", "Show top IPs, devices and networks", "bars"],
        ["hours", "Show by hour", "clock"],
      ].map(([id, label, icon]) => ({
        id,
        label: view === id ? "Show over time" : label,
        icon: view === id ? "bars" : icon,
        run: () => setView(view === id ? "list" : id),
      })),
      {
        id: "dense",
        label: dense ? "Show two lines per event" : "Show one line per event",
        icon: "menu",
        run: () => {
          dense = !dense;
        },
      },
      {
        id: "save",
        label: "Save as preset",
        icon: "plus",
        run: () => {
          naming = true;
        },
      },
      ...(siblings.length
        ? [
            {
              id: "scope",
              label: project ? "Show only this key" : "Show the whole project",
              icon: "folder",
              run: () => setProject(!project),
            },
          ]
        : []),
      {
        id: "export",
        label: "Export these events as CSV",
        icon: "list",
        run: () => exportEvents("csv"),
      },
      { id: "reset", label: "Clear filters", icon: "x", run: resetAll },
    ]),
  ),
);

$effect(() => {
  const query = app.route.query ?? "";
  untrack(() => {
    if (query === written) return;
    written = query;
    const next = read(query);
    if (next.view) {
      openView(next.view);
      return;
    }
    const { outcome: tab, rest } = seat(next.filters);
    outcome = tab;
    filters = rest;
    ({ q, tree, range, by, split, limit, style } = next);
    if (next.show) view = next.show;
    project =
      siblings.length > 0 &&
      (next.keys ? next.keys === "all" : usual && !query);
    if (next.base !== viewId) {
      closeView();
      if (next.base) keepBase(next.base);
    }
    advancing = false;
    goBack(query).then((ok) => ok || load(next.slice));
  });
});

$effect(() => {
  if (opening) return;
  const query = queryNow();
  untrack(() => {
    written = query;
    setQuery(query);
  });
});

const tallyKey = (e) =>
  e.outcome === "block"
    ? "blocked"
    : e.outcome === "challenge"
      ? "challenged"
      : e.outcome === "limit"
        ? "limited"
        : e.outcome === "pass"
          ? {
              challenge: "challenges",
              redeem: "solved",
              siteverify: "verified",
            }[e.type]
          : e.type === "redeem" && e.outcome === "fail"
            ? "failed"
            : null;

function absorb(list) {
  if (outcome !== "all" || custom || !overview?.series?.length) return;
  const { bucket } = overview.range;
  const series = overview.series.map((b) => ({ ...b }));
  const sum = { ...overview.summary };
  for (const e of list) {
    while (e.ts >= series.at(-1).b + bucket) {
      const b = series.at(-1).b + bucket;
      series.push({
        b,
        challenges: 0,
        solved: 0,
        failed: 0,
        blocked: 0,
        limited: 0,
        verified: 0,
        flagged: 0,
        passed: 0,
        rejected: 0,
      });
      series.shift();
    }
    const at = series.findLast((b) => b.b <= e.ts);
    if (!at) continue;
    const key = tallyKey(e);
    if (key) {
      at[key] = (at[key] ?? 0) + 1;
      sum[key] = (sum[key] ?? 0) + 1;
    }
    const side = { pass: "passed", fail: "rejected" }[e.outcome];
    if (side) {
      if (at[side] != null) at[side]++;
      if (sum[side] != null) sum[side]++;
    }
    if (isFlagged(e)) {
      at.flagged++;
      sum.flagged = (sum.flagged ?? 0) + 1;
    }
    sum.total = (sum.total ?? 0) + 1;
  }
  overview = { ...overview, series, summary: sum };
}

let synced = 0;
async function resync() {
  if (Date.now() - synced < 15_000) return;
  synced = Date.now();
  beat++;
  if (view !== "list") loadBoard(true);
  const my = seq;
  const o = await api(
    "GET",
    `/keys/${sk}/analytics${qs({ range, f: filters, q, ...where })}`,
  );
  if (my === seq && o?.series) overview = o;
}

$effect(() => {
  if (!live) return;
  let off = false;
  let busy = false;
  let again = false;
  let last = 0;
  let wait = 0;
  let started = Date.now();
  const pull = async () => {
    if (off || custom || loading || page) return;
    if (document.hidden || busy || wait) {
      again = true;
      return;
    }
    const left = last + PULL_GAP - Date.now();
    if (left > 0) {
      wait = setTimeout(() => {
        wait = 0;
        pull();
      }, left);
      return;
    }
    if (by) {
      resync();
      return;
    }
    busy = true;
    again = false;
    last = Date.now();
    const my = seq;
    const newest =
      coming.at(-1)?.e.ts ??
      pending[0]?.ts ??
      rows[0]?.ts ??
      Date.now() - 60_000;
    const res = await api(
      "GET",
      `/keys/${sk}/events${qs({ from: newest, to: Date.now() + 60_000, f: queryFilters, q, ...where, lists: withLists, limit: 100 })}`,
    );
    busy = false;
    if (off) return;
    if (my === seq && !page) {
      const known = new Set(
        [...coming.map(({ e }) => e), ...pending, ...rows].map((r) => r.id),
      );
      const list = (res?.events ?? []).filter((e) => !known.has(e.id));
      const cut = !!res?.next && !res.events.some((e) => known.has(e.id));
      if (list.length) {
        if (pending.length || reading()) {
          const next = cut ? list : [...list, ...pending];
          gapped ||= cut || next.length > 500;
          pending = next.slice(0, 500);
        } else if (cut) {
          forget();
          admit(list, cut);
        } else queue(list);
        absorb(list);
        if (cut || outcome !== "all" || view !== "list" || splitting) resync();
        beats.push([Date.now(), list.length]);
      }
    }
    if (again) pull();
  };
  const visible = () => {
    if (document.hidden) return;
    beats = [];
    started = Date.now();
    rate = null;
    if (again) pull();
  };
  const scrolled = () => {
    if (pending.length && !reading()) flush();
  };
  document.addEventListener("visibilitychange", visible);
  document.addEventListener("scroll", scrolled, {
    capture: true,
    passive: true,
  });
  const stop = liveEvents(sk, pull, project);
  beats = [];
  const tally = setInterval(() => {
    if (document.hidden) return;
    const now = Date.now();
    beats = beats.filter(([t]) => now - t < 15_000);
    const span = Math.min(15_000, now - started);
    rate =
      span < 4000 ? null : beats.reduce((a, [, c]) => a + c, 0) / (span / 1000);
  }, 2000);
  return () => {
    off = true;
    clearInterval(tally);
    clearTimeout(wait);
    clearTimeout(releasing);
    rate = null;
    stop();
    untrack(flush);
    document.removeEventListener("visibilitychange", visible);
    document.removeEventListener("scroll", scrolled, { capture: true });
  };
});

let shown = false;
let leaving = false;

const mainButtons = (groups) => [
  ...document.querySelectorAll(
    groups ? "#evTable tr:not(.ev-child) .ev-main" : "#evTable .ev-main",
  ),
];

async function land(i) {
  await tick();
  const list = mainButtons(drawerOpen);
  const b = list.at(i);
  if (!b) return;
  b.closest("tr").scrollIntoView({ block: "nearest" });
  if (drawerOpen) {
    openDrawer(b.dataset.id);
  } else b.focus({ preventScroll: true });
}

let nearing;

async function step(d) {
  const list = mainButtons(drawerOpen);
  if (!list.length) return;
  let at = drawerOpen
    ? list.findIndex((b) => b.dataset.id === drawerId)
    : list.indexOf(document.activeElement);
  if (at === -1 && !drawerOpen) {
    const top =
      document.getElementById("evTable")?.getBoundingClientRect().top ?? 0;
    const seen = list.findIndex(
      (b) => b.getBoundingClientRect().top > Math.max(top, 160),
    );
    return land(Math.max(0, seen));
  }
  if (at === -1) return land(0);
  at += d;
  if (at === list.length - 3) warmPage(page + 1);
  if (at >= list.length) {
    if (!cursor || loadingMore) return;
    if (await goPage(page + 1)) land(0);
    return;
  }
  if (at < 0) {
    if (!page || loadingMore) return;
    if (await goPage(page - 1)) land(-1);
    return;
  }
  land(at);
  clearTimeout(nearing);
  const id = list[drawerOpen ? at + d : at]?.dataset.id;
  const g = solves.find((x) => x.events.some((y) => y.id === id));
  if (g) nearing = setTimeout(readyEvent, 150, g.main.site_key, id);
}

const keys = (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (loading || listing) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  const k = e.key;
  if (k === "/" && !drawerOpen && !e.target.closest?.("[role=dialog]")) {
    e.preventDefault();
    document.getElementById("evSearch")?.focus();
    return;
  }
  if (by) {
    if (k !== "Escape" || !custom || e.target.closest?.("[role=menu]")) return;
    e.preventDefault();
    dropSlice();
    return;
  }
  const arrow =
    drawerOpen &&
    (k === "ArrowDown" || k === "ArrowUp") &&
    !document.querySelector(
      "[role=menu][data-state=open], [role=alertdialog][data-state=open]",
    );
  if (k === "j" || k === "k" || arrow) {
    e.preventDefault();
    step(k === "j" || k === "ArrowDown" ? 1 : -1);
    return;
  }
  if (drawerOpen || e.target.closest?.("[role=dialog]")) return;
  if (k === "Escape" && chosen.size) {
    e.preventDefault();
    unpick();
    return;
  }
  if (k === "Escape" && custom) {
    e.preventDefault();
    dropSlice();
    return;
  }
  const row = document.activeElement?.closest?.("#evTable tr");
  const id =
    row?.querySelector(".ev-pick") && row.querySelector(".ev-main")?.dataset.id;
  if ((k === "f" || k === "F") && id) {
    const ip = clientOf(id).ip ?? rows.find((r) => r.id === id)?.ip;
    if (!ip) return;
    e.preventDefault();
    addFilter(`${k === "F" ? "-" : ""}ip:${ip}`);
    return;
  }
  if ((k === "x" || k === "X") && id) {
    e.preventDefault();
    shifted = e.shiftKey;
    choose(id, !picked(id));
    return;
  }
  const group = row?.dataset.group;
  if (!group || !["h", "l", "ArrowLeft", "ArrowRight"].includes(k)) return;
  const want = k === "l" || k === "ArrowRight";
  if (expanded.has(group) === want) return;
  e.preventDefault();
  unfold(group, want, true);
};

$effect(() => {
  if (drawerOpen) {
    shown = true;
    return;
  }
  if (!shown) return;
  shown = false;
  if (leaving) {
    leaving = false;
    return;
  }
  const id = untrack(() => drawerId);
  release();
  setTimeout(() => {
    if (document.activeElement?.closest?.("input, textarea")) return;
    const b = mainButtons(true).find((x) => x.dataset.id === id);
    b?.focus({ preventScroll: true });
    b?.closest("tr").scrollIntoView({ block: "nearest" });
  }, 60);
});

const openReference = async (id) => {
  const found = await api(
    "GET",
    `/keys/${sk}/events/${encodeURIComponent(id)}${qs({ keys: where.keys })}`,
  );
  if (q.toLowerCase() !== id) return;
  if (found?.event) {
    q = "";
    openDrawer(found.event.id, null, found.event.site_key);
  } else refresh();
};

function openDrawer(id, found, from) {
  const g = found ?? solves.find((x) => x.events.some((y) => y.id === id));
  drawerKey = g?.main.site_key ?? from ?? drawerKey;
  drawerGroup = g ?? null;
  drawerId = g?.events.length > 1 ? g.main.id : id;
  drawerStep = id;
  drawerOpen = true;
}

const drawerAt = $derived(
  solves.findIndex((g) => g.events.some((x) => x.id === drawerId)),
);

const rowClick = (id) => (node) => {
  const handler = (ev) => {
    if (ev.target.closest("button, a") || getSelection()?.toString()) return;
    openDrawer(id);
  };
  node.addEventListener("click", handler);
  return () => node.removeEventListener("click", handler);
};

const outcomeIntent = (id) => (node) => {
  const tab = node.closest("button");
  let resting;
  const near = () => {
    clearTimeout(resting);
    resting = setTimeout(warmOutcome, 60, id);
  };
  const away = () => clearTimeout(resting);
  tab.addEventListener("pointerenter", near);
  tab.addEventListener("pointerleave", away);
  tab.addEventListener("focus", near);
  tab.addEventListener("blur", away);
  return () => {
    away();
    tab.removeEventListener("pointerenter", near);
    tab.removeEventListener("pointerleave", away);
    tab.removeEventListener("focus", near);
    tab.removeEventListener("blur", away);
  };
};
</script>

{#snippet ring(score, d)}
  {@const tone = d === "block" || (d !== "flagged" && score >= 70) ? "text-destructive" : "text-warning-ink"}
  <span class="relative inline-flex size-7 items-center justify-center {score < 40 ? 'text-muted-foreground' : ''}" title="Risk {score} of 100">
    {#if score >= 40}<svg viewBox="0 0 28 28" class="absolute inset-0 -rotate-90" aria-hidden="true">
      <circle cx="14" cy="14" r="12" fill="none" stroke="var(--border)" stroke-width="2.5" />
      <circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" pathLength="100" stroke-dasharray="{Math.max(score, 1)} 100" class={tone} />
    </svg>{/if}
    <span class="relative tabular-nums {score < 40 ? '' : 'text-[10px] font-medium'}">{score}</span>
  </span>
{/snippet}

{#snippet steps(g)}
  {@const r = g.events.find((x) => x.type === "redeem")}
  {@const note = r?.outcome === "pass" && r.solve_ms ? `Solved in ${latency(r.solve_ms)}` : ""}
  {#if note}<span class="ev-sub truncate text-xs text-muted-foreground max-lg:hidden" title={note}>{note}</span>{/if}
{/snippet}

{#snippet line(e, g, open)}
  {@const selected = drawerOpen && drawerId === e.id}
  {@const d = e.type === "gate" ? (e.action === "maze" ? "maze" : e.outcome === "challenge" ? "gated" : e.outcome) : g.timedOut ? "timeout" : g.events.every(issued) ? "issued" : g.decision}
  {@const decision = DECISIONS[d] ?? [d, "text-foreground"]}
  {@const account = accountOf(e, g)}
  {@const kind = g.timedOut ? ["Challenge expired", "clock", "bg-muted text-faint-foreground"] : e.outcome === "block" && e.type !== "account" ? [STEP_NAMES[e.type] ?? "Request", "ban", "bg-destructive/12 text-destructive"] : e.outcome === "limit" ? [STEP_NAMES[e.type] ?? "Request", "hourglass", "bg-violet/12 text-violet"] : failedKind(e) ?? (account ? accountKind(account) : null) ?? (KINDS[e.type] ?? [e.type, "events", "bg-muted text-muted-foreground"])}
  {@const score = e.score == null ? null : Math.round(e.score * 100)}
  {@const who = g.client}
  {@const flag = flagUrl(who.country)}
  {@const bot = e.type === "redeem" ? namedBotId(e.flags, e.outcome) : null}
  {@const note = g.timedOut || (bot && !e.rule) ? "" : withoutVerb(decisionNote(g.events.find((x) => x.outcome !== "pass" && x.outcome === g.decision) ?? e), d)}
  {@const about = e.rule ? ["rule", e.rule] : [e.agent && "agent", e.agent]}
  {@const agent = !e.rule && !bot && e.agent}
  {@const title = g.events.length > 1 && !g.timedOut ? g.title : kind[0]}
  {@const lead = bot ? botName(bot) : account ? title : note || title}
  {@const plain = lead === title && !(account && failedReport(account)) && ["pass", "issued", "timeout"].includes(d)}
  {@const icon = d === "flagged" ? [kind[1], "bg-warning/12 text-warning-ink"] : kind.slice(1)}
  <TableRow
    data-clickable
    data-state={selected ? "selected" : undefined}
    data-key={e.id}
    data-group={g.events.length > 1 ? g.id : undefined}
    class="ev-row cursor-pointer {open ? 'ev-open' : ''} {picked(e.id) ? 'ev-chosen' : ''} {g.timedOut ? 'ev-faded' : ''}"
    {@attach rowClick(e.id)}
{@attach readyOnRest(e.site_key, e.id)}
    {@attach flash(g.events)}
  >
    <TableCell class="w-px pe-0! ps-4! md:ps-5!">
        <span
          class="ev-pick flex items-center"
          role="presentation"
          onclickcapture={(ev) => {
            shifted = ev.shiftKey;
          }}
        >
          <Checkbox
            checked={picked(e.id)}
            label="Select this event"
            onchange={(v) => choose(e.id, v)}
          />
        </span>
    </TableCell>
    {#each shownColumns as col (col)}
    {#if col === "time"}
    <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums max-lg:hidden" title={fullFmt.format(new Date(e.ts))}>
      <span class="flex items-center gap-1.5">
        {#if g.events.length > 1}
          <button
            type="button"
            class="-ms-1.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
            aria-expanded={open}
            aria-label="{open ? 'Hide' : 'Show'} the {g.events.length} events in this solve"
            onclick={(ev) => unfold(g.id, !open, !ev.detail)}
          >
            <Icon name="right" size={12} class="chevron {open ? 'rotate-90' : ''}" />
          </button>
        {:else}
          <span class="-ms-1.5 size-6 shrink-0" aria-hidden="true"></span>
        {/if}
        {clock.format(new Date(g.ts))}
      </span>
    </TableCell>
    {:else if col === "policy"}
    <TableCell class="whitespace-nowrap max-lg:hidden">
        <span class="block {d === 'pass' || d === 'issued' ? 'text-muted-foreground' : decision[1]}">{decision[0]}</span>
    </TableCell>
    {:else if col === "scores"}
    <TableCell class="py-1! max-lg:hidden">{#if score != null}{@render ring(score, d)}{:else}<span class="inline-flex w-7 justify-center text-faint-foreground" title="Not scored"><span aria-hidden="true">–</span><span class="sr-only">Not scored</span></span>{/if}</TableCell>
    {:else if col === "event"}
    <TableCell class="w-full max-w-0 max-lg:ps-3! max-lg:min-w-0 min-w-44 xl:min-w-52">
      <button
        type="button"
        class="ev-main flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-sm text-left outline-none"
        data-id={e.id}
        onclick={() => openDrawer(e.id)}
      >
        <span class="relative flex size-7 shrink-0 items-center justify-center rounded-md {bot ? '' : plain ? 'text-faint-foreground' : agent ? 'bg-muted' : icon[1]}" aria-hidden="true">
          {#if bot}<Creature id={bot} size={28} />{:else if agent && !plain}<AgentIcon id={agent} />{:else}<Icon name={icon[0]} size={14} stroke={2.25} />{/if}
          {#if g.events.length > 1}<span class="ev-stem {plain ? 'plain' : ''} {open ? 'on' : ''}"></span>{/if}
        </span>
        <span class="flex min-w-0 flex-col">
          <span class="line-clamp-3 leading-[15.5px] lg:line-clamp-2 wrap-anywhere whitespace-normal {plain ? 'text-muted-foreground' : ''}">
            {#if lead !== title}<span class="me-1 text-muted-foreground">{title}</span>{/if}
            <span class={note && lead !== note ? "me-1" : ""} {@attach entityHover(...(bot ? ["bot", bot] : lead === note ? about : []), { siteKey: e.site_key })}>{lead}</span>
            {#if note && lead !== note}<span class="text-muted-foreground" {@attach entityHover(...about, { siteKey: e.site_key })}>{note}</span>{/if}
          </span>
          {#if g.events.length > 1}
            {@render steps(g)}
          {:else}
            {@const sub = lead === title || e.type !== "siteverify" ? kindNote(e) : ""}
            {#if sub}<span class="ev-sub truncate text-xs text-muted-foreground max-lg:hidden" title={sub}>{sub}</span>{/if}
          {/if}
          <span class="truncate text-xs lg:hidden"><span class={plain ? "text-muted-foreground" : decision[1]}>{decision[0]}</span><span class="text-muted-foreground">, {clock.format(new Date(g.ts))}{project ? `, ${keyName(e.site_key)}` : ""}</span></span>
        </span>
        {#if who.ip && who.type !== "siteverify"}
          <span class="ms-auto flex min-w-0 shrink-0 items-center gap-1.5 ps-2 text-xs text-muted-foreground lg:hidden">
            {#if flag}
              <img src={flag} alt={countryName(who.country)} class="h-2.5 w-3.5 shrink-0 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="14" height="10" />
            {/if}
            <span class="max-w-32 truncate font-mono max-[374px]:hidden">{who.ip}</span>
          </span>
        {/if}
      </button>
    </TableCell>
    {:else if col === "visitor"}
    <TableCell class="whitespace-nowrap max-lg:hidden">
      {#if who.ip && who.type !== "siteverify"}
        <span class="flex w-42 flex-col">
          {#snippet ipButton()}
            <Value plain={people} {@attach entityHover(people && "ip", who.ip, { siteKey: who.site_key, known: { country: who.country, city: who.city, asn: who.asn, org: who.asn_org } })} field="ip" value={who.ip} text={who.ip} onfilter={filterOn} onmore={openMenu} class="self-start font-mono text-xs {who.ip.length > 20 ? 'w-[20ch] shrink-0 leading-[15.5px] text-balance break-all whitespace-normal!' : ''}" />
          {/snippet}
          <span class="flex min-w-0 items-center gap-1.5">
            {#if flag}
              <img
                src={flag}
                alt={countryName(who.country)}
                title={countryName(who.country)}
                class="h-2.5 w-3.5 shrink-0 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                width="14"
                height="10"
              />
            {/if}
            {@render ipButton()}
          </span>
          {#if who.browser}<span class="ev-sub truncate text-xs text-muted-foreground {flag ? 'ps-5' : ''}">{who.browser}{who.os ? ` on ${who.os}` : ""}</span>{/if}
        </span>
      {:else}
        <span class="text-muted-foreground">{who.type === "siteverify" ? "Your server" : "No IP"}</span>
      {/if}
    </TableCell>
    {:else if col === "location"}
    <TableCell class="whitespace-nowrap {seen(col)}">
      {@const network = who.asn_org || (who.asn ? `AS${who.asn}` : "")}
      <div class={asnSize[0]}>
      {#if network || who.country}
        <span class="flex items-center gap-2.5">
          {#if who.asn}
            <span class="flex shrink-0" {@attach entityHover(people && "network", who.asn, { siteKey: who.site_key, known: { org: who.asn_org, country: who.country } })}><NetworkLogo asn={who.asn} size={22} /></span>
          {:else if hasNetworkSource()}
            <span class="w-[22px] shrink-0"></span>
          {/if}
          <span class="ev-place flex min-w-0 flex-col">
            {#if network}
              <Value plain={people && !!who.asn} {@attach entityHover(people && "network", who.asn, { siteKey: who.site_key, known: { org: who.asn_org, country: who.country } })} field={who.asn_org ? "asn_org" : "asn"} value={who.asn_org || who.asn} text={network} onfilter={filterOn} onmore={openMenu} class="max-w-44 self-start" />
            {/if}
            {#if who.country}
              <Value field="country" value={who.country} text={countryName(who.country)} onfilter={filterOn} onmore={openMenu} class="max-w-32 {network ? 'shrink-0 text-xs text-muted-foreground' : ''} {network ? asnSize[1] : ''}" />
            {/if}
          </span>
        </span>
      {:else}
        <span class="text-faint-foreground">Unknown</span>
      {/if}
      </div>
    </TableCell>
    {:else}
    <TableCell class="whitespace-nowrap {seen(col)}">
      <Cell id={col} event={e} account={col === "user" ? (account?.account ?? g.events.find((x) => x.account)?.account) : null} onfilter={filterOn} onmore={openMenu} />
    </TableCell>
    {/if}
    {/each}
  </TableRow>
{/snippet}

{#snippet boardChart(d)}
  {#if !d}
    <div class="h-38"></div>
  {:else if d.failed}
    <LoadError class="py-0" message="Couldn't load the chart." onretry={() => loadBoard()} />
  {:else if shownView === "top" && TOP_DIMS.some(([dim]) => d[dim]?.length)}
    <TopView data={d} limit={5} onpick={pickTop} />
  {:else if shownView === "hours" && d.hours?.length}
    <HourGrid
      hours={d.hours}
      color={TABS[board.outcome]?.[1]}
      onpick={(from, to) => {
        setView("list");
        pickSlice(from, to);
      }}
    />
  {:else if shownView === "map" && d.country?.length}
    <div class="grid items-center gap-x-8 gap-y-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <WorldMap
        values={Object.fromEntries(d.country.map((r) => [r.value, r.n]))}
        describe={(code) => {
          const r = d.country.find((x) => x.value === code);
          return r ? `${n(r.n)} ${r.n === 1 ? "event" : "events"}` : "";
        }}
        onpick={(code) => pickTop([`country:${code}`])}
        points={(d.city ?? []).map((r) => ({ name: r.value, country: r.label, lat: r.lat, lon: r.lon, n: r.n }))}
        onpoint={({ name, country }) => pickTop([`city:${name}`, ...(country ? [`country:${country}`] : [])])}
      />
      <TopView data={d} dims={MAP_DIMS} limit={10} onpick={pickTop} />
    </div>
  {:else}
    <p class="grid h-38 place-items-center px-4 text-center text-sm text-muted-foreground">{shownView === "map" ? "None of these events has a country." : `Nothing in ${board.rangeText} matches.`}</p>
  {/if}
{/snippet}

{#snippet chartControls()}
  <Menu width="w-44">
    {#snippet trigger(props)}
      <Button {...props} variant="ghost" size="sm" class="gap-1.5 pe-1.5">
        {by ? `By ${lowerLabel(GROUPS[by].one)}` : "Group by"}
        <Icon name="down" size={13} class="text-muted-foreground" />
      </Button>
    {/snippet}
    <DropdownMenuRadioGroup bind:value={() => by ?? "event", (v) => setGroup(v === "event" ? null : v)}>
      <DropdownMenuRadioItem value="event">Nothing</DropdownMenuRadioItem>
      <MenuSeparator />
      {#each groupings as id (id)}
        <DropdownMenuRadioItem value={id} disabled={totalsOnly} onpointerenter={() => warmGroup(id)} onfocus={() => warmGroup(id)}>{GROUPS[id].one}</DropdownMenuRadioItem>
      {/each}
    </DropdownMenuRadioGroup>
  </Menu>
  <Menu width="w-64">
    {#snippet trigger(props)}
      <Button {...props} variant="ghost" size="sm" class="gap-1.5 pe-1.5" onpointerenter={warmMenu} onfocus={warmMenu} title={saved && dirty ? `${saved.name}, changed since you saved it` : undefined}>
        <span class="max-w-36 truncate max-sm:max-w-20">{saved?.name ?? "View"}</span>
        {#if dirty || (!saved && (splitting || kindShown !== "all"))}<span class="text-muted-foreground">edited</span>{/if}
        <Icon name="down" size={13} class="text-muted-foreground" />
      </Button>
    {/snippet}
    <DropdownMenuRadioGroup bind:value={() => view, setView}>
      {#each Object.entries(VIEWS) as [id, label] (id)}
        <DropdownMenuRadioItem value={id} onpointerenter={() => warmView(id)} onfocus={() => warmView(id)}>{label}</DropdownMenuRadioItem>
      {/each}
    </DropdownMenuRadioGroup>
    <MenuSeparator />
    {#if view === "list"}
      <MenuSub label={split ? `Split chart by ${lowerLabel(FIELD_LABELS[split] ?? split)}` : "Split chart by"} width="w-52">
        <DropdownMenuRadioGroup bind:value={() => split || "none", (v) => setSplit(v === "none" ? "" : v)}>
          {#each splits as id (id)}
            <DropdownMenuRadioItem value={id}>{FIELD_LABELS[id] ?? id}</DropdownMenuRadioItem>
          {/each}
          <DropdownMenuRadioItem value="none">Nothing</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <MenuSeparator />
        <DropdownMenuRadioGroup bind:value={() => style, (v) => setSplit(split, v)}>
          {#each Object.entries(STYLE_LABELS) as [id, label] (id)}
            <DropdownMenuRadioItem value={id}>{label}</DropdownMenuRadioItem>
          {/each}
        </DropdownMenuRadioGroup>
      </MenuSub>
    {/if}
    {#if people}
      <MenuSub label="Show {lowerLabel(SHOWN[kindShown])}" width="w-44">
        <DropdownMenuRadioGroup bind:value={() => kindShown, showKind}>
          {#each Object.entries(SHOWN) as [id, label] (id)}
            <DropdownMenuRadioItem value={id}>{label}</DropdownMenuRadioItem>
          {/each}
        </DropdownMenuRadioGroup>
      </MenuSub>
    {/if}
    {#if !totalsOnly}
      <MenuSub label="Presets" width="w-56">
        {#if savedViews.siteKey === sk && savedViews.list.length}
          {#each savedViews.list as v (v.id)}
            <MenuItem icon={v.id === viewId ? "check" : undefined} inset onselect={() => pickView(v)}><span class="block truncate">{v.name}</span></MenuItem>
          {/each}
          <MenuSeparator />
        {/if}
        {#if saved && dirty}
          <MenuItem needs="rules" icon="save" disabled={saving} onselect={updateView}>Save changes</MenuItem>
          <MenuItem icon="undo" onselect={() => pickView(saved)}>Undo changes</MenuItem>
        {/if}
        <MenuItem needs="rules" icon="plus" disabled={saving} onselect={() => (naming = true)}>Save as {saved ? "new preset" : "preset"}</MenuItem>
        {#if saved}
          <MenuItem icon="x" onselect={closeView}>Close preset</MenuItem>
          <MenuItem needs="rules" icon="trash" danger disabled={saving} onselect={deleteView}>Delete preset</MenuItem>
        {/if}
      </MenuSub>
    {/if}
    {#if !by}
      <div class="max-lg:hidden">
        <MenuSub label="Columns" width="w-48">
          {#each possible.filter((id) => id !== "time" && id !== "event") as id (id)}
            <DropdownMenuCheckboxItem bind:checked={() => shownColumns.includes(id), (v) => toggleColumn(id, v)} closeOnSelect={false}>{columnLabel(id)}</DropdownMenuCheckboxItem>
          {/each}
          <MenuSeparator />
          <DropdownMenuCheckboxItem bind:checked={dense} closeOnSelect={false}>Compact rows</DropdownMenuCheckboxItem>
        </MenuSub>
      </div>
    {/if}
    {#if !totalsOnly}
      <MenuSeparator />
      <MenuSub label="Export" width="w-36">
        {#each EXPORTS.filter(([, , file]) => !file || overview?.storage !== "d1") as [format, name] (format)}
          <MenuItem disabled={exporting} onselect={() => exportEvents(format)}>{name}</MenuItem>
        {/each}
      </MenuSub>
    {/if}
  </Menu>
{/snippet}

<svelte:window onkeydown={keys} />

{#snippet scopeSwitch()}
  <Segmented
    label="Events from"
    options={[["this", "This key"], ["all", "Project"]]}
    value={project ? "all" : "this"}
    onchange={(id) => setProject(id === "all")}
  />
{/snippet}

<PageHeader title="Events">
  {#snippet nav()}<span class="flex self-stretch max-md:hidden"><PageTabs items={EVENT_VIEWS} label="Events" /></span>{/snippet}
  {#snippet actions()}
  {#if !fresh}
  <div class="flex items-center gap-1" role="group" aria-label="Live updates and time range">
      <Toggle size="lg" class="rounded-[calc(var(--radius)-4px)]" bind:pressed={() => live, setLive} title={live ? "Stop following new events" : "Show new events as they come in"}>
        <span class="size-2 shrink-0 rounded-full {live ? 'bg-success' : 'bg-faint-foreground'}"></span>
        Live
        {#if live && rate != null}
          <span class="min-w-11 text-start text-muted-foreground tabular-nums max-sm:hidden" title="Events per second over the last 15 seconds">{rateText(rate)}/s</span>
        {/if}
      </Toggle>
      <RangePicker
        value={range}
        ranges={RANGES}
        {custom}
        onchange={(id) =>
          visit(() => {
            range = id;
            custom = null;
          })}
        oncustom={(c) => pickSlice(c.from, c.to)}
      />
    </div>
  {/if}
  {/snippet}
</PageHeader>
<div class="flex items-center border-b border-border px-2 md:hidden">
  <div class="min-w-0 flex-1 overflow-x-auto"><PageTabs items={EVENT_VIEWS} label="Events" compact /></div>
  {#if siblings.length}<span class="shrink-0 px-2">{@render scopeSwitch()}</span>{/if}
</div>

{#if fresh}
  <div class="grid min-h-[60vh] place-items-center px-4 md:px-5">
    <Empty title="No events yet">
      Events show up here as soon as the widget on your site asks for a challenge.
      {#snippet action()}<Button size="sm" onclick={() => navigate({ view: "key", siteKey: sk, tab: "activity" })}>Finish setup</Button>{/snippet}
    </Empty>
  </div>
{:else}
<div id="evSticky" class="sticky top-12 z-10 bg-background md:top-0 md:-mt-11 md:pt-11">
{#if pending.length && !by}
  <div class="pointer-events-none absolute inset-x-0 top-full flex justify-center pt-3">
    <button
      type="button"
      id="evNew"
      transition:rise
      class="pointer-events-auto flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground ps-2.5 pe-3 text-sm font-medium text-background tabular-nums shadow-overlay outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      onclick={() => {
        flush();
        scrollToTop(document.getElementById("evTable"));
      }}
    >
      <Icon name="up" size={13} stroke={2.25} />
      <span class="flex gap-1">{pending.length >= 500 ? "500+" : n(pending.length)} new {pending.length === 1 ? "event" : "events"}</span>
    </button>
  </div>
{/if}
{#snippet moreFilters()}
  <parts.Advanced
    siteKey={sk}
    {tree}
    start={advancing}
    scope={{ ...span(), f: queryFilters, q, ...where }}
    onchange={setTree}
    onclose={() => (advancing = false)}
  />
{/snippet}

<div class="flex items-start gap-2 px-4 pt-4 pb-2 md:px-5">
  <div class="min-w-0 flex-1">
    <label for="evSearch" class="sr-only">Search events</label>
    <SearchBar
      {filters}
      query={q}
      suggest={suggestValues}
      storeKey={sk}
      searching={loading || loadingMore}
      advanced={parts.Advanced && (tree || advancing) ? moreFilters : undefined}
      onwarm={() => {
        need("Advanced");
        ask("GET", `/keys/${sk}/explore/schema`);
      }}
      onadvanced={() => (advancing = true)}
      findUsers={people ? findUsers : undefined}
      onclear={() => {
        advancing = false;
        visit(() => {
          q = "";
          filters = [];
          tree = null;
        });
      }}
      onreplace={(next, v) =>
        visit(() => {
          q = v;
          filters = [...next];
        })}
      onadd={addFilter}
      onremove={(f) => setFilters(filters.filter((x) => x !== f))}
      ontoggle={(f) => {
        const neg = f.startsWith("-");
        setFilters(filters.map((x) => (x === f ? (neg ? f.slice(1) : `-${f}`) : x)));
      }}
      onquery={(v) => {
        if (v === q) return;
        q = v;
        if (isEventId(v)) openReference(v.toLowerCase());
        else refresh();
      }}
    />
  </div>
  {#if siblings.length}<span class="shrink-0 max-md:hidden">{@render scopeSwitch()}</span>{/if}
</div>

{#snippet outcomeTab({ id })}
  {@const [label, color] = TABS[id]}
  <span class="flex items-center gap-1.5" {@attach outcomeIntent(id)}>
    {#if color}<span class="size-2 shrink-0 rounded-[2px]" style:background={swatchFill(color)} aria-hidden="true"></span>{/if}
    {label}
    <span class="font-normal text-muted-foreground tabular-nums {counts ? '' : 'invisible'} {id === outcome || id === tabs[0] ? '' : '@max-[45rem]:hidden'}">{counts ? short(counts[id]) : "0.00M"}</span>
  </span>
{/snippet}

<Tabs
  class="ps-1.5 pe-4 md:ps-2.5 md:pe-5 xl:ps-2 {overview || failed ? '' : 'invisible'}"
  label="Outcome"
  bind:value={
    () => outcome,
    (id) =>
      visit(() => {
        outcome = id;
      })
  }
  items={tabs.map((id) => ({ id, label: outcomeTab }))}
>
  {#snippet aside()}
    {#if custom}
      <Button variant="ghost" size="sm" class="gap-1.5" title="Back to {rangeInfo.long}" onclick={dropSlice}>
        <Icon name="left" size={13} />
        <span class="max-[88rem]:sr-only">Back to {rangeInfo.long}</span>
      </Button>
    {/if}
    {#if summary && ruleable}
      <Button needs="rules" variant="ghost" size="sm" class="gap-1.5" title="Make a rule from this" onclick={makeRule}>
        <Icon name="rules" size={14} />
        <span class={custom ? "max-2xl:sr-only" : "max-[88rem]:sr-only"}>Make a rule from this</span>
      </Button>
    {/if}
    <span class="flex items-center gap-1 max-lg:hidden">{@render chartControls()}</span>
  {/snippet}
</Tabs>
</div>

<div class="px-4 pt-5 pb-4 md:px-5 {failed ? 'hidden' : ''}">
  {#if !overview && !loading && !failed}
    <LoadError class="py-0" message="Couldn't load the chart." onretry={refresh} />
  {:else}
  <div class="pb-4 lg:hidden"><span class="flex items-center justify-between gap-2">{@render chartControls()}</span></div>
  <div class="min-h-38">
    {#if shownView !== "list"}
      {@render boardChart(board.data)}
    {:else if splitting}
      {#if parts.SplitChart}
        <parts.SplitChart
          siteKey={sk}
          tree={whole}
          range={slot}
          field={split}
          {limit}
          {style}
          {beat}
          onpick={pickSlice}
          onfilter={filterOn}
        />
      {/if}
    {:else if overview}
      <Histogram
        height={128}
        series={overview.series}
        bucket={overview.range.bucket}
        active={outcome === "all" ? null : outcome}
        picked={zoomed ? null : custom?.from}
        pickedTo={zoomed ? null : custom?.to}
        onpick={pickSlice}
      />
    {/if}
  </div>
  {/if}
</div>

{#if by}
  {#if parts.Grouped && !opening}
    {#snippet nothing()}
      <Empty title="No events match">
        Nothing in {rangeText} matches. Remove a filter or pick a longer range.
        {#snippet action()}{#if narrowed}<Button size="sm" onclick={resetAll}>Clear search and filters</Button>{/if}{/snippet}
      </Empty>
    {/snippet}
    <parts.Grouped
      siteKey={sk}
      {by}
      tree={whole}
      range={slot}
      {beat}
      onfilter={drillInto}
      onexclude={(field, value) => filterOn(field, value, true)}
      empty={nothing}
    />
  {:else}
    <div class="min-h-[60vh] border-t border-border"></div>
  {/if}
{:else if booted && !rows.length}
      <div class="border-t border-border px-4 md:px-5">
        {#if failed}
          <Empty art="offline" title="Couldn't load events">
            {failed}
            {#snippet action()}<Button onclick={refresh}>Try again</Button>{/snippet}
          </Empty>
        {:else}
        <Empty title={totalsOnly ? "Cap isn't keeping single events" : custom ? "Nothing in this slice" : narrowed ? "No events match" : "No events yet"}>
          {#if totalsOnly}
            {overview?.storage === "off" ? "Cap was started with ANALYTICS=off, so it doesn't store events." : "Cap was started with ANALYTICS=redis, so it only counts totals for the overview."} Start it with ANALYTICS=duckdb or CLICKHOUSE_URL to see each event here.
          {:else if custom}
            Go back to the full range to see the rest.
          {:else if narrowed}
            Nothing in {rangeText} matches this search. Remove a filter or pick a longer range.
          {:else}
            Events show up here as soon as the widget on your site asks for a challenge.
          {/if}
          {#snippet action()}
            {#if totalsOnly}
              <Button size="sm" onclick={() => navigate({ view: "settings", section: "analytics" })}>Open storage settings</Button>
            {:else if custom}
              <Button size="sm" onclick={dropSlice}>Back to {rangeInfo.long}</Button>
            {:else if narrowed}
              <Button size="sm" onclick={resetAll}>Clear search and filters</Button>
            {:else}
              <Button size="sm" onclick={() => navigate({ view: "key", siteKey: sk, tab: "configuration" })}>Set up the widget</Button>
            {/if}
          {/snippet}
        </Empty>
        {/if}
      </div>
{:else}
      <Table flush id="evTable" class="{dense ? 'ev-dense' : ''} scroll-mt-40 border-t md:scroll-mt-28 border-border">
        <TableHeader class="max-lg:hidden">
          <TableRow>
            <TableHead class="w-px pe-0! ps-4! md:ps-5!">
              <span class="ev-pick flex items-center">
                <Checkbox
                  checked={pageAll}
                  label={pageAll ? "Clear the selection" : "Select every event on this page"}
                  onchange={pickPage}
                />
              </span>
            </TableHead>
            {#each shownColumns as col (col)}
              <TableHead class={HEADS[col] || `w-px ${col === "location" ? "" : widthOf(col)} ${seen(col)}`} title={col === "scores" ? "Risk score from 0 to 100" : undefined}>{columnLabel(col)}</TableHead>
            {/each}
          </TableRow>
        </TableHeader>
        <TableBody aria-busy={loading} onpointerleave={release}>
          {#each solves.slice(0, drawn.room) as g, i (g.id)}
            {@const open = expanded.has(g.id)}
            {#if !i || dayOf(solves[i - 1].ts) !== dayOf(g.ts)}
              <TableRow data-key={dayOf(g.ts)} data-top={i ? undefined : ""} class="ev-day hover:bg-background!"><TableCell colspan={shownColumns.length + 1} class="h-9! py-0! ps-4! md:ps-5! text-xs font-medium text-muted-foreground">{dayFmt.format(new Date(g.ts))}</TableCell></TableRow>
            {/if}
            {@render line(g.main, g, open)}
            {#each open ? g.events : [] as e, nth (e.id)}
              {@const last = nth === g.events.length - 1}
              {@const note = childNote(e)}
              <tr
                data-slot="table-row"
                data-clickable
                data-key="{g.id}/{e.id}"
                data-state={drawerOpen && drawerId === e.id ? "selected" : undefined}
                class="trail ev-row ev-child cursor-pointer bg-muted/40 data-[state=selected]:bg-muted [@media(hover:hover)]:hover:bg-muted/70 {last ? '' : 'ev-open'}"
                transition:fold
                {@attach rowClick(e.id)}
{@attach readyOnRest(e.site_key, e.id)}
              >
                <TableCell class="p-0!" />
                {#each shownColumns as col (col)}
                {#if col === "time"}
                <TableCell class="whitespace-nowrap text-muted-foreground tabular-nums max-lg:hidden" title={fullFmt.format(new Date(e.ts))}>
                  <span class="ev-fold ps-6">{clock.format(new Date(e.ts))}</span>
                </TableCell>
                {:else if col === "event"}
                <TableCell class="w-full max-w-0 max-lg:min-w-0 max-lg:ps-4! md:max-lg:ps-5!">
                  <button
                    type="button"
                    class="ev-main ev-fold w-full min-w-0 cursor-pointer gap-2.5 text-left outline-none"
                    data-id={e.id}
                    onclick={() => openDrawer(e.id)}
                  >
                    <span class="relative flex w-7 shrink-0 items-center justify-center self-stretch" aria-hidden="true">
                      <span class="ev-line {last ? 'bottom-1/2' : '-bottom-px'}"></span>
                      <span class="ev-dot relative size-1.5 rounded-full {e.outcome === 'block' ? 'bg-destructive' : 'bg-faint-foreground'}"></span>
                    </span>
                    <span class="flex min-w-0 items-baseline gap-2">
                      <span class="shrink-0 truncate">{childName(e)}</span>
                      {#if note}<span class="truncate text-xs text-muted-foreground max-lg:hidden" title={note}>{note}</span>{/if}
                      <span class="shrink-0 text-xs text-muted-foreground tabular-nums lg:hidden">{#if e.outcome !== "pass"}{(DECISIONS[e.outcome] ?? [e.outcome])[0]}, {/if}{clock.format(new Date(e.ts))}</span>
                    </span>
                  </button>
                </TableCell>
                {:else}
                <TableCell class={seen(col)} />
                {/if}
                {/each}
              </tr>
            {/each}
          {/each}
          {#if drawn.room < solves.length}<tr aria-hidden="true"><td class="p-0" colspan={shownColumns.length + 1} style:height="{(solves.length - drawn.room) * 40}px"></td></tr>{/if}
        </TableBody>
      </Table>

      {#if people && chosen.size && parts.Selection}
        <parts.Selection
          siteKey={sk}
          picked={chosenIds}
          count={chosen.size}
          {total}
          bind:everything
          ips={chosenIps}
          hasUsers={rows.some((e) => e.account && chosenIds.includes(e.id))}
          tree={() => whole}
          range={() => slot}
          onclear={unpick}
          onapplied={() => {
            ahead.clear();
            unpick();
            refresh();
          }}
        />
      {:else if !people && chosen.size}
        <div class="pointer-events-none sticky bottom-4 z-20 flex justify-center px-4" transition:rise={{ from: 10 }}>
          <div class="pointer-events-auto flex items-center gap-1 rounded-xl bg-popover p-1.5 ps-3.5 text-sm text-popover-foreground shadow-overlay" role="toolbar" aria-label="Selected events">
            <span class="me-2 font-medium whitespace-nowrap tabular-nums">{n(chosen.size)} selected</span>
            <Button size="sm" variant="ghost" onclick={copyIps} disabled={!chosenIps.length}>Copy IPs</Button>
            <Button needs="rules" size="sm" variant="ghost" onclick={addChosen} onpointerenter={prefetchLists} onfocus={prefetchLists} disabled={!chosenIps.length}>Add IPs to list</Button>
            {#if !pageAll}<Button size="sm" variant="ghost" class="lg:hidden" onclick={() => pickPage(true)}>Select all</Button>{/if}
            <Button size="sm" variant="ghost" icon aria-label="Clear the selection" title="Clear the selection" onclick={unpick}>
              <Icon name="x" size={14} />
            </Button>
          </div>
        </div>
      {/if}

      {#if booted}
      <div class="flex items-center gap-3 border-t border-border px-4 py-3 text-sm md:px-5">
        <span role="status" class="me-auto text-muted-foreground tabular-nums">
          {n(start + 1)} to {n(start + rows.length)} of {n(Math.max(total, start + rows.length))}
        </span>
        <span class="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex" aria-hidden="true">
          <Kbd>j</Kbd><Kbd>k</Kbd> to move, <Kbd>x</Kbd> to select, <Kbd>/</Kbd> to search
        </span>
        {#if page || cursor}
        <Pagination class="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious disabled={!page} onpointerenter={() => warmPage(page - 1)} onfocus={() => warmPage(page - 1)} onclick={() => goPage(page - 1)} />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext disabled={!cursor} onpointerenter={() => warmPage(page + 1)} onfocus={() => warmPage(page + 1)} onclick={() => goPage(page + 1)} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
        {/if}
      </div>
      {/if}
{/if}
{/if}

{#if listing}
  <AddToListModal candidates={listing} checkAll onclose={() => (listing = null)} />
{/if}

{#if parts.SavedView}
  <parts.SavedView
    bind:open={naming}
    siteKey={sk}
    {snapshot}
    onsaved={(v) => {
      viewId = v.id;
      baseline = JSON.stringify(snapshot());
    }}
  />
{/if}

{#if parts.ValueMenu}
  <parts.ValueMenu bind:target={menu} siteKey={sk} onfilter={filterOn} />
{/if}

<EventDrawer
  bind:open={drawerOpen}
  id={drawerId}
  solve={drawerGroup?.events.length > 1 ? drawerGroup : null}
  step={drawerStep}
  preview={drawerGroup?.main}
  timedOut={drawerGroup?.timedOut}
  siteKey={drawerKey}
  onopen={openDrawer}
  onstep={step}
  named={project}
  first={drawerAt === 0 && !page}
  last={drawerAt >= 0 && drawerAt === solves.length - 1 && !cursor}
  onfilter={(f) => {
    if (!matchMedia("(min-width: 80rem)").matches) {
      leaving = true;
      drawerOpen = false;
    }
    addFilter(f);
  }}
/>

<style>
  .ev-line,
  .ev-stem {
    position: absolute;
    left: 50%;
    width: 1px;
    margin-inline-start: -0.5px;
    background-color: color-mix(in oklab, var(--foreground) 20%, transparent);
    transform-origin: top;
  }

  .ev-line {
    top: 0;
  }

  .ev-stem {
    top: calc(100% + 3px);
    height: calc(var(--row-gap) - 3px);
    scale: 1 0;
  }

  .ev-stem.plain {
    top: calc(50% + 9px);
    height: calc(50% + var(--row-gap) - 9px);
  }

  .ev-stem.on {
    scale: 1 1;
  }

  :global(#evTable) {
    --row-gap: 0.75rem;
    border-collapse: separate;
    border-spacing: 0;
  }

  :global(#evTable tr > *) {
    border-bottom: 1px solid var(--border);
  }

  :global(#evTable tr.ev-open > td) {
    --row-line: transparent;
    border-bottom-color: transparent;
  }

  :global(#evTable tbody > tr:last-child > td) {
    border-bottom: 0;
  }

  :global(#evTable :is(thead, tr.ev-day)) {
    position: relative;
    z-index: 1;
  }

  :global(#evTable tr.ev-day) {
    background-color: var(--background);
  }

  :global(#evTable tr.ev-chosen) {
    background-color: color-mix(in oklab, var(--muted) 60%, transparent);
  }

  @media (prefers-reduced-motion: no-preference) {
    .ev-stem {
      transition: scale 130ms var(--ease-out);
    }

    .ev-stem.on {
      transition-duration: 80ms;
    }

  }

  :global(#evTable tr.ev-row:has(.ev-main:focus-visible)) {
    background-color: var(--muted);
  }

  :global(#evTable tr.ev-row:has(.ev-main:focus-visible) > td:first-child) {
    box-shadow: inset 2px 0 0 var(--brand);
  }

  :global(
    #evTable
      tr.ev-faded:not(:hover, .ev-chosen, [data-state="selected"], :focus-within)
      > td:not(:first-child)
      > *
  ) {
    opacity: 0.5;
  }

  :global(#evTable tr.ev-row) {
    scroll-margin-block: 11rem 1rem;
  }

  :global(.ev-filter) {
    text-decoration-line: underline;
    text-decoration-style: dotted;
    text-decoration-color: color-mix(in oklab, currentColor 35%, transparent);
    text-underline-offset: 3px;
  }

  @media (hover: hover) {
    :global(#evTable tr:not(:hover) .ev-filter:not(:focus-visible)) {
      text-decoration-color: transparent;
    }
  }

  :global(#evTable tr.ev-child > td) {
    height: 2.25rem;
    padding-block: 0;
  }

  .ev-fold {
    display: flex;
    height: 2.25rem;
    align-items: center;
    overflow: clip;
    overflow-clip-margin: 1px;
  }

  @media (hover: hover) {
    :global(.ev-filter:hover) {
      text-decoration-style: solid;
      text-decoration-color: color-mix(in oklab, currentColor 60%, transparent);
    }
  }

  @media (width >= 64rem) {
    :global(.ev-dense .ev-place) {
      flex-direction: row;
      align-items: baseline;
      gap: 0.5rem;
    }

    :global(.ev-dense .ev-sub) {
      display: none;
    }

    :global(.ev-dense tr.ev-row) {
      --row-gap: 0.375rem;
    }

    :global(.ev-dense tr.ev-row:not(.ev-child) > td) {
      height: 2.5rem;
      padding-block: 0.25rem;
    }
  }
</style>
