<script>
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import {
  Button,
  Dialog,
  Empty,
  Field,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageHeader,
  RangePicker,
  Skeleton,
} from "../../components/cap/index.js";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
  SlidingTabs,
} from "../../components/ui/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { fetchRules, loadCatalog } from "../../lib/catalog.svelte.js";
import { samples } from "../../lib/samples.js";
import {
  app,
  hasGeoSource,
  navigate,
  pageHref,
  setQuery,
  toQuery,
} from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import AccountListDialog from "../accounts/AccountListDialog.svelte";
import { applyBlocks, openBlock } from "../accounts/blocking.svelte.js";
import LocationMap from "../accounts/LocationMap.svelte";
import { LIST_KINDS } from "../accounts/lists.svelte.js";
import { rangeIn, setAccountRange } from "../accounts/range.svelte.js";
import SelectionBar from "../accounts/SelectionBar.svelte";
import { downloadCsv } from "../accounts/selection.js";
import EventDrawer from "../events/EventDrawer.svelte";
import EventsTable from "./EventsTable.svelte";
import ExploreChart from "./ExploreChart.svelte";
import ExploreDrawer from "./ExploreDrawer.svelte";
import ExploreHeatmap from "./ExploreHeatmap.svelte";
import ExploreTop from "./ExploreTop.svelte";
import FilterBar from "./FilterBar.svelte";
import {
  COLUMNS,
  countActive,
  DEFAULT_COLUMNS,
  emptyRoot,
  FIELD_LABELS,
  fromTree,
  GROUPS,
  leafFromFilter,
  lowerLabel,
  RANGES,
  toTree,
  uid,
  valueLabel,
} from "./fields.js";
import GroupsTable from "./GroupsTable.svelte";
import { loadViews, savedViews, saveViews } from "./views.svelte.js";

const OUTCOME_COLORS = {
  pass: "var(--chart-2)",
  challenge: "var(--warning)",
  block: "var(--destructive)",
  fail: "var(--muted-foreground)",
  limit: "var(--violet)",
};

const sk = app.key.siteKey;
const PAGE = 50;
const TOP_DIMS = new Set([
  "country",
  "city",
  "asn",
  "asn_org",
  "ip",
  "browser",
  "os",
  "platform",
  "origin",
  "lang",
  "reason",
  "verdict",
  "agent",
  "rule",
  "fp",
  "flag",
  "action",
]);

const CHART_SAMPLES = {
  top: {
    kind: "top",
    field: "country",
    rows: [
      ["US", 40],
      ["DE", 26],
      ["BR", 17],
      ["IN", 11],
      ["PT", 6],
    ].map(([value, n]) => ({ value, n })),
    other: 0,
  },
  geo: { kind: "geo", countries: [{ v: "US", n: 1 }] },
  heatmap: {
    kind: "heatmap",
    cells: Array.from({ length: 168 }, (_, i) =>
      Math.round(8 * Math.sin(((i % 24) / 24) * Math.PI) ** 2),
    ),
  },
};

const CHART_SAMPLE = {
  series: {
    bucket: 900_000,
    keys: [],
    points: Array.from({ length: 48 }, (_, i) => ({
      b: 1_700_000_000_000 + i * 900_000,
      n: 6 + Math.round(5 * Math.sin(i / 4) ** 2),
      parts: {},
      other: 0,
    })),
  },
};

const SCOPES = {
  account: {
    label: "Account events",
    hint: "Logins, registrations and the other events your server sends",
  },
  all: {
    label: "All events",
    hint: "Account events plus widget challenges and server token checks",
  },
};
const SCOPE_LEAF = { field: "type", op: "eq", value: "account" };
const CAPTCHA_ONLY = new Set([
  "type",
  "protocol",
  "verdict",
  "agent",
  "agent_confidence",
  "origin",
]);
const SPLIT_GROUPS = [
  ["Event", ["action", "outcome", "rule", "signal", "reason"]],
  ["Location and network", ["country", "city", "asn_org", "asn", "ip"]],
  ["User and device", ["account", "fp", "browser", "os", "platform", "lang"]],
];

const isScopeLeaf = (i) =>
  !i.items &&
  !i.off &&
  i.field === "type" &&
  i.op === "eq" &&
  i.value === "account";

const splitScope = (tree) => {
  const r = fromTree(tree);
  const at = r.join === "and" ? r.items.findIndex(isScopeLeaf) : -1;
  if (at < 0) return { scope: "all", root: r };
  r.items.splice(at, 1);
  const only = r.items.length === 1 && r.items[0].items && !r.items[0].off;
  return { scope: "account", root: only ? r.items[0] : r };
};

let schema = $state(null);
let scope = $state("account");
let root = $state(emptyRoot());
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let custom = $state(null);
let group = $state("none");
let columns = $state([...DEFAULT_COLUMNS]);
let chart = $state("bar");
let splitField = $state("outcome");
let splitLimit = $state("5");
let sort = $state("events");
let page = $state(0);
let data = $state(null);
let loading = $state(true);
let error = $state(null);
let rules = $state({});
let viewId = $state(null);
let saving = $state(false);
let saveOpen = $state(false);
let saveName = $state("");
let saveError = $state("");
let drawerOpen = $state(false);
let drawerId = $state(null);
let seq = 0;
let adding = $state(false);
let busy = $state(false);
let everything = $state(false);
let who = $state("user");
const selected = new SvelteSet();

const nf = new Intl.NumberFormat();
const view = $derived(savedViews.list.find((v) => v.id === viewId) ?? null);
const fields = $derived(schema?.fields ?? []);
const splitGroups = $derived.by(() => {
  const have = new Set(schema?.splits ?? []);
  const known = new Set(SPLIT_GROUPS.flatMap(([, ids]) => ids));
  const rest = [...have].filter(
    (id) => !known.has(id) && !(scope === "account" && CAPTCHA_ONLY.has(id)),
  );
  return [
    ...SPLIT_GROUPS.map(([label, ids]) => [
      label,
      ids.filter(
        (id) =>
          have.has(id) &&
          (hasGeoSource() ||
            !["country", "city", "asn_org", "asn"].includes(id)),
      ),
    ]),
    ["More fields", rest],
  ].filter(([, ids]) => ids.length);
});
const rangeInfo = $derived(RANGES.find((r) => r.id === range) ?? RANGES[1]);
const active = $derived(countActive(root));
const userTree = $derived(toTree(root));
const tree = $derived.by(() => {
  if (scope !== "account") return userTree;
  if (!userTree) return { $and: [SCOPE_LEAF] };
  if (userTree.$and && !userTree.off)
    return { $and: [SCOPE_LEAF, ...userTree.$and] };
  return { $and: [SCOPE_LEAF, userTree] };
});

const CHART_TABS = [
  { id: "time", label: "Over time" },
  { id: "top", label: "Top values" },
  { id: "geo", label: "Map" },
  { id: "heatmap", label: "By hour" },
];

const body = () => ({
  range: custom ? { from: custom.from, to: custom.to } : range,
  filters: tree,
  groupBy: group === "none" ? null : group,
  split: splitField ? { field: splitField, limit: Number(splitLimit) } : null,
  sort,
  page,
  pageSize: PAGE,
  chart: chart === "bar" || chart === "line" ? "series" : chart,
  ...(chart === "heatmap" && {
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }),
});

async function load() {
  const my = ++seq;
  const by = group;
  loading = true;
  const res = await api("POST", `/keys/${sk}/explore`, body());
  if (my !== seq) return;
  loading = false;
  if (!res || res.error) {
    error = res?.error ?? "Couldn't load events";
    return;
  }
  error = null;
  selected.clear();
  data = { ...res, by };
  const hashes =
    by === "account"
      ? res.rows.map((r) => r.value)
      : res.rows.map((r) => r.account).filter(Boolean);
  if (hashes.length) wantLabels(sk, hashes);
}

const refresh = () => {
  page = 0;
  everything = false;
  load();
};

const span = () => ({
  range: custom ? undefined : range,
  from: custom?.from,
  to: custom?.to,
});

const suggest = async (field, q = "") => {
  if (field === "account") {
    const res = await api(
      "GET",
      `/keys/${sk}/entities/user${qs({ ...span(), search: q || undefined, sort: "events", limit: 30 })}`,
    );
    const rows = res?.error ? [] : (res?.rows ?? []);
    if (res?.labels) Object.assign(accountLabels, res.labels);
    wantLabels(
      sk,
      rows.map((r) => r.v),
    );
    return rows.map((r) => ({ value: r.v, n: r.events }));
  }
  const dim = field === "signal" ? "flag" : field;
  if (!TOP_DIMS.has(dim)) return [];
  const res = await api(
    "GET",
    `/keys/${sk}/analytics/top${qs({ ...span(), dims: dim, limit: 40 })}`,
  );
  const rows = res?.error ? [] : (res?.[dim] ?? []);
  if (field === "signal")
    return rows
      .filter((r) => String(r.value).startsWith("signal:"))
      .map((r) => ({ value: String(r.value).slice(7), n: r.n }));
  if (field === "rule")
    return rows.map((r) => ({ ...r, label: rules[r.value] }));
  return rows;
};

const addFilter = (field, value, neg = false) => {
  const leaf = { id: uid(), field, op: neg ? "neq" : "eq", value };
  if (root.join === "or" && root.items.length)
    root = { id: uid(), join: "and", items: [root, leaf] };
  else root.items.push(leaf);
  refresh();
};

const DIRECTORY = { account: "users", fp: "devices", ip: "ips" };
const ENTITY = { account: "user", fp: "device", ip: "ip" };
const COLUMN = { user: "account", device: "fp", ip: "ip" };
const NOUNS = {
  user: ["user", "users"],
  device: ["device", "devices"],
  ip: ["IP", "IPs"],
};
const COLLECT_CAP = 5000;
const rowKey = (r) => (data?.by === "none" ? r.id : r.value);
const fixed = $derived(ENTITY[data?.by]);
const entity = $derived(fixed ?? who);
const rowNoun = $derived(
  data?.by === "none"
    ? ["event", "events"]
    : [
        lowerLabel(GROUPS[data?.by]?.one ?? "row"),
        lowerLabel(GROUPS[data?.by]?.label ?? "rows"),
      ],
);
const isPicked = (key) => everything || selected.has(key);
const pageState = $derived.by(() => {
  const rows = data?.rows ?? [];
  if (everything) return "all";
  const n = rows.filter((r) => selected.has(rowKey(r))).length;
  return !n ? "none" : n === rows.length ? "all" : "some";
});
const pickRow = (key, on) => {
  if (everything) {
    everything = false;
    for (const r of data.rows) selected.add(rowKey(r));
  }
  if (on) selected.add(key);
  else selected.delete(key);
};
const pickPage = (on) => {
  everything = false;
  if (!on) selected.clear();
  else for (const r of data?.rows ?? []) selected.add(rowKey(r));
};
const clearPick = () => {
  everything = false;
  selected.clear();
};
const scopeRange = () =>
  custom ? { from: custom.from, to: custom.to } : range;
const scoped = () => {
  if (everything) return tree;
  const leaf = {
    field: data.by === "none" ? "id" : data.by,
    op: "in",
    value: [...selected],
  };
  if (!tree) return { $and: [leaf] };
  if (tree.$and && !tree.off) return { $and: [...tree.$and, leaf] };
  return { $and: [tree, leaf] };
};
const direct = $derived(!everything && !!fixed);
const pickedName = $derived.by(() => {
  if (everything)
    return `All ${nf.format(data?.total ?? 0)} matching ${rowNoun[data?.total === 1 ? 0 : 1]}`;
  if (
    selected.size === 1 &&
    fixed === "user" &&
    accountLabels[[...selected][0]]
  )
    return accountLabels[[...selected][0]];
  return `${nf.format(selected.size)} ${rowNoun[selected.size === 1 ? 0 : 1]}`;
});
const subject = $derived(
  direct
    ? pickedName
    : everything
      ? `every ${NOUNS[entity][0]} in these ${rowNoun[1]}`
      : `the ${NOUNS[entity][1]} in ${selected.size === 1 ? `this ${rowNoun[0]}` : `${nf.format(selected.size)} ${rowNoun[1]}`}`,
);
const afterPick = () => {
  clearPick();
  load();
};
const blockPicked = (action) =>
  openBlock(
    direct
      ? {
          siteKey: sk,
          action,
          targets: [...selected].map((value) => ({ kind: fixed, value })),
          name: pickedName,
          onapplied: afterPick,
        }
      : {
          siteKey: sk,
          action,
          entity,
          filter: scoped(),
          range: scopeRange(),
          name: subject,
          within: everything
            ? undefined
            : `the selected ${rowNoun[selected.size === 1 ? 0 : 1]}`,
          onapplied: afterPick,
        },
  );
const unblockPicked = async () => {
  busy = true;
  await applyBlocks(
    sk,
    direct
      ? {
          action: "unblock",
          targets: [...selected].map((value) => ({ kind: fixed, value })),
        }
      : { action: "unblock", entity, filter: scoped(), range: scopeRange() },
    { onapplied: afterPick },
  );
  busy = false;
};
const collect = async () => {
  if (direct) return (data?.rows ?? []).filter((r) => selected.has(r.value));
  const out = [];
  const filters = scoped();
  for (let p = 0; out.length < COLLECT_CAP; p++) {
    const res = await api("POST", `/keys/${sk}/explore`, {
      range: scopeRange(),
      filters,
      groupBy: COLUMN[entity],
      sort: "events",
      page: p,
      pageSize: 200,
      chart: null,
    });
    if (!res || res.error) {
      toast(res?.error ?? `Couldn't load the ${NOUNS[entity][1]}`, "error");
      return null;
    }
    out.push(...res.rows);
    if (res.rows.length < 200 || out.length >= res.total) break;
  }
  return out.slice(0, COLLECT_CAP);
};
let picks = $state(null);
const addPicked = async () => {
  busy = true;
  const rows = await collect();
  busy = false;
  if (!rows) return;
  if (!rows.length) {
    toast(`No ${NOUNS[entity][1]} in this selection`, "error");
    return;
  }
  picks = {
    values: rows.map((r) => r.value),
    name: direct
      ? pickedName
      : `${nf.format(rows.length)} ${NOUNS[entity][rows.length === 1 ? 0 : 1]}`,
  };
  adding = true;
};
const exportPicked = async () => {
  busy = true;
  const rows = await collect();
  busy = false;
  if (!rows?.length) return;
  downloadCsv(
    `cap-${entity}s-selected.csv`,
    [
      entity,
      ...(entity === "user" ? ["email"] : []),
      "takeover",
      "abuse",
      "bot",
      "events",
      "last_seen",
    ],
    rows.map((r) => [
      r.value,
      ...(entity === "user" ? [accountLabels[r.value] ?? ""] : []),
      r.scores?.ato,
      r.scores?.abuse,
      r.scores?.bot,
      r.events,
      new Date(r.last).toISOString(),
    ]),
  );
};
const SORT_TEXT = {
  events: "most events",
  users: "most users",
  devices: "most devices",
  ips: "most IPs",
  last: "most recent",
  ato: "latest takeover score",
  abuse: "latest abuse score",
};

const showGroup = (field, value) => {
  group = "none";
  addFilter(field, value);
};

const applyView = (v) => {
  viewId = v.id;
  savedViews.active = v.id;
  ({ scope, root } = splitScope(v.filters));
  group = v.groupBy && GROUPS[v.groupBy] ? v.groupBy : "none";
  columns = v.columns?.filter((c) => COLUMNS[c]).length
    ? v.columns.filter((c) => COLUMNS[c])
    : [...DEFAULT_COLUMNS];
  range =
    typeof v.range === "string" && RANGES.some((r) => r.id === v.range)
      ? v.range
      : rangeIn(RANGES);
  custom = null;
  splitField = v.split?.field ?? "";
  splitLimit = String(v.split?.limit ?? 5);
  chart = ["line", "top", "geo", "heatmap"].includes(v.chart) ? v.chart : "bar";
  sort = "events";
  markSaved();
  refresh();
};

const CHARTS = ["bar", "line", "top", "geo", "heatmap"];
let written = app.route.query ?? "";
let synced = $state(false);

const parseTree = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const applyQuery = (query) => {
  const q = new URLSearchParams(query);
  const v = savedViews.list.find((x) => x.id === q.get("view"));
  if (v) {
    if (v.id !== viewId) applyView(v);
    return;
  }
  if (viewId) {
    columns = [...DEFAULT_COLUMNS];
    splitField = "outcome";
  }
  viewId = null;
  savedViews.active = null;
  const leaves = q
    .getAll("f")
    .filter((f) => /^-?[a-z_]+:./.test(f))
    .map(leafFromFilter);
  const named = q.get("scope");
  scope = ["all", "account"].includes(named)
    ? named
    : leaves.some((l) => l.field === "type" && !isScopeLeaf(l))
      ? "all"
      : "account";
  root = q.has("tree")
    ? fromTree(parseTree(q.get("tree")))
    : { id: uid(), join: "and", items: leaves.filter((l) => !isScopeLeaf(l)) };
  const from = Number(q.get("from"));
  const to = Number(q.get("to"));
  custom = from && to > from ? { from, to } : null;
  range = RANGES.some((r) => r.id === q.get("range"))
    ? q.get("range")
    : rangeIn(RANGES);
  group = GROUPS[q.get("group")] ? q.get("group") : "none";
  chart = CHARTS.includes(q.get("chart")) ? q.get("chart") : "bar";
  refresh();
};

const token = (l) => {
  if (l.items || l.off || l.value == null || l.value === "") return null;
  const t = `${l.op === "neq" || l.op === "nin" ? "-" : ""}${l.field}:${[l.value].flat().join(",")}`;
  const back = leafFromFilter(t);
  return back.field === l.field &&
    back.op === l.op &&
    String(back.value) === String(l.value)
    ? t
    : null;
};

const encodeQuery = () => {
  if (view && !dirty) return toQuery([["view", view.id]]);
  const flat = root.join === "and" && !root.off ? root.items.map(token) : null;
  const entries = flat?.every(Boolean)
    ? flat.map((t) => ["f", t])
    : [["tree", JSON.stringify(toTree(root))]];
  const guess =
    flat?.every(Boolean) &&
    root.items.some((l) => l.field === "type" && !isScopeLeaf(l))
      ? "all"
      : "account";
  if (scope !== guess) entries.push(["scope", scope]);
  if (custom) entries.push(["from", custom.from], ["to", custom.to]);
  else entries.push(["range", range]);
  if (group !== "none") entries.push(["group", group]);
  if (chart !== "bar") entries.push(["chart", chart]);
  return toQuery(entries);
};

async function start() {
  const wanted = savedViews.pending ?? new URLSearchParams(written).get("view");
  savedViews.pending = null;
  const [s] = await Promise.all([
    api("GET", `/keys/${sk}/explore/schema`),
    loadCatalog(),
    fetchRules(sk).then((r) => {
      if (Array.isArray(r))
        rules = Object.fromEntries(r.map((x) => [x.id, x.name]));
    }),
    wanted && !(savedViews.siteKey === sk && savedViews.loaded)
      ? loadViews(sk)
      : null,
  ]);
  schema = s?.error ? { fields: [], splits: [] } : s;
  const v = wanted && savedViews.list.find((x) => x.id === wanted);
  if (v) applyView(v);
  else applyQuery(written);
  synced = true;
}
start();

$effect(() => {
  const query = app.route.query ?? "";
  untrack(() => {
    if (!synced || query === written || savedViews.pending) return;
    written = query;
    applyQuery(query);
  });
});

$effect(() => {
  if (!synced) return;
  const query = encodeQuery();
  untrack(() => {
    written = query;
    setQuery(query);
  });
});

$effect(() => {
  const id = savedViews.pending;
  if (!id) return;
  untrack(() => {
    const v = savedViews.list.find((x) => x.id === id);
    savedViews.pending = null;
    if (v) applyView(v);
  });
});

$effect(() => () => {
  if (savedViews.siteKey === sk) savedViews.active = null;
});

const snapshot = () => ({
  filters: tree,
  groupBy: group === "none" ? null : group,
  columns: [...columns],
  range,
  split: splitField ? { field: splitField, limit: Number(splitLimit) } : null,
  chart,
});

let baseline = $state("");
const dirty = $derived(!!view && JSON.stringify(snapshot()) !== baseline);
const markSaved = () => {
  baseline = JSON.stringify(snapshot());
};

async function persist(list, message) {
  saving = true;
  const err = await saveViews(sk, list);
  saving = false;
  if (err) {
    toast(err, "error");
    return false;
  }
  toast(message);
  return true;
}

async function saveNew(e) {
  e?.preventDefault();
  const name = saveName.trim();
  if (!name) {
    saveError = "Give this view a name";
    return;
  }
  if (savedViews.list.length >= 30) {
    saveError = "A key can keep 30 views. Delete one first.";
    return;
  }
  const id = uid();
  const ok = await persist(
    [...savedViews.list, { id, name: name.slice(0, 80), ...snapshot() }],
    `Saved ${name}`,
  );
  if (!ok) return;
  saveOpen = false;
  viewId = id;
  savedViews.active = id;
  markSaved();
}

const updateView = async () => {
  const ok = await persist(
    savedViews.list.map((v) => (v.id === viewId ? { ...v, ...snapshot() } : v)),
    `Updated ${view.name}`,
  );
  if (ok) markSaved();
};

async function deleteView() {
  const name = view.name;
  const ok = await persist(
    savedViews.list.filter((v) => v.id !== viewId),
    `Deleted ${name}`,
  );
  if (!ok) return;
  viewId = null;
  savedViews.active = null;
}

const resetAll = () => {
  root = emptyRoot();
  custom = null;
  refresh();
};

const toggleColumn = (id, on) => {
  columns = on
    ? [...Object.keys(COLUMNS)].filter((c) => c === id || columns.includes(c))
    : columns.filter((c) => c !== id);
};

const splitLabel = $derived((k) =>
  k === "__other"
    ? "Everything else"
    : splitField === "signal" || splitField === "flag"
      ? valueLabel("flag", k)
      : valueLabel(splitField, k, accountLabels),
);

const drawerRow = $derived(
  data?.by === "none"
    ? (data.rows.find((r) => r.id === drawerId) ?? null)
    : null,
);

const stepDrawer = (dir) => {
  const rows = data?.rows ?? [];
  const at = rows.findIndex((r) => r.id === drawerId);
  const next = rows[at + dir];
  if (next) drawerId = next.id;
};

const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);
const emptyText = $derived(
  active
    ? `Nothing in ${rangeInfo.long} matches these filters.`
    : scope === "account"
      ? "They show up once your server reports logins and signups."
      : "They show up once the widget or your server sends them.",
);
</script>


{#snippet toolButton(props, prefix, text, icon)}
  <button
    {...props}
    type="button"
    class="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md ps-2 pe-1.5 text-[13px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.06] [@media(hover:hover)]:hover:bg-foreground/[0.06]"
  >
    {#if icon}<Icon name={icon} size={14} class="text-muted-foreground" />{/if}
    {#if prefix}<span class="text-muted-foreground max-md:sr-only">{prefix}</span>{/if}
    <span class="font-medium">{text}</span>
    <Icon name="selector" size={13} class="text-muted-foreground" />
  </button>
{/snippet}

<PageHeader title={view?.name ?? "Explore"}>
  {#snippet meta()}
    {#if custom}
      <span class="truncate text-muted-foreground" role="status">Showing a slice of {rangeInfo.long}</span>
      <Button size="sm" variant="ghost" class="shrink-0 ps-2" onclick={() => { custom = null; refresh(); }}>
        <Icon name="left" size={13} />
        Back to {rangeInfo.long}
      </Button>
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if view}
      <Menu width="w-52">
        {#snippet trigger(props)}
          <Button {...props} size="md" variant="ghost" class="gap-1.5 pe-3">
            {view.name}
            {#if dirty}<span class="font-normal text-muted-foreground">Edited</span>{/if}
            <Icon name="selector" size={13} class="text-muted-foreground" />
          </Button>
        {/snippet}
        <MenuItem icon="check" onselect={updateView} disabled={saving || !dirty}>{dirty ? "Save changes to this view" : "No changes to save"}</MenuItem>
        <MenuItem icon="plus" onselect={() => { saveName = ""; saveError = ""; saveOpen = true; }}>Save as a new view</MenuItem>
        <MenuSeparator />
        <MenuItem icon="trash" danger onselect={deleteView} disabled={saving}>Delete this view</MenuItem>
      </Menu>
    {:else}
      <Button size="md" variant="ghost" onclick={() => { saveName = ""; saveError = ""; saveOpen = true; }}><span class="max-sm:hidden">Save as view</span><span class="sm:hidden">Save</span></Button>
    {/if}
    <RangePicker
      value={range}
      ranges={RANGES}
      {custom}
      onchange={(id) => {
        range = id;
        custom = null;
        refresh();
      }}
      oncustom={(c) => {
        custom = c;
        refresh();
      }}
    />
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-4 px-4 pt-4 pb-12 md:px-5">
  <div class="flex min-h-9 w-full min-w-0 items-start gap-1 rounded-lg border border-input bg-card p-[3px] dark:bg-input/30">
    <Menu width="w-72" align="start">
      {#snippet trigger(props)}
        <span title={SCOPES[scope].hint} class="flex">{@render toolButton(props, "", SCOPES[scope].label)}</span>
      {/snippet}
      <DropdownMenuRadioGroup
        bind:value={
          () => scope,
          (id) => {
            if (scope === id) return;
            scope = id;
            if (id === "account" && CAPTCHA_ONLY.has(splitField)) splitField = "";
            refresh();
          }
        }
      >
        {#each Object.entries(SCOPES) as [id, s] (id)}
          <DropdownMenuRadioItem value={id}>
            <span class="flex flex-col">
              <span>{s.label}</span>
              <span class="text-xs text-muted-foreground">{s.hint}</span>
            </span>
          </DropdownMenuRadioItem>
        {/each}
      </DropdownMenuRadioGroup>
    </Menu>
    <span class="my-1 h-5 w-px shrink-0 bg-border" aria-hidden="true"></span>
    <div class="min-w-0 flex-1 ps-1">
      {#if schema}
        <FilterBar bind:root fields={scope === "account" ? fields.filter((f) => !CAPTCHA_ONLY.has(f.id)) : fields} {suggest} {rules} onchange={refresh} />
      {:else}
        <div class="h-7"></div>
      {/if}
    </div>
    <Menu width="w-52">
      {#snippet trigger(props)}{@render toolButton(props, "Group by", group === "none" ? "Event" : GROUPS[group].one)}{/snippet}
      <DropdownMenuRadioGroup
        bind:value={
          () => group,
          (v) => {
            if (v === group) return;
            group = v;
            sort = "events";
            refresh();
          }
        }
      >
        {@const geo = hasGeoSource()}
        {#each Object.keys(GROUPS).filter((id) => geo || id === group || (id !== "country" && id !== "asn")) as id (id)}
          <DropdownMenuRadioItem value={id}>{GROUPS[id].one}</DropdownMenuRadioItem>
          {#if id === "none" || id === (geo || group === "country" ? "country" : "ip")}<MenuSeparator />{/if}
        {/each}
      </DropdownMenuRadioGroup>
    </Menu>
    {#if group === "none"}
      <Menu width="w-56">
        {#snippet trigger(props)}
          <button
            {...props}
            type="button"
            class="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.06] max-sm:px-0 max-sm:size-7 max-sm:justify-center [@media(hover:hover)]:hover:bg-foreground/[0.06]"
            aria-label="Columns"
          ><Icon name="sliders" size={14} class="text-muted-foreground sm:hidden" /><span class="max-sm:hidden">Columns</span></button>
        {/snippet}
        {#each [["Shown by default", Object.keys(COLUMNS).filter((id) => DEFAULT_COLUMNS.includes(id) || id === "lists")], ["More columns", Object.keys(COLUMNS).filter((id) => !DEFAULT_COLUMNS.includes(id) && id !== "lists" && !(scope === "account" && CAPTCHA_ONLY.has(COLUMNS[id].field ?? id)))]] as [label, ids] (label)}
          <MenuLabel>{label}</MenuLabel>
          {#each ids as id (id)}
            <DropdownMenuCheckboxItem
              checked={columns.includes(id)}
              closeOnSelect={false}
              disabled={id === "event"}
              onCheckedChange={(on) => toggleColumn(id, on)}
            >{COLUMNS[id].label}</DropdownMenuCheckboxItem>
          {/each}
        {/each}
        <MenuSeparator />
        <MenuItem onselect={() => (columns = [...DEFAULT_COLUMNS])}>Reset columns</MenuItem>
      </Menu>
    {/if}
  </div>

<section class="ex-rows @container -mx-4 -mt-1 -mb-12 flex min-w-0 flex-col md:-mx-5" aria-label="Events">
  <div class="flex min-h-11 flex-wrap items-center gap-x-3 ps-5 pe-3">
    <div class="-mb-px flex min-w-0 self-stretch">
      <SlidingTabs
        label="Chart"
        tabs={CHART_TABS.filter((t) => t.id !== "geo" || chart === "geo" || hasGeoSource())}
        indicator="underline"
        bind:value={
          () => (chart === "bar" || chart === "line" ? "time" : chart),
          (v) => {
            const next = v === "time" ? "bar" : v;
            if (next === chart || (v === "time" && chart === "line")) return;
            chart = next;
            if (!data?.series || v !== "time") load();
          }
        }
        pillClass="bg-foreground"
        tabClass="h-11 px-3 text-sm font-medium"
      />
    </div>
    <div class="ms-auto flex items-center gap-1">
        {#if chart !== "geo" && chart !== "heatmap"}
          <Menu width="w-56">
            {#snippet trigger(props)}{@render toolButton(props, chart === "top" ? "Rank by" : splitField ? "Split by" : "", splitField ? FIELD_LABELS[splitField] ?? splitField : chart === "top" ? FIELD_LABELS[group === "none" ? "action" : group] ?? "Events" : "Split by")}{/snippet}
            <div class="max-h-80 overflow-y-auto">
              <DropdownMenuRadioGroup bind:value={() => splitField, (v) => { splitField = v; load(); }}>
                <DropdownMenuRadioItem value="">{chart === "top" ? FIELD_LABELS[group === "none" ? "action" : group] ?? "Events" : "Nothing"}</DropdownMenuRadioItem>
                {#each splitGroups as [label, ids] (label)}
                  <MenuSeparator />
                  <MenuLabel>{label}</MenuLabel>
                  {#each ids as id (id)}
                    <DropdownMenuRadioItem value={id}>{FIELD_LABELS[id] ?? id}</DropdownMenuRadioItem>
                  {/each}
                {/each}
              </DropdownMenuRadioGroup>
            </div>
          </Menu>
        {/if}
        {#if splitField && (chart === "bar" || chart === "line")}
          <Menu width="w-36">
            {#snippet trigger(props)}{@render toolButton(props, "", `Top ${splitLimit}`)}{/snippet}
            <MenuLabel>Series</MenuLabel>
            <DropdownMenuRadioGroup bind:value={() => splitLimit, (v) => { splitLimit = v; load(); }}>
              {#each ["3", "5", "8", "10"] as n (n)}
                <DropdownMenuRadioItem value={n}>Top {n}</DropdownMenuRadioItem>
              {/each}
            </DropdownMenuRadioGroup>
          </Menu>
        {/if}
        {#if chart === "bar" || chart === "line"}
          <div class="flex items-center" role="group" aria-label="Chart style">
            {#each [["bar", "Bars"], ["line", "Lines"]] as [id, label] (id)}
              <button
                type="button"
                class="flex h-7 shrink-0 cursor-pointer items-center rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring {chart === id ? 'bg-foreground/[0.06] font-medium text-foreground' : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
                aria-pressed={chart === id}
                onclick={() => (chart = id)}
              >{label}</button>
            {/each}
          </div>
        {/if}
    </div>
  </div>
  <div class="px-5 pt-6 pb-3">
  {#if error && !data}
    <p class="py-8 text-center text-sm text-muted-foreground" role="alert">{error}</p>
  {:else if data && !loading && !data.totals.events}
    <p class="grid h-36 place-items-center text-sm text-muted-foreground">Nothing to chart. No events match in {rangeInfo.long}.</p>
  {:else if chart === "bar" || chart === "line"}
    <Skeleton data={data?.series ? data : null} label="Loading chart" sample={CHART_SAMPLE}>
      {#snippet children(d)}
        <ExploreChart
          height={104}
          points={d.series.points}
          keys={d.series.keys}
          bucket={d.series.bucket}
          mode={chart}
          labelOf={splitLabel}
          colorOf={(k) => (splitField === "outcome" ? OUTCOME_COLORS[k] : null)}
          onpick={(from, to) => {
            custom = { from, to };
            refresh();
          }}
        />
      {/snippet}
    </Skeleton>
  {:else}
    <Skeleton data={data?.chart?.kind === chart ? data.chart : null} label="Loading chart" sample={CHART_SAMPLES[chart]}>
      {#snippet children(c)}
        {#if c?.kind === "top"}
          <ExploreTop field={c.field} rows={c.rows} other={c.other} onpick={(field, value) => addFilter(field, value)} />
        {:else if c?.kind === "geo"}
          <LocationMap countries={c.countries} onpick={(code) => addFilter("country", code)} />
        {:else if c}
          <ExploreHeatmap cells={c.cells} tz={c.tz} />
        {/if}
      {/snippet}
    </Skeleton>
  {/if}
  </div>
<div class="border-t border-border">
  {#if error}
    <div class="px-5">
      <Empty art="offline" title="Couldn't load events">
        {error}
        {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
      </Empty>
    </div>
  {:else if !data}
    <Skeleton data={null} sample={samples.events.slice(0, 12)} label="Loading events">
      {#snippet children(rows)}
        <EventsTable {rows} columns={DEFAULT_COLUMNS} siteKey={sk} onfilter={() => {}} onopen={() => {}} />
      {/snippet}
    </Skeleton>
  {:else if !data.rows.length}
    <div class="px-5">
      <Empty art={active ? "search" : "events"} variant={active ? "filtered" : "full"} title={active ? "No results" : scope === "account" ? "No account events yet" : "No events yet"}>
        {emptyText}
        {#snippet action()}
          {#if active || custom}
            <Button size="sm" onclick={resetAll}>Clear filters</Button>
          {:else if scope === "account"}
            <Button size="sm" onclick={() => { scope = "all"; refresh(); }}>Show all events</Button>
          {:else}
            <Button size="sm" onclick={() => navigate({ view: "key", siteKey: sk, tab: "configuration" })}>Set up the widget</Button>
          {/if}
        {/snippet}
      </Empty>
    </div>
  {:else}
    {#if data.by === "none"}
      <EventsTable
        rows={data.rows}
        {columns}
        siteKey={sk}
        {rules}
        busy={loading}
        onfilter={addFilter}
        onopen={(id) => {
          drawerId = id;
          drawerOpen = true;
        }}
        picked={isPicked}
        {pageState}
        onpick={pickRow}
        onpickpage={pickPage}
      />
    {:else}
      <GroupsTable
        rows={data.rows}
        groupBy={data.by}
        siteKey={sk}
        {rules}
        {sort}
        busy={loading}
        onfilter={showGroup}
        onexclude={(field, value) => addFilter(field, value, true)}
        onsort={(s) => {
          sort = s;
          refresh();
        }}
        picked={isPicked}
        {pageState}
        onpick={pickRow}
        onpickpage={pickPage}
      />
    {/if}

    <div class="flex items-center gap-3 py-2 ps-5 pe-3 text-[13px]">
      <span class="me-auto text-muted-foreground tabular-nums">
        {nf.format(page * PAGE + 1)} to {nf.format(page * PAGE + data.rows.length)} of {nf.format(data.total)}{data.by === "none" ? "" : ` ${lowerLabel(GROUPS[data.by].label)}, sorted by ${SORT_TEXT[sort] ?? "most events"}`}
      </span>
      {#if data.by !== "none" && DIRECTORY[data.by]}
        <a href={pageHref(`/keys/${sk}/${DIRECTORY[data.by]}`)} class="rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">Browse every {lowerLabel(GROUPS[data.by].one)}</a>
      {/if}
      {#if pages > 1}
      <Pagination class="mx-0 w-auto">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious disabled={!page || loading} onclick={() => { page -= 1; load(); }} />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext disabled={page + 1 >= pages || loading} onclick={() => { page += 1; load(); }} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
      {/if}
    </div>
  {/if}

  {#if data && (selected.size || everything)}
    <SelectionBar
      label={everything ? pickedName : `${pickedName} selected`}
      {busy}
      onblock={() => blockPicked("block")}
      onchallenge={() => blockPicked("challenge")}
      onunblock={unblockPicked}
      onadd={addPicked}
      onexport={exportPicked}
      onclear={clearPick}
    >
      {#snippet lead()}
        {#if !everything && data.total > selected.size}
          <Button size="sm" variant="ghost" class="text-muted-foreground tabular-nums" onclick={() => (everything = true)}>Select all {nf.format(data.total)}</Button>
        {/if}
        {#if !fixed}
          <Menu side="top" align="start" width="w-44">
            {#snippet trigger(props)}
              <Button {...props} size="sm" variant="ghost" class="gap-1.5 pe-1.5">
                <span class="text-muted-foreground">Act on</span>
                {NOUNS[who][1]}
                <Icon name="selector" size={13} class="text-muted-foreground" />
              </Button>
            {/snippet}
            <DropdownMenuRadioGroup bind:value={who}>
              {#each Object.entries(NOUNS) as [id, [, many]] (id)}
                <DropdownMenuRadioItem value={id}>Their {many}</DropdownMenuRadioItem>
              {/each}
            </DropdownMenuRadioGroup>
          </Menu>
        {/if}
      {/snippet}
    </SelectionBar>
  {/if}
</div>
</section>
</div>

{#if adding && picks}
  <AccountListDialog
    kind={LIST_KINDS[entity]}
    values={picks.values}
    name={picks.name}
    onclose={() => {
      adding = false;
      picks = null;
    }}
    onadded={afterPick}
  />
{/if}

<Dialog bind:open={saveOpen} title="Save as view" description="Keeps these filters, range, grouping, chart and columns in the sidebar.">
  <form id="exSave" class="flex flex-col gap-4" onsubmit={saveNew}>
    <Field label="Name" for="exSaveName" error={saveError}>
      <Input id="exSaveName" bind:value={saveName} maxlength="80" autocomplete="off" invalid={!!saveError} aria-describedby={saveError ? "exSaveName-error" : undefined} />
    </Field>
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (saveOpen = false)}>Cancel</Button>
    <Button variant="primary" type="submit" form="exSave" loading={saving}>Save view</Button>
  {/snippet}
</Dialog>

{#if drawerRow && drawerRow.type !== "account"}
  <EventDrawer
    bind:open={drawerOpen}
    id={drawerId}
    siteKey={sk}
    onopen={(id) => (drawerId = id)}
    onstep={() => {}}
    onfilter={(f) => {
      drawerOpen = false;
      const leaf = leafFromFilter(f);
      addFilter(leaf.field, leaf.value, leaf.op === "neq");
    }}
  />
{:else}
  <ExploreDrawer
    bind:open={drawerOpen}
    id={drawerId}
    row={drawerRow}
    {rules}
    siteKey={sk}
    onstep={data?.by === "none" && data.rows.length > 1 ? stepDrawer : null}
    onfilter={(field, value, neg) => {
      drawerOpen = false;
      addFilter(field, value, neg);
    }}
  />
{/if}

<style>
  .ex-rows :global([data-slot="table-container"]) {
    border: 0;
    border-radius: 0;
  }

  .ex-rows :global([data-slot="table-head"]) {
    padding-inline: 0.5rem;
  }

  .ex-rows :global([data-slot="table-cell"]) {
    height: 3.25rem;
    padding: 0.375rem 0.5rem;
    font-size: 0.875rem;
    vertical-align: middle;
  }

  .ex-rows :global(tr.ex-day > [data-slot="table-cell"]) {
    height: 2rem;
    padding-block: 0;
    font-size: 0.75rem;
  }

  .ex-rows :global(:is([data-slot="table-head"], [data-slot="table-cell"]):first-child) {
    padding-inline-start: 1.25rem;
  }

  .ex-rows :global(:is([data-slot="table-head"], [data-slot="table-cell"]):last-child) {
    padding-inline-end: 1.25rem;
  }

  .ex-rows :global([data-slot="table-row"]) {
    border-color: color-mix(in oklab, var(--border) 70%, transparent);
  }
</style>
