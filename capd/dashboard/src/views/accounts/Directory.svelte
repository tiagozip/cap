<script>
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Checkbox,
  Empty,
  Icon,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageHeader,
  RangePicker,
  ScoreRing,
  Table,
  toast,
} from "../../components/cap/index.js";
import {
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
import { api, authHeader, qs, url } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import {
  app,
  navigate,
  pageHref,
  pageQuery,
  swap,
} from "../../lib/state.svelte.js";
import { humanize, signalName } from "../explore/fields.js";
import { PEOPLE_KINDS } from "../keyTabs.js";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import {
  ACTION_TEXT,
  applyBlocks,
  blockSummary,
  ENTITY_KINDS,
  isKeyList,
  openBlock,
  reviewSummary,
  STATUS_TEXT,
  statusOf,
} from "./blocking.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import {
  entityLists,
  hashList,
  KIND_TABS,
  LIST_KINDS,
  loadEntityLists,
  setListFilter,
} from "./lists.svelte.js";
import PeopleSearch from "./PeopleSearch.svelte";
import {
  deviceName,
  openDevice,
  openIp,
  openUser,
  RANGES,
  topScore,
  userDetail,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv } from "./selection.js";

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
  ["denied", "Denied"],
  ["failed", "Failed logins"],
];

const PRESET_HINTS = {
  risky: "A takeover or abuse score of 70 or more",
  new: "First seen in this range",
  challenged: "Cap asked for a code at least once",
  denied: "A rule denied at least one event",
  failed: "At least one failed login",
};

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

const PAGE = 50;
const SELECT_MAX = 1000;
const conf = KINDS[kind];
const tab = KIND_TABS[kind];
const sk = app.key.siteKey;
const nf = new Intl.NumberFormat();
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
let query = $state(search);
let page = $state(1);
let data = $state(null);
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
let adding = $state(false);
let busy = $state(false);
let exporting = $state(false);
let gathering = $state(false);
let waiting = $state(null);

$effect(() => {
  const asked = range;
  api("GET", `/keys/${sk}/review${qs({ range: asked, limit: 1 })}`).then(
    (r) => {
      if (asked === range && typeof r?.total === "number") waiting = r.total;
    },
  );
});

$effect(() => {
  if (entityLists.siteKey !== sk) untrack(() => loadEntityLists(sk));
});

$effect(() => {
  const q = new URLSearchParams();
  if (list) q.set("list", list);
  if (preset !== "all") q.set("preset", preset);
  if (sort !== "risk") q.set("sort", sort);
  if (search) q.set("q", search);
  const next = `/keys/${sk}/${tab}${q.size ? `?${q}` : ""}`;
  swap(next);
});

const pickList = (id) => {
  page = 1;
  setListFilter(sk, tab, id);
};

const listOptions = $derived([
  ["", "Any list"],
  ["none", "Not on a list"],
  ...entityLists.list
    .filter((l) => l.counts[kind] || !l.count || l.id === list)
    .map((l) => [l.id, `On ${l.name}`]),
  ...(list && list !== "none" && !entityLists.list.some((l) => l.id === list)
    ? [[list, "On a deleted list"]]
    : []),
]);
const listName = $derived(entityLists.list.find((l) => l.id === list)?.name);
const pageRows = $derived(data?.rows ?? []);
const allPicked = $derived(
  pageRows.length > 0 && pageRows.every((r) => selected.has(r.v)),
);
const somePicked = $derived(
  !allPicked && pageRows.some((r) => selected.has(r.v)),
);
const pickedRows = $derived(
  [...selected].map((v) => known.get(v)).filter(Boolean),
);
const pickedLists = $derived(
  [
    ...new Map(
      pickedRows.flatMap((r) => r.lists).map((l) => [l.id, l]),
    ).values(),
  ]
    .filter((l) => !isKeyList(sk, l.id))
    .sort((a, b) => a.name.localeCompare(b.name)),
);
const labels = new SvelteMap();
const nameOf = (account) => labels.get(account) ?? null;
const countName = (values) =>
  values.length === 1
    ? (kind === "user" && nameOf(values[0])) || `1 ${conf.noun[0]}`
    : `${nf.format(values.length)} ${conf.noun[1]}`;
const pickedName = $derived(countName([...selected]));
const pickedHeld = $derived(pickedRows.filter((r) => statusOf(sk, r)));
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

const toggleAll = (on) => {
  for (const r of pageRows) toggle(r.v, on);
};

async function selectEvery() {
  if (gathering || !data) return;
  gathering = true;
  const last = Math.min(Math.ceil(data.total / 100), SELECT_MAX / 100);
  for (let p = 1; p <= last; p++) {
    const res = await api(
      "GET",
      `/keys/${sk}/entities/${kind}${qs({ range, preset, sort, search, list, page: p, limit: 100 })}`,
    );
    if (!res?.rows) {
      toast(res?.error || `Couldn't select every ${conf.noun[0]}`, "error");
      break;
    }
    for (const [k, v] of Object.entries(res.labels ?? {})) labels.set(k, v);
    for (const r of res.rows) {
      known.set(r.v, r);
      selected.add(r.v);
    }
    if (res.rows.length < 100) break;
  }
  gathering = false;
}

const targetsOf = (rows) =>
  rows.map((r) => ({ kind: ENTITY_KINDS[kind], value: r.v }));

const confirmText = (rows, action) => {
  const held = rows.filter((r) => statusOf(sk, r));
  if (!held.length) return undefined;
  const same = held.filter((r) => statusOf(sk, r).action === action).length;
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

async function clearPicked() {
  const rows = pickedHeld;
  busy = true;
  await applyBlocks(
    sk,
    { action: "unblock", targets: targetsOf(rows) },
    {
      name: countName(rows.map((r) => r.v)),
      onapplied: refreshAfterChange,
      restore: rows.map((r) => ({
        target: { kind: ENTITY_KINDS[kind], value: r.v },
        block: statusOf(sk, r),
      })),
    },
  );
  busy = false;
}

const refreshAfterChange = () => {
  selected.clear();
  load();
  loadEntityLists(sk);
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
        `server/keys/${sk}/entities/${kind}/export${qs({ range, preset, sort, search, list })}`,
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
  !list && pageRows.some((r) => r.lists.some((l) => !isKeyList(sk, l.id))),
);
const rangeInfo = $derived(RANGES.find((r) => r.id === range) ?? RANGES[1]);
const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);

async function load() {
  const my = ++seq;
  loading = true;
  const res = await api(
    "GET",
    `/keys/${sk}/entities/${kind}${qs({ range, preset, sort, search, list, page, limit: PAGE })}`,
  );
  if (my !== seq) return;
  loading = false;
  if (!res || res.error) {
    error = res?.error ?? `Couldn't load ${conf.noun[1]}`;
    return;
  }
  error = null;
  for (const [k, v] of Object.entries(res.labels ?? {})) labels.set(k, v);
  for (const r of res.rows) known.set(r.v, r);
  data = res;
  cursor = Math.min(cursor, res.rows.length - 1);
  if (res.counts) counts = res.counts;
}

$effect(() => {
  range;
  preset;
  search;
  list;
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
  page;
  untrack(load);
});

const onSearch = (value) => {
  if (value === search) return;
  page = 1;
  search = value;
};

const setPreset = (id) => {
  if (id === preset) return;
  preset = id;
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
      statusOf(sk, r)?.action ?? "",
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
    ["range", range],
  ]);
  return pageHref(`/keys/${sk}/explore?${q}`);
};

const wide = "@max-[1179px]:hidden";
const mid = "@max-[899px]:hidden";
const narrow = "@max-[599px]:hidden";

const COLUMNS = {
  user: [
    ["risk", "Risk", "w-22 @max-[899px]:w-14", "", "risk"],
    ["events", "Events", "w-16", narrow, "events"],
    ["failed", "Failed", "w-16", wide],
    ["denied", "Denied", "w-16", mid],
    ["challenged", "Asked for a code", "w-28", wide],
    ["devices", "Devices", "w-16", wide, "devices"],
    ["location", "Location", "w-36", wide],
    ["signals", "Signals", "w-48 @max-[759px]:w-34", narrow],
  ],
  device: [
    ["risk", "Risk", "w-22 @max-[899px]:w-14", "", "risk"],
    ["users", "Users", "w-18", "@max-[479px]:hidden", "users"],
    ["events", "Events", "w-18", narrow, "events"],
    ["failed", "Failed", "w-16", wide],
    ["denied", "Denied", "w-16", mid],
    ["ips", "IPs", "w-16", wide, "ips"],
    ["location", "Location", "w-36", wide],
    ["signals", "Signals", "w-48 @max-[759px]:w-34", narrow],
  ],
  ip: [
    ["risk", "Risk", "w-22 @max-[899px]:w-14", "", "risk"],
    ["users", "Users", "w-18", "@max-[479px]:hidden", "users"],
    ["devices", "Devices", "w-20", wide, "devices"],
    ["events", "Events", "w-18", narrow, "events"],
    ["failed", "Failed", "w-16", wide],
    ["denied", "Denied", "w-16", mid],
    ["location", "Location", "w-36", wide],
    ["signals", "Signals", "w-48 @max-[759px]:w-34", narrow],
  ],
};
const DROPPABLE = new Set(["failed", "denied", "challenged", "devices", "ips"]);
const NUMBERS = new Set([
  "events",
  "failed",
  "denied",
  "challenged",
  "devices",
  "users",
  "ips",
]);

const weak = (s) => (/^(account:)?(new_|high_activity)/.test(s) ? 1 : 0);
const signalCounts = $derived(
  pageRows
    .flatMap((r) => r.signals ?? [])
    .reduce((m, s) => m.set(s, (m.get(s) ?? 0) + 1), new Map()),
);
const signalList = (row) =>
  [...row.signals]
    .sort(
      (a, b) =>
        weak(a) - weak(b) ||
        (signalCounts.get(a) ?? 0) - (signalCounts.get(b) ?? 0),
    )
    .map((s) => {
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
    events: [row.events, ""],
    failed: [row.failed ?? 0, row.failed >= 3 ? "text-foreground" : ""],
    denied: [row.outcomes?.block ?? 0, "text-destructive"],
    challenged: [row.outcomes?.challenge ?? 0, "text-warning-ink"],
    devices: [row.devices ?? 0, ""],
    ips: [row.ips ?? 0, ""],
    users: [row.users ?? 0, row.users >= 3 ? "text-warning-ink" : ""],
  })[id];

const columns = $derived(
  COLUMNS[kind].filter(([id]) =>
    id === "location"
      ? !pageRows.length || pageRows.some((r) => r.latest?.country)
      : !DROPPABLE.has(id) ||
        pageRows.length < 4 ||
        new Set(pageRows.map((r) => numberOf(r, id)[0])).size > 1,
  ),
);

const listOf = $derived(
  listOptions.find(([id]) => id === list)?.[1] ?? "Any list",
);

const filtered = $derived(!!search || preset !== "all" || !!list);
const listText = $derived(
  list === "none"
    ? " that aren't on a list"
    : list
      ? ` on ${listName ?? "this list"}`
      : "",
);
const emptyText = $derived(
  list && !search && preset === "all"
    ? list === "none"
      ? `Every ${conf.noun[0]} seen in ${rangeInfo.long} is on a list.`
      : `No ${conf.noun[1]}${listText} sent account events in ${rangeInfo.long}. Select rows in the full list and add them with Add to list.`
    : search
      ? `No ${conf.noun[1]}${listText} match "${search}" in ${rangeInfo.long}.`
      : preset === "all"
        ? kind === "device"
          ? "They show up once your backend sends a device ID to siteverify."
          : "They show up once your backend sends logins and signups to siteverify."
        : `No ${PRESETS.find((p) => p[0] === preset)[1].toLowerCase()} ${conf.noun[1]} in ${rangeInfo.long}.`,
);

const focusRow = (i) => {
  if (!pageRows.length) return;
  cursor = Math.max(0, Math.min(pageRows.length - 1, i));
  document.querySelector(`tr[data-row="${cursor}"]`)?.focus();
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
  const inRow = e.target.matches?.("tr[data-row]");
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
    const next = cursor < 0 ? 0 : cursor + (down ? 1 : -1);
    focusRow(next);
    if (e.shiftKey && cursor >= 0) {
      toggle(pageRows[Math.max(0, cursor - (down ? 1 : -1))].v, true);
      toggle(pageRows[cursor].v, true);
      anchor = cursor;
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
  } else if (key === "b" || key === "s") {
    e.preventDefault();
    const rows = selected.size ? pickedRows : [pageRows[cursor]];
    act(key === "b" ? "block" : "allow", rows);
  }
};
</script>

<svelte:window {onkeydown} />

<PageHeader title={conf.title}>
  {#snippet nav()}<span class="flex self-stretch max-md:hidden">{@render kinds("gap-5")}</span>{/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => { range = r; page = 1; }} />
    <Menu>
      {#snippet trigger(props)}
        <Button size="md" icon aria-label="More" title="More" {...props}><Icon name="more" size={16} /></Button>
      {/snippet}
      <MenuItem icon="ban" onselect={() => openBlock({ siteKey: sk, action: "block", paste: true, fallback: kind === "device" ? "device" : "user", onapplied: refreshAfterChange })}>Block a pasted list</MenuItem>
      <MenuItem icon="download" disabled={exporting || !data?.total} onselect={exportCsv} hint="Up to 5,000">{exporting ? "Exporting" : "Export CSV"}</MenuItem>
    </Menu>
  {/snippet}
</PageHeader>
<div class="flex items-center gap-x-4 overflow-x-auto border-b border-border ps-2 pe-4 md:hidden">
  {@render kinds("gap-1")}
  {#if kind === "user"}<span class="ms-auto flex shrink-0 items-center gap-1">{@render links()}</span>{/if}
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

{#snippet kinds(gap)}
  <nav class="flex h-full items-stretch {gap}" aria-label="Accounts directory">
    {#each PEOPLE_KINDS as t (t.id)}
      <a
        href={pageHref(`/keys/${sk}/${t.id}`)}
        aria-current={tab === t.id ? "page" : undefined}
        class="relative flex min-h-11 min-w-6 items-center justify-center rounded-sm px-2 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0 md:px-0 {tab === t.id ? 'font-medium text-foreground max-md:after:absolute max-md:after:inset-x-2 max-md:after:bottom-0 max-md:after:h-0.5 max-md:after:bg-foreground' : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
        onclick={(e) => {
          e.preventDefault();
          navigate({ view: "key", siteKey: sk, tab: t.id });
        }}
      >{t.label}</a>
    {/each}
  </nav>
{/snippet}

{#snippet links()}
  {#if waiting}
    <a href={pageHref(`/keys/${sk}/review`)} class="flex min-h-11 items-center gap-1.5 rounded-sm text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-6 [@media(hover:hover)]:hover:underline" title="{compact(waiting)} {waiting === 1 ? 'account needs' : 'accounts need'} review" onclick={(e) => { e.preventDefault(); navigate({ view: "key", siteKey: sk, tab: "review" }); }}>
      <Icon name="inbox" size={14} class="text-warning-ink" />
      <span class="whitespace-nowrap tabular-nums">{compact(waiting)} to review</span>
    </a>
  {/if}
  <a href={pageHref(`/keys/${sk}/lists`)} class="flex min-h-11 min-w-6 items-center justify-center gap-1.5 rounded-sm px-1 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-6 md:px-0 [@media(hover:hover)]:hover:text-foreground" title="Lists and blocks" onclick={(e) => { e.preventDefault(); navigate({ view: "key", siteKey: sk, tab: "lists" }); }}>
    <Icon name="list" size={14} />
    <span class="max-lg:sr-only max-md:not-sr-only">Lists</span>
  </a>
{/snippet}

{#snippet status(row)}
  {@const s = statusOf(sk, row)}
  {@const v = kind === "user" ? row.review?.verdict : null}
  {@const mark = s?.action === "block" ? ["ban", "text-destructive", STATUS_TEXT.block] : v === "fraud" ? ["flag", "text-destructive", "Marked fraud"] : s?.action === "challenge" ? ["shield", "text-warning-ink", STATUS_TEXT.challenge] : v === "suspect" ? ["flag", "text-warning-ink", "Flagged"] : s?.action === "allow" || v === "legit" ? ["check", "text-success-ink", "Safe"] : null}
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
{/snippet}

{#snippet chip(text, onremove)}
  <button type="button" class="flex h-8 max-w-48 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-foreground/6 ps-2.5 pe-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/10" aria-label="Remove filter: {text}" onclick={onremove}>
    <span class="truncate">{text}</span>
    <Icon name="x" size={12} class="shrink-0 text-muted-foreground" />
  </button>
{/snippet}

{#snippet cell(row, id, hide)}
  {@const l = row.latest}
  {#if NUMBERS.has(id)}
    {@const [n, tone] = numberOf(row, id)}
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
  {:else if id === "network"}
    <TableCell class="max-w-0 {hide}">
      {#if l.asn}
        <a href={explore(`asn:${l.asn}`)} class="block truncate {linkCls}" title={l.org ? `${l.org}, AS${l.asn}` : `AS${l.asn}`}>{l.org || `AS${l.asn}`}</a>
      {:else}
        <span class="block truncate text-muted-foreground">{l.org || "Unknown"}</span>
      {/if}
    </TableCell>
  {:else if id === "signals"}
    <TableCell class="max-w-0 {hide}">
      {#if row.signals.length}
        {@const items = signalList(row)}
        <span class="flex min-w-0 flex-col justify-center leading-tight" title={items.map((s) => s.text).join(", ")}>
          <a href={items[0].href} class="truncate {linkCls}">{items[0].text}</a>
          {#if items.length > 1}
            <a href={hrefOf(row)} class="flex w-fit max-w-full min-w-0 text-xs text-muted-foreground {linkCls}"><span class="truncate">{items[1].text}</span>{#if items.length > 2}<span class="shrink-0 tabular-nums">&nbsp;+{items.length - 2}</span>{/if}</a>
          {/if}
        </span>
      {:else}
        <span class="text-faint-foreground">None</span>
      {/if}
    </TableCell>
  {/if}
{/snippet}

{#snippet lead()}
  {#if allPicked && data && data.total > pageRows.length && selected.size < Math.min(data.total, SELECT_MAX)}
    <Button size="sm" variant="ghost" disabled={gathering} onclick={selectEvery}>
      {gathering ? "Selecting" : `Select all ${nf.format(Math.min(data.total, SELECT_MAX))}`}
    </Button>
  {/if}
{/snippet}

<div class="@container flex flex-col">
  {#if !data || data.total || filtered || query}
  <div class="flex items-center gap-2 border-b border-border px-4 py-2 md:px-5">
    <div class="min-w-0 flex-1">
      <PeopleSearch {kind} bind:value={query} onfilter={onSearch} onexit={() => focusRow(0)} />
    </div>
    {#if preset !== "all"}{@render chip(PRESETS.find(([id]) => id === preset)[1], () => setPreset("all"))}{/if}
    {#if list}{@render chip(listOf, () => pickList(""))}{/if}
    <Menu width="w-60">
      {#snippet trigger(props)}
        <Button {...props} size="sm" class="shrink-0 ps-2.5">
          <Icon name="sliders" size={14} class="text-muted-foreground" />
          Filter
        </Button>
      {/snippet}
      <MenuLabel>Show</MenuLabel>
      {#each PRESETS as [id, text] (id)}
        <MenuItem inset icon={id === preset ? "check" : undefined} hint={counts?.[id] != null ? compact(counts[id]) : undefined} onselect={() => setPreset(id)}>{id === "all" ? `All ${conf.noun[1]}` : text}</MenuItem>
      {/each}
      <MenuSeparator />
      <MenuLabel>List</MenuLabel>
      {#each listOptions as [id, text] (id)}
        <MenuItem inset icon={id === list ? "check" : undefined} onselect={() => pickList(id)}>{text}</MenuItem>
      {/each}
    </Menu>
    {#if kind === "user"}<span class="flex shrink-0 items-center gap-4 ps-2 max-md:hidden">{@render links()}</span>{/if}
  </div>
  {/if}

  {#if error && !data}
    <div class="px-4 md:px-5">
      <Empty art="offline" title="Couldn't load {conf.noun[1]}">
        {error}
        {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
      </Empty>
    </div>
  {:else if data && !data.rows.length}
    <div class="px-4 md:px-5">
      <Empty art={filtered ? "search" : { user: "people", device: "devices", ip: "location" }[kind]} variant={filtered ? "filtered" : "full"} title={filtered ? "No results" : `No ${conf.noun[1]} yet`}>
        {emptyText}
        {#snippet action()}
          {#if filtered}
            <Button size="sm" onclick={() => { query = ""; search = ""; preset = "all"; page = 1; pickList(""); }}>Clear filters</Button>
          {/if}
        {/snippet}
      </Empty>
    </div>
  {:else}
    <div class="overflow-x-auto">
      <Table flush class="min-w-[640px] table-fixed @max-[599px]:min-w-0 text-[13px] transition-opacity duration-200 [&_[data-slot=table-cell]]:h-10! [&_[data-slot=table-cell]]:px-2.5 [&_[data-slot=table-cell]]:py-0! [&_[data-slot=table-head]]:h-9 [&_[data-slot=table-head]]:px-2.5 {loading && data ? 'opacity-60' : ''}" aria-keyshortcuts="j k x b s">
        <TableHeader>
          <TableRow>
            <TableHead class="w-9 ps-4! pe-0! md:w-10 md:ps-5!">
              <Checkbox label="Select every {conf.noun[0]} on this page" disabled={!pageRows.length} checked={allPicked} indeterminate={somePicked} onchange={toggleAll} />
            </TableHead>
            <TableHead>{conf.first}</TableHead>
            {#each columns as [id, text, width, hide = "", sortId] (id)}
              {#if id === "signals" && showLists}<TableHead class="w-32 {wide}">Lists</TableHead>{/if}
              <TableHead class="{width} {hide} {NUMBERS.has(id) ? 'text-end' : ''}" aria-sort={sortId && sort === sortId ? "descending" : undefined}>
                {#if sortId}
                  <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {sort === sortId ? 'text-foreground' : ''} [@media(hover:hover)]:hover:text-foreground" title="Sort by {text.toLowerCase()}" onclick={() => sortBy(sortId)}>
                    {#if sort === sortId && NUMBERS.has(id)}<Icon name="down" size={12} />{/if}{text}{#if sort === sortId && !NUMBERS.has(id)}<Icon name="down" size={12} />{/if}
                  </button>
                {:else}{text}{/if}
              </TableHead>
            {/each}
            <TableHead class="w-18 pe-4! text-end md:w-22 md:pe-5! @min-[760px]:w-26" aria-sort={sort === "last" ? "descending" : undefined}>
              <button type="button" class="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {sort === 'last' ? 'text-foreground' : ''} [@media(hover:hover)]:hover:text-foreground" title="Sort by last seen" onclick={() => sortBy("last")}>
                {#if sort === "last"}<Icon name="down" size={12} />{/if}Last seen
              </button>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody aria-busy={loading}>
          {#if !data}
            {#each Array(12) as _, i (i)}
              <TableRow>
                <TableCell colspan="14" class="ps-4 md:ps-5"><span class="block h-6 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style:opacity={1 - i * 0.07}></span></TableCell>
              </TableRow>
            {/each}
          {:else}
            {#each data.rows as row, i (row.v)}
              {@const l = row.latest}
              {@const picked = selected.has(row.v)}
              <TableRow
                data-row={i}
                tabindex={-1}
                aria-selected={picked}
                class="cursor-pointer outline-none focus-visible:bg-nav-hover [&:focus-visible>td:first-child]:shadow-[inset_2px_0_0_var(--color-ring)] [@media(hover:hover)]:hover:bg-nav-hover {picked ? 'bg-nav-active' : ''}"
                onfocusin={() => (cursor = i)}
                onclick={(e) => {
                  if (e.target.closest("a, button, label, [data-slot=checkbox]")) return;
                  cursor = i;
                  if (e.shiftKey || e.metaKey || e.ctrlKey) {
                    e.preventDefault();
                    pickRow(i, !picked, e.shiftKey);
                    return;
                  }
                  open(row);
                }}
              >
                <TableCell class="ps-4! pe-0! md:ps-5!" onpointerdowncapture={(e) => (shiftPick = e.shiftKey)}>
                  <Checkbox label="Select {rowName(row)}" checked={picked} onchange={(on) => { pickRow(i, on, shiftPick); shiftPick = false; }} />
                </TableCell>
                <TableCell class="max-w-0">
                  <span class="flex min-w-0 items-center gap-2">
                    {#if kind === "user"}
                      {@const name = userName(nameOf(row.v), row.v)}
                      {@const detail = userDetail(nameOf(row.v), row.v)}
                      <Avatar text={nameOf(row.v)} account={row.v} />
                      <span class="flex min-w-0 flex-col justify-center leading-tight">
                        <a href={hrefOf(row)} class="truncate font-medium @max-[599px]:line-clamp-2 @max-[599px]:whitespace-normal @max-[599px]:[overflow-wrap:anywhere] {linkCls}" title={nameOf(row.v) ? `${name}, ${row.v}` : `${row.v}. Cap keeps only a hash of this account. Sync the user's email and name to see them here.`}>{name.split("@")[0]}{#if name.includes("@")}<wbr />@{name.split("@").slice(1).join("@")}{/if}</a>
                        {#if detail}<span class="truncate text-xs text-muted-foreground @max-[599px]:hidden" title={detail}>{detail}</span>{/if}
                      </span>
                    {:else if kind === "device"}
                      <DeviceIcon device={l} />
                      <span class="flex min-w-0 flex-col justify-center leading-tight">
                        <a href={hrefOf(row)} class="truncate font-medium {linkCls}" title="{deviceName(l)}{l.platform ? `, ${l.platform.toLowerCase()}` : ''}, pawprint {row.v}">{pawName(row.v)}</a>
                      </span>
                    {:else}
                      {#if flagUrl(l.country)}<img src={flagUrl(l.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
                      <span class="flex min-w-0 flex-col justify-center leading-tight">
                        <a href={hrefOf(row)} class="truncate font-medium tabular-nums {linkCls}" title={row.v}>{row.v}</a>
                        {#if l.org}<span class="truncate text-xs text-muted-foreground @max-[599px]:hidden" title={l.asn ? `${l.org}, AS${l.asn}` : l.org}>{l.org}</span>{/if}
                      </span>
                    {/if}
                    {@render status(row)}
                  </span>
                </TableCell>
                {#each columns as [id, , , hide = ""] (id)}
                  {#if id === "signals" && showLists}
                    {@const names = row.lists.filter((x) => !isKeyList(sk, x.id))}
                    <TableCell class="max-w-0 {wide}">
                      <span class="block truncate text-muted-foreground" title={names.map((x) => x.name).join(", ")}>
                        {#each names as x, j (x.id)}{j ? ", " : ""}<a href={pageHref(`/keys/${sk}/lists/${x.id}`)} class={linkCls}>{x.name}</a>{/each}
                      </span>
                    </TableCell>
                  {/if}
                  {@render cell(row, id, hide)}
                {/each}
                <TableCell class="pe-4! text-end whitespace-nowrap text-muted-foreground tabular-nums md:pe-5!" title="Last seen {new Date(row.last).toLocaleString()}, first seen {new Date(row.first).toLocaleString()}">{ago(row.last)}</TableCell>
              </TableRow>
            {/each}
          {/if}
        </TableBody>
      </Table>
    </div>

    {#if data}
      <div class="flex items-center gap-3 border-t border-border px-4 py-2 text-[13px] md:px-5">
        <span class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)} {data.total === 1 ? conf.noun[0] : conf.noun[1]}</span>
        {#if pages > 1}
          {#if pages > 1}
          <Pagination class="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious disabled={page <= 1 || loading} onclick={() => (page -= 1)} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext disabled={page >= pages || loading} onclick={() => (page += 1)} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          {/if}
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
      unblockText={pickedHeld.every((r) => statusOf(sk, r).action === "allow") ? "Remove safe mark" : "Unblock"}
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
