<script>
import { tick, untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Checkbox,
  Empty,
  Failed,
  Icon,
  Menu,
  MenuItem,
  MenuLabel,
  PageHeader,
  RangePicker,
  ScoreRing,
  Table,
  toast,
} from "../../components/cap/index.js";
import {
  Badge,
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
  Tip,
} from "../../components/ui/index.js";
import { rememberPeople } from "../../lib/account-labels.svelte.js";
import { api, authHeader, qs, rangeEntries, url } from "../../lib/api.js";
import { firstRows, rowsInView } from "../../lib/first-rows.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import { app, pageHref, pageQuery, swap } from "../../lib/state.svelte.js";
import { unfoldRow } from "../../polish/settings-c/motion.js";
import { humanize, signalName } from "../explore/fields.js";
import { PEOPLE_KINDS } from "../keyTabs.js";
import PageTabs from "../PageTabs.svelte";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import { ask, forgetAnswers, recall, warm } from "./answers.js";
import {
  ACTION_TEXT,
  applyBlocks,
  blockOf,
  blockSummary,
  ENTITY_KINDS,
  isKeyList,
  openBlock,
  reviewSummary,
  STATUS_TEXT,
} from "./blocking.svelte.js";
import DataSearch from "./DataSearch.svelte";
import DeviceIcon from "./DeviceIcon.svelte";
import { entitiesPath, pageSize, pointer } from "./directory.js";
import {
  card,
  entityHover,
  hideCard,
  showCard,
} from "./entity/hover.svelte.js";
import { isFlagged, isFlagList, setFlag } from "./flags.svelte.js";
import {
  entityLists,
  hashList,
  KIND_TABS,
  LIST_KINDS,
  loadEntityLists,
} from "./lists.svelte.js";
import { warm as warmProfile } from "./place.js";
import {
  deviceName,
  eventsQuery,
  openDevice,
  openIp,
  openUser,
  RANGES,
  topScore,
  userDetail,
  userName,
} from "./profile.js";
import { rangeIn, rangeLong, setAccountRange } from "./range.svelte.js";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv, pooled } from "./selection.js";
import { setWaiting, waitingFor, waitingPath } from "./waiting.svelte.js";

let { kind = "user" } = $props();

const KINDS = {
  user: { title: "Users", noun: ["user", "users"], first: "User" },
  device: { title: "Devices", noun: ["device", "devices"], first: "Device" },
  ip: { title: "IPs", noun: ["IP", "IPs"], first: "IP" },
};

const PRESETS = [
  ["all", "All"],
  ["risky", "Risky"],
  ["new", "New"],
  ["challenged", "Asked for a code"],
  ["denied", "Blocked"],
  ["failed", "Failed logins"],
];

const SCORE_SORTS = [
  ["ato", "Takeover", "Sort by the latest account takeover score"],
  ["abuse", "Abuse", "Sort by the latest account abuse score"],
  ["bot", "Bot", "Sort by the latest bot score"],
];

const SORTS = {
  user: [
    ["risk", "Highest risk"],
    ["last", "Last seen"],
    ["first", "Newest"],
    ["events", "Most events"],
    ["devices", "Most devices"],
    ["ips", "Most IPs"],
  ],
  device: [
    ["risk", "Highest risk"],
    ["last", "Last seen"],
    ["first", "Newest"],
    ["users", "Most users"],
    ["events", "Most events"],
    ["ips", "Most IPs"],
  ],
  ip: [
    ["risk", "Highest risk"],
    ["last", "Last seen"],
    ["first", "Newest"],
    ["users", "Most users"],
    ["devices", "Most devices"],
    ["events", "Most events"],
  ],
};
const SORT_IDS = new Set([
  ...Object.values(SORTS).flatMap((s) => s.map(([id]) => id)),
  "ato",
  "abuse",
  "bot",
]);

const PAGE = pageSize(kind);
const SELECT_MAX = 1000;
const conf = KINDS[kind];
const tab = KIND_TABS[kind];
const sk = app.key.siteKey;
const linkCls =
  "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline";

const params = pageQuery();
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let preset = $state(
  PRESETS.some(([id]) => id === params.get("preset"))
    ? params.get("preset")
    : "all",
);
let sort = $state(
  SORT_IDS.has(params.get("sort")) ? params.get("sort") : "risk",
);
let search = $state(params.get("q")?.trim() ?? "");
let facets = $state.raw(params.getAll("f"));
let page = $state(1);
let data = $state.raw(null);
const drawn = firstRows(
  () => rowsInView(137, 52),
  () => lines.length,
);
let loading = $state(true);
let error = $state(null);
let counts = $state(null);
let seq = 0;
entityLists.filter = hashList();
const list = $derived(entityLists.filter);
const selected = new SvelteSet();
const known = new SvelteMap();
let anchor = null;
let shiftPick = false;
let cursor = $state(-1);
let sweep = $state(null);
let swallow = false;
let adding = $state(false);
let busy = $state(false);
let exporting = $state(false);
let gathering = $state(false);

const countWaiting = async () => {
  if (kind !== "user") return;
  const r = await api("GET", waitingPath(sk));
  if (typeof r?.total === "number") setWaiting(sk, r.total);
};
if (waitingFor(sk) !== undefined) countWaiting();

$effect(() => {
  if (entityLists.siteKey !== sk) untrack(() => loadEntityLists(sk));
});

$effect(() => {
  const q = new URLSearchParams();
  if (list) q.set("list", list);
  if (preset !== "all") q.set("preset", preset);
  if (sort !== "risk") q.set("sort", sort);
  if (search) q.set("q", search);
  for (const f of facets) q.append("f", f);
  const next = `/keys/${sk}/${tab}${q.size ? `?${q}` : ""}`;
  swap(next);
});

const listOptions = $derived([
  ["", "Any list"],
  ["none", "Not on a list"],
  ...entityLists.list
    .filter((l) => l.counts[kind] || !l.count || l.id === list)
    .map((l) => [l.id, l.name]),
  ...(list && list !== "none" && !entityLists.list.some((l) => l.id === list)
    ? [[list, "On a deleted list"]]
    : []),
]);
const listName = $derived(entityLists.list.find((l) => l.id === list)?.name);
const GROUP_MIN = 3;
let opened = $state([]);
let groupAt = $state(null);
const blocks = $derived.by(() => {
  const rows = data?.rows ?? [];
  const single = (row) => ({ fp: null, rows: [row] });
  if (kind !== "user" || search) return rows.map(single);
  const byDevice = Map.groupBy(rows, (row) => row.latest?.fp ?? "");
  const placed = new Set();
  return rows.flatMap((row) => {
    const fp = row.latest?.fp;
    const members = fp ? byDevice.get(fp) : [];
    if (members.length < GROUP_MIN) return [single(row)];
    if (placed.has(fp)) return [];
    placed.add(fp);
    return [{ fp, rows: members }];
  });
});
const pageRows = $derived(blocks.flatMap((b) => b.rows));
const lines = $derived.by(() => {
  let at = 0;
  return blocks.flatMap((b) => {
    const rows = b.rows.map((row) => ({
      key: row.v,
      row,
      i: at++,
      nested: !!b.fp,
    }));
    if (!b.fp) return rows;
    const head = { key: `group:${b.fp}`, group: b };
    return opened.includes(b.fp) ? [head, ...rows] : [head];
  });
});
const groupOf = (fp) => blocks.find((b) => b.fp === fp);
let turning = false;
const move = (row, nested) =>
  turning && nested ? unfoldRow(row) : { duration: 0 };
const setOpen = async (fp, on) => {
  turning = true;
  opened = on ? [...new Set([...opened, fp])] : opened.filter((x) => x !== fp);
  await tick();
  turning = false;
};
const pickGroup = (group, on) => {
  for (const row of group.rows) toggle(row.v, on);
};
const sameIn = (rows, read) => {
  const first = read(rows[0]);
  return first && rows.every((row) => read(row) === first) ? first : null;
};
const riskiest = (rows) =>
  rows.reduce((a, b) =>
    (topScore(b.scores)[1] ?? -1) > (topScore(a.scores)[1] ?? -1) ? b : a,
  );
const sharedSignals = (rows) =>
  rows[0].signals.filter((x) => rows.every((row) => row.signals.includes(x)));
const allPicked = $derived(
  pageRows.length > 0 && pageRows.every((r) => selected.has(r.v)),
);
const somePicked = $derived(
  !allPicked && pageRows.some((r) => selected.has(r.v)),
);
const shownList = (l) => !isKeyList(sk, l.id) && !isFlagList(l.id);
const flaggedOf = (r) =>
  isFlagged(sk, r, { kind: ENTITY_KINDS[kind], value: r.v });
const pickedRows = $derived(
  [...selected].map((v) => known.get(v)).filter(Boolean),
);
const pickedLists = $derived(
  [
    ...new Map(
      pickedRows.flatMap((r) => r.lists).map((l) => [l.id, l]),
    ).values(),
  ]
    .filter(shownList)
    .sort((a, b) => a.name.localeCompare(b.name)),
);
const labels = new SvelteMap();
const nameOf = (account) => labels.get(account) ?? null;
const countName = (values) =>
  values.length === 1
    ? rowName({ v: values[0] })
    : `${nf.format(values.length)} ${conf.noun[1]}`;
const pickedName = $derived(countName([...selected]));
const statusOf = (r) =>
  blockOf(sk, r, { kind: ENTITY_KINDS[kind], value: r.v });
const pickedHeld = $derived(pickedRows.filter(statusOf));
const rowName = (r) =>
  kind === "user"
    ? userName(nameOf(r.v), r.v)
    : kind === "device"
      ? pawName(r.v)
      : r.v;

const toggle = (v, on) => {
  if (on) selected.add(v);
  else selected.delete(v);
};

const pickRange = (to, on) => {
  const from = anchor ?? to;
  const [a, b] = from < to ? [from, to] : [to, from];
  for (const r of pageRows.slice(a, b + 1)) toggle(r.v, on);
};

const pickRow = (i, on, extend) => {
  if (extend && anchor != null) pickRange(i, on);
  else toggle(pageRows[i].v, on);
  anchor = i;
};

const rowAt = (i) => document.querySelector(`tr[data-row="${i}"]`);
const nameAt = (i) => rowAt(i)?.querySelector("[data-peek]");
const peekRow = (i) => showCard(nameAt(i), { pin: true });

const sweepTo = (i) => {
  const [a, b] = sweep.from < i ? [sweep.from, i] : [i, sweep.from];
  pageRows.forEach((r, at) => {
    toggle(r.v, at >= a && at <= b ? sweep.on : sweep.before.has(r.v));
  });
  sweep.at = i;
  sweep.moved = true;
  anchor = i;
};
const startSweep = (e, i) => {
  shiftPick = e.shiftKey;
  if (e.button || e.shiftKey || e.pointerType !== "mouse") return;
  hideCard();
  sweep = {
    from: i,
    at: i,
    on: !selected.has(pageRows[i].v),
    before: new Set(selected),
  };
  let y = e.clientY;
  let frame = 0;
  const scroller = document.getElementById("main");
  const reach = () => {
    const box = scroller.getBoundingClientRect();
    const rows = [...document.querySelectorAll("tr[data-row]")];
    const inside = Math.max(box.top + 90, Math.min(box.bottom - 8, y));
    const over = rows.findIndex(
      (el) => el.getBoundingClientRect().bottom > inside,
    );
    const el = rows.at(over);
    const next = Number(el.dataset.row);
    if (next !== sweep.at) sweepTo(next);
  };
  const roll = () => {
    const box = scroller.getBoundingClientRect();
    const by =
      y > box.bottom - 48
        ? (y - box.bottom + 48) / 4
        : y < box.top + 96
          ? (y - box.top - 96) / 4
          : 0;
    frame = by ? requestAnimationFrame(roll) : 0;
    if (!by) return;
    scroller.scrollBy(0, Math.max(-16, Math.min(16, by)));
    reach();
  };
  const move = (event) => {
    y = event.clientY;
    if (!sweep.moved && Math.abs(y - e.clientY) < 6) return;
    reach();
    frame ||= requestAnimationFrame(roll);
  };
  const end = () => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    swallow = !!sweep.moved;
    sweep = null;
    setTimeout(() => {
      swallow = false;
    });
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
};

const toggleAll = (on) => {
  for (const r of pageRows) toggle(r.v, on);
};

async function selectEvery() {
  if (gathering || !data) return;
  gathering = true;
  const view = () => JSON.stringify([range, preset, search, list, facets]);
  const asked = view();
  const last = Math.min(Math.ceil(data.total / 100), SELECT_MAX / 100);
  const paths = Array.from({ length: last }, (_, i) =>
    pathOf(i + 1, { limit: 100 }),
  );
  const found = await pooled(
    paths,
    (path) => {
      if (view() !== asked) return null;
      return path === shownPath ? data : api("GET", path);
    },
    3,
  );
  for (const res of view() === asked ? found : []) {
    if (!res?.rows) {
      toast(res?.error || `Couldn't select every ${conf.noun[0]}`, "error");
      break;
    }
    for (const [k, v] of Object.entries(res.labels ?? {})) labels.set(k, v);
    for (const r of res.rows) {
      known.set(r.v, r);
      selected.add(r.v);
    }
  }
  gathering = false;
}

const targetsOf = (rows) =>
  rows.map((r) => ({ kind: ENTITY_KINDS[kind], value: r.v }));

const confirmText = (rows, action) => {
  const held = rows.filter(statusOf);
  if (!held.length) return undefined;
  const same = held.filter((r) => statusOf(r).action === action).length;
  const other = held.length - same;
  const parts = [];
  if (same)
    parts.push(
      `${nf.format(same)} ${same === 1 ? "is" : "are"} already ${ACTION_TEXT[action].toLowerCase()}`,
    );
  if (other)
    parts.push(
      `${nf.format(other)} ${other === 1 ? "has" : "have"} another status that this replaces`,
    );
  return `Of these, ${parts.join(" and ")}.`;
};

const act = (action, rows = pickedRows) => {
  if (!rows.length) return;
  const values = rows.map((r) => r.v);
  openBlock({
    siteKey: sk,
    action,
    entity: kind,
    targets: targetsOf(rows),
    name: countName(values),
    items: rows.map(rowName),
    summary: confirmText(rows, action),
    onapplied: refreshAfterChange,
  });
};

const flagRows = (rows = pickedRows) => {
  if (!rows.length) return;
  setFlag(
    sk,
    targetsOf(rows),
    !rows.every(flaggedOf),
    countName(rows.map((r) => r.v)),
    refreshAfterChange,
  );
};

async function clearPicked() {
  const rows = pickedHeld;
  busy = true;
  await applyBlocks(
    sk,
    { action: "unblock", targets: targetsOf(rows) },
    {
      name: countName(rows.map((r) => r.v)),
      onapplied: refreshAfterChange,
    },
  );
  busy = false;
}

const refreshAfterChange = () => {
  forgetAnswers();
  selected.clear();
  loadEntityLists(sk);
  countWaiting();
  return load();
};

async function removeFrom(l) {
  const values = pickedRows
    .filter((r) => r.lists.some((x) => x.id === l.id))
    .map((r) => r.v);
  busy = true;
  const r = await api("DELETE", `/lists/${l.id}/items`, {
    items: values.map((value) => ({ kind: LIST_KINDS[kind], value })),
  });
  busy = false;
  if (!r?.success) {
    toast(r?.error || `Couldn't remove them from ${l.name}`, "error");
    return;
  }
  toast(`Removed ${countName(values)} from ${l.name}`);
  refreshAfterChange();
}

async function exportCsv() {
  if (exporting) return;
  exporting = true;
  try {
    const res = await fetch(
      url(
        `server/keys/${sk}/entities/${kind}/export${qs({ range, preset, sort, search, list, f: facets })}`,
      ),
      { headers: { Authorization: authHeader() } },
    );
    if (!res.ok || !res.headers.get("content-type")?.includes("text/csv")) {
      const body = await res.json().catch(() => null);
      toast(
        res.status === 429
          ? "You exported a lot just now. Wait a minute and try again."
          : body?.error || `Couldn't export these ${conf.noun[1]}`,
        "error",
      );
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await res.blob());
    link.download =
      /filename="([^"]+)"/.exec(
        res.headers.get("content-disposition") ?? "",
      )?.[1] ?? `cap-${kind}s.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  } catch {
    toast(`Couldn't export these ${conf.noun[1]}`, "error");
  } finally {
    exporting = false;
  }
}

const sortBy = (id) => {
  if (sort === id) return;
  sort = id;
  page = 1;
};

const showLists = $derived(
  !list && pageRows.some((r) => r.lists.some(shownList)),
);
const long = $derived(rangeLong(range));
const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);

const pathOf = (page, change) =>
  entitiesPath(sk, kind, {
    range,
    preset,
    sort,
    search,
    list,
    f: facets,
    page,
    ...change,
  });

const { rest, leave } = pointer();
$effect(() => leave);
const point = (change) => {
  const path = pathOf(1, change);
  if (path !== shownPath) rest(() => warm(path));
};
const pointRow = (e) => {
  if (e.buttons) return;
  const link = e.currentTarget.querySelector("[data-peek] a");
  rest(() => warmProfile(link));
};

let shownPath = null;
const show = (res, path) => {
  const fresh = path !== shownPath;
  if (!fresh && JSON.stringify(res) === JSON.stringify(data)) return;
  shownPath = path;
  for (const [k, v] of Object.entries(res.labels ?? {})) labels.set(k, v);
  for (const r of res.rows) known.set(r.v, r);
  if (kind === "user")
    rememberPeople(
      res.rows.map(({ v, name, avatar }) => ({
        account: v,
        label: res.labels?.[v],
        name,
        avatar,
      })),
    );
  data = res;
  if (fresh) drawn.restart();
  cursor = Math.min(cursor, res.rows.length - 1);
  if (res.counts) counts = res.counts;
};

async function load() {
  const my = ++seq;
  const path = pathOf(page);
  const kept = recall(path);
  hideCard();
  if (kept) show(kept, path);
  loading = true;
  const res = await ask(path);
  if (my !== seq) return;
  loading = false;
  if (!res || res.error) {
    error = res?.error ?? `Couldn't load ${conf.noun[1]}`;
    if (path !== shownPath) data = null;
    return;
  }
  error = null;
  if (!res.rows.length && page > 1) {
    page = Math.min(page - 1, Math.max(1, Math.ceil(res.total / PAGE)));
    return;
  }
  show(res, path);
}

$effect(() => {
  range;
  preset;
  search;
  list;
  facets;
  untrack(() => {
    selected.clear();
    anchor = null;
    cursor = -1;
  });
});

$effect(() => {
  range;
  preset;
  sort;
  search;
  list;
  facets;
  page;
  untrack(load);
});

const turn = (by) => {
  page += by;
  document.getElementById("main")?.scrollTo({ top: 0 });
};

const onSearch = (value) => {
  if (value === search) return;
  page = 1;
  search = value;
};

const choices = $derived({
  is: PRESETS.slice(1).map(([value, label]) => ({
    value,
    label,
    n: counts?.[value],
  })),
  list: listOptions.slice(1).map(([value, label]) => ({ value, label })),
});
const filters = $derived([
  ...(preset === "all" ? [] : [`is:${preset}`]),
  ...(list ? [`list:${list}`] : []),
  ...facets,
]);
const setFilters = (next) => {
  const only = (field) =>
    next.find((f) => f.startsWith(`${field}:`))?.slice(field.length + 1);
  const is = only("is");
  preset = PRESETS.some(([id]) => id === is) ? is : "all";
  entityLists.filter = only("list") ?? "";
  facets = next.filter((f) => !/^-?(is|list):/.test(f));
  page = 1;
};

const exportPicked = () =>
  downloadCsv(
    `cap-${kind}s-selected.csv`,
    [
      kind === "user" ? "user" : kind === "device" ? "pawprint" : "ip",
      ...(kind === "user" ? ["email"] : []),
      "takeover",
      "abuse",
      "bot",
      "country",
      "events",
      "failed_logins",
      "challenged",
      "denied",
      "last_seen",
      "status",
      "lists",
      "signals",
    ],
    pickedRows.map((r) => [
      r.v,
      ...(kind === "user" ? [nameOf(r.v) ?? ""] : []),
      r.scores.ato,
      r.scores.abuse,
      r.scores.bot,
      r.latest?.country ?? "",
      r.events,
      r.failed ?? 0,
      r.outcomes?.challenge ?? 0,
      r.outcomes?.block ?? 0,
      new Date(r.last).toISOString(),
      statusOf(r)?.action ?? "",
      r.lists
        .filter((l) => !isKeyList(sk, l.id))
        .map((l) => l.name)
        .join("; "),
      r.signals.join("; "),
    ]),
  );

const hrefOf = (row) =>
  pageHref(
    `/keys/${sk}/${tab}/${kind === "ip" ? encodeURIComponent(row.v) : row.v}`,
  );

const open = (row) => {
  if (kind === "user") return openUser(row.v);
  if (kind === "device") return openDevice(row.v);
  openIp(row.v);
};

const explore = (...filters) => {
  const q = new URLSearchParams([
    ["f", "type:account"],
    ...filters.map((f) => ["f", f]),
    ...rangeEntries(range),
  ]);
  return pageHref(`/keys/${sk}/events?${eventsQuery(q)}`);
};

const wide = "@max-[1179px]:hidden";
const mid = "@max-[899px]:hidden";
const narrow = "@max-[599px]:hidden";

const COLUMNS = {
  user: [
    ["risk", "Risk", "w-26 @max-[899px]:w-14", "", "risk"],
    ["events", "Events", "w-19", narrow, "events"],
    ["denied", "Blocked", "w-16", mid],
    ["device", "Device", "w-54", wide, "devices"],
    ["location", "Location", "w-37", wide],
    ["signals", "Signals", "w-58 @max-[759px]:w-34", narrow],
  ],
  device: [
    ["risk", "Risk", "w-26 @max-[899px]:w-14", "", "risk"],
    ["users", "Users", "w-18", "@max-[479px]:hidden", "users"],
    ["events", "Events", "w-19", narrow, "events"],
    ["denied", "Blocked", "w-16", mid],
    ["failed", "Failed", "w-16", wide],
    ["ips", "IPs", "w-16", wide, "ips"],
    ["location", "Location", "w-37", wide],
    ["signals", "Signals", "w-58 @max-[759px]:w-34", narrow],
  ],
  ip: [
    ["risk", "Risk", "w-26 @max-[899px]:w-14", "", "risk"],
    ["users", "Users", "w-18", "@max-[479px]:hidden", "users"],
    ["type", "Type", "w-32", wide],
    ["events", "Events", "w-19", narrow, "events"],
    ["denied", "Blocked", "w-16", mid],
    ["failed", "Failed", "w-16", wide],
    ["location", "Location", "w-37", wide],
    ["signals", "Signals", "w-58 @max-[759px]:w-34", narrow],
  ],
};
const DROPPABLE = new Set(["failed", "denied", "ips"]);
const IP_TYPES = {
  datacenter: "Datacenter",
  vpn: "VPN",
  tor: "Tor",
  proxy: "Proxy",
};
const NUMBERS = new Set(["events", "failed", "denied", "users", "ips"]);

const signalList = (row) =>
  row.signals.map((s) => {
    const bare = s.replace(/^account:/, "");
    const text = signalName(s.startsWith("account:") ? s : `signal:${s}`);
    return {
      id: s,
      text: text === s || text === bare ? humanize(bare) : text,
      href: pageHref(`/keys/${sk}/signals/${bare}`),
    };
  });

const numberOf = (row, id) =>
  ({
    events: [row.events],
    failed: [row.failed ?? 0],
    denied: [row.outcomes?.block ?? 0],
    ips: [row.ips ?? 0],
    users: [row.users ?? 0, row.users >= 3 ? "font-medium" : ""],
  })[id];

const kept = new Set();
const useful = (id) =>
  id === "location"
    ? pageRows.some((r) => r.latest?.country)
    : id === "type"
      ? pageRows.some((r) => r.kinds?.length)
      : !DROPPABLE.has(id) ||
        pageRows.some((r) => numberOf(r, id)[0] > (id === "ips" ? 1 : 0));
const columns = $derived(
  COLUMNS[kind].filter(([id]) => {
    if (!pageRows.length) return true;
    if (useful(id)) kept.add(id);
    return kept.has(id);
  }),
);

const filtered = $derived(
  !!search || preset !== "all" || !!list || facets.length > 0,
);
const listText = $derived(
  list === "none"
    ? " that aren't on a list"
    : list
      ? ` on ${listName ?? "this list"}`
      : "",
);
const emptyText = $derived(
  list && !search && preset === "all" && !facets.length
    ? list === "none"
      ? `Every ${conf.noun[0]} seen in ${long} is on a list.`
      : `No ${conf.noun[1]}${listText} sent account events in ${long}.`
    : search
      ? kind === "ip" && search.includes("/")
        ? "Search for a /8, /16 or /24 range, or for the start of an IP."
        : `No ${conf.noun[1]}${listText} match "${search}" in ${long}.`
      : preset === "all" && !facets.length
        ? kind === "device"
          ? "They show up once your backend sends a device ID to siteverify."
          : "They show up once your backend sends logins and signups to siteverify."
        : `No ${conf.noun[1]}${listText} match this filter in ${long}.`,
);

const focusGroup = (fp) => {
  hideCard();
  cursor = -1;
  groupAt = fp;
  document.querySelector(`tr[data-group="${fp}"]`)?.focus();
};
const focusRow = (i) => {
  if (!pageRows.length) return;
  if (!rowAt(i)) {
    const group = blocks.find((b) => b.fp && b.rows.includes(pageRows[i]));
    if (group) return focusGroup(group.fp);
  }
  groupAt = null;
  cursor = Math.max(0, Math.min(pageRows.length - 1, i));
  rowAt(cursor)?.focus();
  if (card.open) peekRow(cursor);
};

const onkeydown = (e) => {
  if (
    !data ||
    e.defaultPrevented ||
    e.altKey ||
    e.isComposing ||
    e.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]",
    )
  )
    return;
  const key = e.key.toLowerCase();
  if (key === "escape" && card.open) {
    e.preventDefault();
    hideCard();
    return;
  }
  const inRow = e.target.matches?.("tr[data-row]");
  const inGroup = e.target.matches?.("tr[data-group]");
  const inTable = !!e.target.closest?.("tbody");
  if ((e.metaKey || e.ctrlKey) && key === "a" && inTable) {
    e.preventDefault();
    toggleAll(true);
    return;
  }
  if (e.metaKey || e.ctrlKey) return;
  const down = key === "j" || (inTable && e.key === "ArrowDown");
  const up = key === "k" || (inTable && e.key === "ArrowUp");
  if (down || up) {
    e.preventDefault();
    const before = cursor;
    const here = lines.findIndex((line) =>
      groupAt ? line.group?.fp === groupAt : line.row && line.i === cursor,
    );
    const to = here < 0 ? 0 : here + (down ? 1 : -1);
    const line = lines[Math.max(0, Math.min(lines.length - 1, to))];
    if (line?.group) focusGroup(line.group.fp);
    else if (line) focusRow(line.i);
    if (e.shiftKey && line?.row) {
      if (before >= 0) toggle(pageRows[before].v, true);
      toggle(line.row.v, true);
      anchor = line.i;
    }
    return;
  }
  if (groupAt) {
    const group = groupOf(groupAt);
    if (!group) return;
    const isOpen = opened.includes(groupAt);
    if (key === "x" || (e.key === " " && inGroup)) {
      e.preventDefault();
      pickGroup(group, !group.rows.every((row) => selected.has(row.v)));
    } else if ((e.key === "Enter" && inGroup) || key === "o") {
      e.preventDefault();
      setOpen(groupAt, !isOpen);
    } else if (inGroup && ["ArrowRight", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      setOpen(groupAt, e.key === "ArrowRight");
    } else if (key === "b" || key === "s") {
      e.preventDefault();
      act(
        key === "b" ? "block" : "allow",
        selected.size ? pickedRows : group.rows,
      );
    } else if (key === "f") {
      e.preventDefault();
      flagRows(selected.size ? pickedRows : group.rows);
    }
    return;
  }
  if (cursor < 0 || !pageRows[cursor]) return;
  if (key === "x" || (e.key === " " && inRow)) {
    e.preventDefault();
    pickRow(cursor, !selected.has(pageRows[cursor].v), e.shiftKey);
  } else if ((e.key === "Enter" && inRow) || key === "o") {
    e.preventDefault();
    open(pageRows[cursor]);
  } else if (key === "p") {
    e.preventDefault();
    if (card.open && nameAt(cursor)?.contains(card.anchor)) hideCard();
    else peekRow(cursor);
  } else if (key === "b" || key === "s") {
    e.preventDefault();
    const rows = selected.size ? pickedRows : [pageRows[cursor]];
    act(key === "b" ? "block" : "allow", rows);
  } else if (key === "f") {
    e.preventDefault();
    flagRows(selected.size ? pickedRows : [pageRows[cursor]]);
  }
};
</script>

<svelte:window {onkeydown} />

<PageHeader title="Data">
  {#snippet nav()}<span class="flex self-stretch max-md:hidden"><PageTabs items={PEOPLE_KINDS} label="Data" /></span>{/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} dates onpeek={(id) => (id ? point({ range: id }) : leave())} onchange={(r) => { range = r; page = 1; }} />
    <Menu>
      {#snippet trigger(props)}
        <Button variant="ghost" size="md" icon aria-label="More" title="More" {...props}><Icon name="more" size={16} /></Button>
      {/snippet}
      <MenuItem needs="accounts" icon="ban" onselect={() => openBlock({ siteKey: sk, action: "block", paste: true, fallback: kind === "device" ? "device" : "user", onapplied: refreshAfterChange })}>Block a pasted list</MenuItem>
      <MenuItem icon="download" disabled={exporting || !data?.total} onselect={exportCsv} hint="Up to 5,000">Export CSV</MenuItem>
    </Menu>
  {/snippet}
</PageHeader>
<div class="flex items-center gap-x-2 overflow-x-auto border-b border-border ps-2 pe-2 md:hidden">
  <PageTabs items={PEOPLE_KINDS} label="Data" compact />
</div>

{#if adding}
  <AccountListDialog
    kind={LIST_KINDS[kind]}
    values={[...selected]}
    name={pickedName}
    onclose={() => (adding = false)}
    onadded={refreshAfterChange}
  />
{/if}

{#snippet status(row)}
  {@const s = statusOf(row)}
  {@const v = kind === "user" ? row.review?.verdict : null}
  {@const mark = s?.action === "block" ? ["ban", "text-destructive", STATUS_TEXT.block] : v === "fraud" ? ["ban", "text-destructive", "Marked fraud"] : s?.action === "challenge" ? ["shield", "text-warning-ink", STATUS_TEXT.challenge] : v === "suspect" ? ["shield", "text-warning-ink", "Marked suspicious"] : s?.action === "allow" || v === "legit" ? ["check", "text-success-ink", "Safe"] : null}
  {#if mark}
    <Tip label={[s && blockSummary(s), row.review && kind === "user" && reviewSummary(row.review)].filter(Boolean).join(". ")}>
      {#snippet children(props)}
        <span {...props} class="grid size-5 shrink-0 place-items-center {mark[1]}">
          <Icon name={mark[0]} size={13} />
          <span class="sr-only">{mark[2]}</span>
        </span>
      {/snippet}
    </Tip>
  {/if}
  {#if flaggedOf(row)}<span class="grid size-5 shrink-0 place-items-center text-warning-ink" title="Flagged"><Icon name="flag" size={13} fill="currentColor" /><span class="sr-only">Flagged</span></span>{/if}
{/snippet}

{#snippet cell(row, id, hide)}
  {@const l = row.latest}
  {#if NUMBERS.has(id)}
    {@const [n, tone = ""] = numberOf(row, id)}
    <TableCell class="text-end tabular-nums {hide} {n ? tone : 'text-faint-foreground'}">{nf.format(n)}</TableCell>
  {:else if id === "risk"}
    {@const [topLabel, topValue] = topScore(row.scores)}
    <TableCell class={hide} title={SCORE_SORTS.map(([s, text]) => `${text} ${row.scores[s] ?? "none"}`).join(", ")}>
      {#if topValue === 0}
        <span class="text-xs text-faint-foreground">None</span>
      {:else}
        <span class="flex min-w-0 items-center gap-2">
          <ScoreRing value={topValue} label={topLabel} size="xs" />
          {#if topValue >= 40}<span class="truncate text-xs text-muted-foreground @max-[899px]:hidden">{topLabel}</span>{/if}
        </span>
      {/if}
    </TableCell>
  {:else if id === "location"}
    <TableCell class="max-w-0 {hide}">
      {#if l.country}
        <span class="flex min-w-0 items-center gap-2" title={[l.city, countryName(l.country)].filter(Boolean).join(", ")}>
          {#if flagUrl(l.country)}<img src={flagUrl(l.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
          <a href={explore(`country:${l.country}`)} class="truncate {linkCls}" title={countryName(l.country)}>{countryName(l.country)}</a>
        </span>
      {:else}
        <span class="text-muted-foreground">Unknown</span>
      {/if}
    </TableCell>
  {:else if id === "device"}
    <TableCell class="max-w-0 {hide}">
      {#if l.fp}
        <span class="flex min-w-0 items-center gap-2">
          <DeviceIcon device={l} size="xs" />
          <a href={pageHref(`/keys/${sk}/devices/${l.fp}`)} class="truncate {linkCls}" title={pawName(l.fp)}>{pawName(l.fp)}</a>
          {#if row.devices > 1}<Badge variant="neutral" size="sm" href={hrefOf(row)} class="tabular-nums" aria-label="{row.devices - 1} more {row.devices === 2 ? 'device' : 'devices'}">+{nf.format(row.devices - 1)}</Badge>{/if}
        </span>
      {:else}
        <span class="text-faint-foreground">None</span>
      {/if}
    </TableCell>
  {:else if id === "type"}
    <TableCell class="max-w-0 truncate {hide}" title={row.kinds.map((k) => IP_TYPES[k]).join(", ") || "No datacenter, VPN, Tor or proxy flags"}>
      {#if row.kinds.length}{row.kinds.map((k) => IP_TYPES[k]).join(", ")}{:else}<span class="text-faint-foreground">–</span>{/if}
    </TableCell>
  {:else if id === "signals"}
    <TableCell class="max-w-0 {hide}">
      {#if row.signals.length}
        {@const items = signalList(row)}
        <span class="flex min-w-0 items-center gap-1.5" title={items.map((s) => s.text).join(", ")}>
          <a href={items[0].href} class="truncate {linkCls}">{items[0].text}</a>
          {#if items.length > 1}<Badge variant="neutral" size="sm" href={hrefOf(row)} class="tabular-nums" aria-label="{items.length - 1} more signals">+{items.length - 1}</Badge>{/if}
        </span>
      {:else}
        <span class="text-faint-foreground">None</span>
      {/if}
    </TableCell>
  {/if}
{/snippet}

{#snippet groupCell(rows, id, hide)}
  {#if NUMBERS.has(id)}
    <TableCell class="text-end tabular-nums {hide}">{nf.format(rows.reduce((n, x) => n + numberOf(x, id)[0], 0))}</TableCell>
  {:else if id === "risk"}
    {@render cell(riskiest(rows), id, hide)}
  {:else if id === "device"}
    {@const l = rows[0].latest}
    <TableCell class="max-w-0 {hide}">
      <span class="flex min-w-0 items-center gap-2">
        <DeviceIcon device={l} size="xs" />
        <a href={pageHref(`/keys/${sk}/devices/${l.fp}`)} class="truncate {linkCls}" title={pawName(l.fp)}>{pawName(l.fp)}</a>
      </span>
    </TableCell>
  {:else if id === "location"}
    {@const country = sameIn(rows, (x) => x.latest?.country)}
    <TableCell class="max-w-0 {hide}">
      <span class="flex min-w-0 items-center gap-2">
        {#if country && flagUrl(country)}<img src={flagUrl(country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
        <span class="truncate">{country ? countryName(country) : `${nf.format(new Set(rows.map((x) => x.latest?.country).filter(Boolean)).size)} countries`}</span>
      </span>
    </TableCell>
  {:else if id === "signals"}
    {@const items = signalList({ signals: sharedSignals(rows) })}
    <TableCell class="max-w-0 {hide}">
      {#if items.length}
        <span class="flex min-w-0 items-center gap-1.5" title="On all of them: {items.map((x) => x.text).join(', ')}">
          <span class="truncate">{items[0].text}</span>
          {#if items.length > 1}<Badge variant="neutral" size="sm" class="tabular-nums">+{items.length - 1}</Badge>{/if}
        </span>
      {:else}
        <span class="text-faint-foreground">None shared</span>
      {/if}
    </TableCell>
  {/if}
{/snippet}

{#snippet groupRow(group)}
  {@const { fp, rows } = group}
  {@const isOpen = opened.includes(fp)}
  {@const all = rows.every((x) => selected.has(x.v))}
  <TableRow
    data-group={fp}
    data-blocked={rows.every((x) => statusOf(x)?.action === "block") || undefined}
    tabindex={-1}
    class="scroll-my-24 cursor-pointer outline-none [&:focus-visible>td:first-child]:shadow-[inset_2px_0_0_var(--color-ring)] {all ? 'bg-brand/7' : 'focus-visible:bg-nav-hover [@media(hover:hover)]:hover:bg-nav-hover'}"
    onfocusin={() => { cursor = -1; groupAt = fp; }}
    onclick={(e) => { if (!e.target.closest("a, button, label, [data-slot=checkbox]")) setOpen(fp, !isOpen); }}
  >
    <TableCell class="cursor-default ps-4! pe-0! md:ps-5!">
      <Checkbox label="Select the {rows.length} accounts on {pawName(fp)}" checked={all} indeterminate={!all && rows.some((x) => selected.has(x.v))} onchange={(on) => pickGroup(group, on)} />
    </TableCell>
    <TableCell class="max-w-0">
      <span class="flex min-w-0 items-center gap-2.5">
        <span class="grid size-6 shrink-0 place-items-center text-muted-foreground"><Icon name="user" size={16} /></span>
        <span class="truncate font-medium tabular-nums" title="{nf.format(rows.length)} users last seen on {pawName(fp)}{pages > 1 ? ', on this page' : ''}">{nf.format(rows.length)} users</span>
        <button type="button" class="ms-auto -me-1.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-expanded={isOpen} aria-label="Show users on {pawName(fp)}" onclick={() => setOpen(fp, !isOpen)}><Icon name="right" size={14} class="chevron {isOpen ? 'rotate-90' : ''}" /></button>
      </span>
    </TableCell>
    {#each columns as [id, , , hide = ""] (id)}
      {#if id === "signals" && showLists}<TableCell class={wide}></TableCell>{/if}
      {@render groupCell(rows, id, hide)}
    {/each}
    <TableCell class="pe-4! text-end whitespace-nowrap text-muted-foreground tabular-nums md:pe-5!">{ago(Math.max(...rows.map((x) => x.last)))}</TableCell>
  </TableRow>
{/snippet}

{#snippet lead()}
  {#if allPicked && data && data.total > pageRows.length && selected.size < Math.min(data.total, SELECT_MAX)}
    <Button size="sm" variant="ghost" disabled={gathering} onclick={selectEvery}>
      Select all {nf.format(Math.min(data.total, SELECT_MAX))}
    </Button>
  {/if}
{/snippet}

<div class="@container flex flex-1 flex-col">
  <div class="relative z-20 flex items-center gap-2 bg-muted px-4 pt-2 pb-1 md:-mt-11 md:px-5 md:pt-13 {data && !data.rows.length && filtered ? 'border-b border-border pb-2' : ''}">
    <div class="min-w-0 flex-1">
      <DataSearch {kind} {filters} query={search} {range} {choices} searching={loading && !!data} onfilter={setFilters} onquery={onSearch} />
    </div>
  </div>

  {#if error && !data}
    <div class="flex flex-1 flex-col px-4 md:px-5">
      <Failed what="{conf.noun[1]}" error={error} onretry={load} />
    </div>
  {:else if data && !data.rows.length && filtered}
    <div class="flex flex-1 flex-col px-4 md:px-5">
      <Empty art="search" variant="filtered" title="No results">
        {emptyText}
        {#snippet action()}
          <Button size="sm" onclick={() => { search = ""; setFilters([]); }}>Clear filters</Button>
        {/snippet}
      </Empty>
    </div>
  {:else}
    <div class="overflow-x-auto @min-[640px]:overflow-x-visible">
      <Table flush class="min-w-[640px] @min-[640px]:overflow-x-visible table-fixed @max-[599px]:min-w-0 text-[13px] [&_[data-slot=table-cell]]:h-13! [&_[data-slot=table-cell]]:px-2.5 [&_[data-slot=table-cell]]:py-0! [&_[data-slot=table-head]]:h-9 [&_[data-slot=table-head]]:px-2.5" aria-keyshortcuts="j k x b s p">
        <TableHeader class="md:@min-[640px]:sticky md:@min-[640px]:top-11 md:@min-[640px]:z-10 md:before:absolute md:before:inset-x-0 md:before:bottom-full md:before:h-11 md:before:bg-muted md:after:pointer-events-none md:after:absolute md:after:inset-x-0 md:after:bottom-0 md:after:h-px md:after:bg-border">
          <TableRow>
            <TableHead class="w-9 ps-4! pe-0! md:w-10 md:ps-5!">
              <Checkbox label="Select every {conf.noun[0]} on this page" disabled={!pageRows.length} checked={allPicked} indeterminate={somePicked} onchange={toggleAll} />
            </TableHead>
            <TableHead>{conf.first}</TableHead>
            {#each columns as [id, text, width, hide = "", sortId] (id)}
              {#if id === "signals" && showLists}<TableHead class="w-32 {wide}">Lists</TableHead>{/if}
              <TableHead class="{width} {hide} {NUMBERS.has(id) ? 'text-end' : ''}" aria-sort={sortId && sort === sortId ? "descending" : undefined}>
                {#if sortId}
                  <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {sort === sortId ? 'text-foreground' : ''} [@media(hover:hover)]:hover:text-foreground" title="Sort by {id === 'device' ? 'number of devices' : text.toLowerCase()}" onpointerenter={() => point({ sort: sortId })} onpointerleave={leave} onclick={() => sortBy(sortId)}>
                    {#if sort === sortId && NUMBERS.has(id)}<Icon name="down" size={12} />{/if}{text}{#if sort === sortId && !NUMBERS.has(id)}<Icon name="down" size={12} />{/if}
                  </button>
                {:else}{text}{/if}
              </TableHead>
            {/each}
            <TableHead class="w-18 pe-4! text-end md:w-22 md:pe-5! @min-[760px]:w-24" aria-sort={sort === "last" ? "descending" : undefined}>
              <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {sort === 'last' ? 'text-foreground' : ''} [@media(hover:hover)]:hover:text-foreground" title="Sort by last seen" onpointerenter={() => point({ sort: "last" })} onpointerleave={leave} onclick={() => sortBy("last")}>
                {#if sort === "last"}<Icon name="down" size={12} />{/if}Last seen
              </button>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody aria-busy={loading}>
            {#each lines.slice(0, drawn.room) as line (line.key)}
              {#if line.group}
                {@render groupRow(line.group)}
              {:else}
              {@const { row, i, nested } = line}
              {@const l = row.latest}
              {@const picked = selected.has(row.v)}
              <tr
                data-slot="table-row"
                transition:move|global={nested}
                data-row={i}
                data-id={row.v}
                data-blocked={statusOf(row)?.action === "block" || undefined}
                tabindex={-1}
                aria-selected={picked}
                class="border-b scroll-my-24 [&:has([aria-expanded=true])]:bg-muted/50 cursor-pointer outline-none [&:focus-visible>td:first-child]:shadow-[inset_2px_0_0_var(--color-ring)] {picked ? 'bg-brand/7 focus-visible:bg-brand/11 [@media(hover:hover)]:hover:bg-brand/11' : 'focus-visible:bg-nav-hover [@media(hover:hover)]:hover:bg-nav-hover'}"
                onfocusin={(e) => { cursor = i; groupAt = null; pointRow(e); }}
                onfocusout={leave}
                onpointerenter={pointRow}
                onpointerleave={leave}
                onmousedown={(e) => { if (e.shiftKey) e.preventDefault(); }}
                onclick={(e) => {
                  if (swallow || e.target.closest("a, button, label, [data-slot=checkbox]")) return;
                  cursor = i;
                  if (e.shiftKey || e.metaKey || e.ctrlKey) {
                    e.preventDefault();
                    pickRow(i, !picked, e.shiftKey);
                    return;
                  }
                  open(row);
                }}
              >
                <TableCell class="cursor-default select-none ps-4! pe-0! md:ps-5!" onpointerdowncapture={(e) => startSweep(e, i)} onclickcapture={(e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); } }}>
                  <Checkbox label="Select {rowName(row)}" checked={picked} onchange={(on) => { pickRow(i, on, shiftPick); shiftPick = false; }} />
                </TableCell>
                <TableCell class="max-w-0">
                  <span class="flex min-w-0 items-center gap-2.5 {nested ? 'ps-8' : ''}" data-peek {@attach entityHover(kind, row.v, { known: { ...l, ...row, label: nameOf(row.v) }, full: true, side: "right" })}>
                    {#if kind === "user"}
                      {@const name = userName(nameOf(row.v), row.v)}
                      {@const detail = userDetail(nameOf(row.v), row.v)}
                      <Avatar text={nameOf(row.v)} account={row.v} lookup={!nameOf(row.v)} />
                      <span class="flex min-w-0 flex-col justify-center gap-0.5 leading-tight">
                        <a href={hrefOf(row)} data-name class="truncate font-medium @max-[599px]:line-clamp-2 @max-[599px]:whitespace-normal @max-[599px]:[overflow-wrap:anywhere] {linkCls}">{name.split("@")[0]}{#if name.includes("@")}<wbr class="@min-[600px]:hidden" />@{name.split("@").slice(1).join("@")}{/if}</a>
                        {#if detail}<span class="truncate text-xs text-muted-foreground @max-[599px]:hidden">{detail}</span>{/if}
                      </span>
                    {:else if kind === "device"}
                      <DeviceIcon device={l} />
                      <span class="flex min-w-0 flex-col justify-center gap-0.5 leading-tight">
                        <a href={hrefOf(row)} data-name class="truncate font-medium {linkCls}">{pawName(row.v)}</a>
                      </span>
                    {:else}
                      {#if flagUrl(l.country)}<img src={flagUrl(l.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover @min-[1180px]:hidden" />{/if}
                      <span class="flex min-w-0 flex-col justify-center gap-0.5 leading-tight">
                        <a href={hrefOf(row)} data-name class="truncate font-medium tabular-nums {linkCls}">{row.v}</a>
                        {#if l.org}<span class="truncate text-xs text-muted-foreground @max-[599px]:hidden">{l.org}</span>{/if}
                      </span>
                    {/if}
                    {@render status(row)}
                  </span>
                </TableCell>
                {#each columns as [id, , , hide = ""] (id)}
                  {#if id === "signals" && showLists}
                    {@const names = row.lists.filter(shownList)}
                    <TableCell class="max-w-0 {wide}">
                      <span class="block truncate text-muted-foreground" title={names.map((x) => x.name).join(", ")}>
                        {#each names as x, j (x.id)}{j ? ", " : ""}<a href={pageHref(`/keys/${sk}/lists/${x.id}`)} class={linkCls}>{x.name}</a>{/each}
                      </span>
                    </TableCell>
                  {/if}
                  {@render cell(row, id, hide)}
                {/each}
                <TableCell class="pe-4! text-end whitespace-nowrap text-muted-foreground tabular-nums md:pe-5!" title="Last seen {new Date(row.last).toLocaleString(locale)}, first seen {new Date(row.first).toLocaleString(locale)}">{ago(row.last)}</TableCell>
              </tr>
              {/if}
            {/each}
            {#if drawn.room < lines.length}<tr aria-hidden="true"><td class="p-0" colspan="99" style:height="{(lines.length - drawn.room) * 52}px"></td></tr>{/if}
        </TableBody>
      </Table>
    </div>

    {#if data && !data.rows.length}
      <div class="flex flex-1 flex-col px-4 md:px-5">
        <Empty art={{ user: "people", device: "devices", ip: "location" }[kind]} title="No {conf.noun[1]} yet">{emptyText}</Empty>
      </div>
    {:else if data}
      <div class="flex items-center gap-3 border-t border-border px-4 py-2 text-[13px] md:px-5">
        <span role="status" class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)} {data.total === 1 ? conf.noun[0] : conf.noun[1]}</span>
        {#if pages > 1}
          <Pagination class="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious disabled={page <= 1} onpointerenter={() => page > 1 && warm(pathOf(page - 1))} onclick={() => turn(-1)} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext disabled={page >= pages} onpointerenter={() => page < pages && warm(pathOf(page + 1))} onclick={() => turn(1)} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        {/if}
      </div>
    {/if}
  {/if}

  {#if selected.size}
    <SelectionBar
      label="{pickedName} selected"
      {busy}
      {lead}
      onblock={() => act("block")}
      onchallenge={() => act("challenge")}
      onallow={() => act("allow")}
      onunblock={pickedHeld.length ? clearPicked : undefined}
      unblockText={pickedHeld.every((r) => statusOf(r).action === "allow") ? "Remove safe mark" : "Unblock"}
      onflag={() => flagRows()}
      flagged={pickedRows.every(flaggedOf)}
      onadd={() => (adding = true)}
      onexport={exportPicked}
      onclear={() => selected.clear()}
      more={pickedLists.length ? removeMenu : undefined}
    />
  {/if}
</div>

{#snippet removeMenu()}
  <MenuLabel>Remove from</MenuLabel>
  {#each pickedLists as l (l.id)}
    <MenuItem onselect={() => removeFrom(l)}>{l.name}</MenuItem>
  {/each}
{/snippet}

<style>
  :global([data-blocked]) > :global(td:not(:first-child)) {
    filter: grayscale(1);
    opacity: 0.6;
  }

  :global([data-blocked]:is(:hover, :focus-within)) > :global(td:not(:first-child)) {
    opacity: 1;
  }

  :global([data-blocked]) [data-name] {
    text-decoration-line: line-through;
  }
</style>
