<script>
import { onMount, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import {
  Button,
  Checkbox,
  Empty,
  Failed,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  Select,
  Table,
  Tag,
} from "../../components/cap/index.js";
import LoadBar from "../../components/cap/LoadBar.svelte";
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
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact, fullFmt, until } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { app, go, navigate, pageHref } from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { KIND_LABELS } from "../../polish/lists-hooks/entries.js";
import ChoiceHint from "../protection/ChoiceHint.svelte";
import ActionBadge from "../rules/ActionBadge.svelte";
import { ruleDraft } from "../rules/draft.svelte.js";
import { ACCOUNT_KINDS, rulesOf } from "../rules/list-actions.js";
import { ACTION_LABELS } from "../rules/rules.js";
import { createRules } from "../rules/store.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import { ask, forgetAnswers, recall, warm } from "./answers.js";
import { applyBlocks, openBlock } from "./blocking.svelte.js";
import { deleteList, refreshDisposable } from "./delete-list.js";
import { entityHover } from "./entity/hover.svelte.js";
import ListAddDialog from "./ListAddDialog.svelte";
import ListChoice from "./ListChoice.svelte";
import ListEntryDialog from "./ListEntryDialog.svelte";
import ListFormDialog from "./ListFormDialog.svelte";
import ListRowMenu from "./ListRowMenu.svelte";
import { lazy } from "./lazy.js";
import {
  count,
  ENTRY_NOUNS,
  entryName,
  HOLDS,
  holdsLabel,
  holdsNoun,
} from "./list-kinds.js";
import {
  LIST_KINDS,
  LIST_RANGE,
  listPath,
  refreshEntityLists,
} from "./lists.svelte.js";
import { deviceName, topScore, userDetail } from "./profile.js";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv } from "./selection.js";
import TopRisk from "./TopRisk.svelte";

const PAGE = 50;
const sk = app.key.siteKey;
const id = app.route.id;
const listed = recall(`/keys/${sk}/lists`)?.lists.find(
  (l) => l.id === id,
)?.name;
let query = $state("");
let search = $state("");
let kind = $state("");
let page = $state(1);
let data = $state.raw(null);
let loading = $state(true);
let error = $state(null);
let missing = $state(false);
let adding = $state(false);
let editingList = $state(false);
let editing = $state(null);
let bulk = $state.raw(null);
let copying = $state(false);
let busy = $state(false);
let hits = $state.raw({});
let seq = 0;
let shownPath = null;
let early = null;
let settled = $state("");
const searching = $derived(loading && search !== settled);
const selected = new SvelteSet();
const removing = new SvelteSet();

const pathOf = (at) =>
  listPath(sk, id, { range: LIST_RANGE, search, kind, page: at });

async function load() {
  const my = ++seq;
  early = null;
  const path = pathOf(page);
  const kept = recall(path);
  if (kept) {
    data = kept;
    shownPath = path;
  }
  loading = true;
  const res = await ask(path);
  if (my !== seq) return;
  loading = false;
  settled = search;
  if (!res || res.error) {
    missing = res?.error === "List not found";
    error = res?.error ?? "Couldn't load this list";
    if (path !== shownPath) data = null;
    return;
  }
  error = null;
  if (!res.rows.length && page > 1) {
    page = Math.min(page - 1, Math.max(1, Math.ceil(res.total / PAGE)));
    return;
  }
  data = res;
  shownPath = path;
}

$effect(() => {
  search;
  kind;
  page;
  untrack(() => {
    selected.clear();
    load();
  });
});

let typing;
const onSearch = (value) => {
  query = value;
  clearTimeout(typing);
  typing = setTimeout(() => {
    page = 1;
    search = value.trim();
  }, 150);
};

const changed = () => {
  forgetAnswers();
  selected.clear();
  load();
  refreshEntityLists(sk);
};

const store = createRules(sk, { rulesOnly: true });
const others = $derived.by(() => {
  if (!store.ready) return [];
  const own = new Set(rulesOf(store.rules, id).map((r) => r.id));
  return (data?.rules ?? []).filter((r) => !own.has(r.id));
});

const entity = $derived(!!data && !!HOLDS[data.holds]);
const noun = $derived(holdsNoun(data?.holds));
const kinds = $derived(
  Object.entries(data?.counts ?? {}).sort((a, b) => b[1] - a[1]),
);
const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);
const filtered = $derived(!!search || !!kind);
const otherKeys = $derived(data?.otherKeys ?? 0);

const openRule = (r) => {
  ruleDraft.edit = r.id;
  go(`/keys/${sk}/protection`);
};

const addRule = () => {
  ruleDraft.rule = {
    name: data.name.slice(0, 80),
    enabled: true,
    match: "all",
    action: "flag",
    conditions: [
      {
        field: ACCOUNT_KINDS.has(data.holds) ? "account_list" : "list",
        op: "in_list",
        value: data.id,
      },
    ],
  };
  go(`/keys/${sk}/protection`);
};

const href = (row) =>
  row.entity === "user"
    ? pageHref(`/keys/${sk}/users/${row.value}`)
    : row.entity === "device"
      ? pageHref(`/keys/${sk}/devices/${row.value}`)
      : row.entity === "ip"
        ? pageHref(`/keys/${sk}/ips/${encodeURIComponent(row.value)}`)
        : null;

const typeOf = (row) => {
  const [one] = ENTRY_NOUNS[row.kind] ?? [KIND_LABELS[row.kind] ?? row.kind];
  return one.replace(/^./, (c) => c.toUpperCase());
};

const detailOf = (row) => {
  const l = row.profile?.latest ?? {};
  if (row.entity === "user") return userDetail(row.label, row.value);
  if (row.entity === "device") return row.profile && deviceName(l);
  if (row.entity === "ip") return l.org || (l.asn ? `AS${l.asn}` : null);
  return null;
};

const removeRows = (list, name) => {
  const keys = list.map(keyOf);
  for (const k of keys) {
    removing.add(k);
    selected.delete(k);
  }
  undoable({
    message: `Removed ${name} from ${data.name}`,
    commit: async () => {
      const res = await api(
        "DELETE",
        `/lists/${encodeURIComponent(id)}/items`,
        { items: list.map(({ kind, value }) => ({ kind, value })) },
      );
      forgetAnswers();
      if (!res?.success) return res?.error || `Couldn't remove ${name}`;
      await load();
      for (const k of keys) removing.delete(k);
      refreshEntityLists(sk);
    },
    undo: () => {
      for (const k of keys) removing.delete(k);
    },
  });
};

const remove = (row) => removeRows([row], entryName(row));

async function clearExpiry(row) {
  const res = await api("PATCH", `/lists/${encodeURIComponent(id)}/items`, {
    items: [{ kind: row.kind, value: row.value, ttl: 0 }],
  });
  if (!res?.updated) {
    toast(res?.error || `Couldn't change ${entryName(row)}`, "error");
    return;
  }
  toast(`${entryName(row)} stays on ${data.name} until you remove it`);
  load();
}

const refresh = async () => {
  busy = true;
  if (data.url) {
    const res = await api("POST", `/lists/${encodeURIComponent(id)}/refresh`);
    if (res?.success)
      toast(
        res.added || res.removed
          ? `Added ${nf.format(res.added)} and removed ${nf.format(res.removed)}`
          : `${data.name} is already up to date`,
      );
    changed();
  } else if (await refreshDisposable()) changed();
  busy = false;
};

const leave = () => {
  forgetAnswers();
  refreshEntityLists(sk);
  navigate({ view: "key", siteKey: sk, tab: "lists" });
};

const deleteThis = async () => {
  if (
    !(await deleteList({ ...data, ruled: rulesOf(store.rules, id).length > 0 }))
  )
    return;
  leave();
};

const loadEditor = lazy(() => import("../lists/ListEditor.svelte"));
onMount(() => {
  const idle = setTimeout(() => loadEditor().catch(() => {}), 800);
  return () => clearTimeout(idle);
});
const fetchEarly = () => {
  if (simple || data.count > 5000 || Date.now() - early?.at < 10_000) return;
  early = { at: Date.now(), detail: api("GET", `/lists/${id}`) };
};
const openBulk = async () => {
  try {
    const Editor = await loadEditor();
    const fresh = Date.now() - early?.at < 10_000;
    bulk = { Editor, early: fresh ? early.detail : null };
    early = null;
  } catch {
    toast("Couldn't open the list editor, try again", "error");
  }
};

const keyOf = (row) => `${row.kind}:${row.value}`;
const rows = $derived.by(() => {
  const kept = (data?.rows ?? []).filter((r) => !removing.has(keyOf(r)));
  if (entity || data?.total > PAGE) return kept;
  return kept.toSorted((a, b) => (hitOf(b)?.n ?? 0) - (hitOf(a)?.n ?? 0));
});
const picked = $derived(rows.filter((r) => selected.has(keyOf(r))));
const own = $derived(rows.filter((r) => !r.downloaded));
const allPicked = $derived(
  own.length > 0 && own.every((r) => selected.has(keyOf(r))),
);
const mixed = $derived(entity && kinds.length > 1);
const simple = $derived(entity && !mixed);
const pickedName = $derived(
  picked.length === 1
    ? entryName(picked[0])
    : count(picked.length, mixed ? ["entry", "entries"] : noun),
);
const pickedTargets = () =>
  picked
    .map((r) => ({
      kind: r.entity ?? (r.kind === "cidr" ? "cidr" : null),
      value: r.value,
    }))
    .filter((t) => t.kind);

const blockPicked = (action) =>
  openBlock({
    siteKey: sk,
    action,
    targets: pickedTargets(),
    name: pickedName,
    onapplied: changed,
  });

async function unblockPicked() {
  busy = true;
  await applyBlocks(
    sk,
    { action: "unblock", targets: pickedTargets() },
    { onapplied: changed },
  );
  busy = false;
}

const removePicked = () => removeRows(picked, pickedName);

const exportPicked = () =>
  downloadCsv(
    `cap-list-${data.name.replace(/[^\w-]+/g, "-").toLowerCase()}.csv`,
    ["kind", "value", "label", "added", "expires", "note"],
    picked.map((r) => [
      r.kind,
      r.value,
      r.label ?? "",
      r.added ? new Date(r.added).toISOString() : "",
      r.expires ? new Date(r.expires).toISOString() : "",
      r.note ?? "",
    ]),
  );

const UNCOUNTED = new Set(["cidr", "ua", "email_domain"]);
const countable = $derived(
  !!data && !entity && kinds.some(([k]) => !UNCOUNTED.has(k)),
);

const asked = new Set();
const URL_ROOM = 6000;

async function countHits(entries) {
  const res = await api(
    "GET",
    `/lists/${encodeURIComponent(id)}/hits${qs({ range: LIST_RANGE, entries: entries.join("\n") })}`,
  );
  if (!res?.hits) {
    for (const key of entries) asked.delete(key);
    return;
  }
  const found = entries.map((key) => [
    key,
    res.hits[key] ??
      res.hits[key.toLowerCase()] ?? {
        n: 0,
        blocked: 0,
      },
  ]);
  hits = { ...hits, ...Object.fromEntries(found) };
}

const loadHits = () => {
  let batch = [];
  let room = URL_ROOM;
  for (const row of data.rows) {
    const key = keyOf(row);
    if (UNCOUNTED.has(row.kind) || asked.has(key)) continue;
    const size = encodeURIComponent(key).length + 3;
    if (batch.length && size > room) {
      countHits(batch);
      batch = [];
      room = URL_ROOM;
    }
    asked.add(key);
    batch.push(key);
    room -= size;
  }
  if (batch.length) countHits(batch);
};

$effect(() => {
  if (data && countable) untrack(loadHits);
});

const hitOf = (row) => hits[keyOf(row)] ?? null;

const seen = $derived(entity && rows.some((r) => r.profile));
const scored = $derived(
  entity && rows.some((r) => topScore(r.profile?.scores)[1] > 0),
);
const noted = $derived(rows.some((r) => r.note));
const expiring = $derived(rows.some((r) => r.expires));

const ENTRY = 240;
let room = $state(0);
const shown = $derived.by(() => {
  let left = room - ENTRY - (data?.source ? 0 : 88) - (countable ? 128 : 0);
  const fits = {};
  for (const [id, wanted, px] of [
    ["added", true, 112],
    ["reason", noted, 176],
    ["type", kinds.length > 1, 112],
    ["expires", expiring, 112],
    ["events", seen, 120],
    ["blocked", countable, 128],
    ["risk", scored, 128],
  ]) {
    if (!wanted) continue;
    if (left < px) break;
    fits[id] = true;
    left -= px;
  }
  return fits;
});

const addedBy = (row) =>
  [
    fullFmt.format(row.added),
    row.downloaded && "downloaded",
    row.by &&
      `by ${row.by.name === "Dashboard" ? "the dashboard" : row.by.name}`,
  ]
    .filter(Boolean)
    .join(", ");

const subOf = (row) =>
  [
    kinds.length > 1 && typeOf(row),
    row.note,
    row.added && `added ${ago(row.added)}`,
    row.expires && `expires in ${until(row.expires)}`,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());

const effectOf = (r) =>
  `${ACTION_LABELS[r.action] ?? "Matches"}${r.op === "not_in_list" ? " others" : ""}`;
const add = () => {
  if (!simple) return openBulk();
  adding = true;
};
const clearFilters = () => {
  clearTimeout(typing);
  query = "";
  search = "";
  kind = "";
  page = 1;
};
</script>

<PageHeader title={data?.name ?? listed ?? "List"} back={{ href: pageHref(`/keys/${sk}/lists`), label: "All lists" }}>
  {#snippet actions()}
    {#if data}
      {#if data.source}
        <Button size="md" title={data.refreshed ? `Updated ${ago(data.refreshed)}` : undefined} disabled={busy} onclick={refresh}>Refresh domains</Button>
      {:else}
        <Button size="md" variant="primary" class="ps-3 max-sm:px-2.5 @max-2xl/header:px-2.5" aria-label="Add entries" onpointerenter={fetchEarly} onclick={add}><Icon name="plus" size={14} /><span class="max-sm:sr-only @max-2xl/header:sr-only">Add entries</span></Button>{/if}
      <Menu>
        {#snippet trigger(props)}
          <Button size="md" icon aria-label="More list actions" {...props}><Icon name="more" size={16} /></Button>
        {/snippet}
        {#if !data.source}<MenuItem icon="edit" onselect={() => (editingList = true)}>Edit list</MenuItem>{/if}
        {#if simple}<MenuItem icon="paste" onselect={openBulk}>Paste many entries</MenuItem>{/if}
        {#if data.url}<MenuItem icon="refresh" onselect={refresh}>Download now</MenuItem>{/if}
        <MenuItem icon="rules" onselect={addRule}>Create a rule</MenuItem>
        <MenuItem icon="search" href={pageHref(`/keys/${sk}/${entity ? `${data.holds === 'user' ? 'users' : data.holds === 'device' ? 'devices' : 'ips'}?list=${encodeURIComponent(id)}` : 'events'}`)}>{entity ? `Show in ${holdsLabel(data.holds)}` : "Open events"}</MenuItem>
        <MenuSeparator />
        <MenuItem icon="trash" danger onselect={deleteThis}>Delete list</MenuItem>
      </Menu>
    {/if}
  {/snippet}
</PageHeader>

{#if adding && data}
  <ListAddDialog list={data} siteKey={sk} onclose={() => (adding = false)} onadded={changed} />
{/if}
{#if editingList && data}
  <ListFormDialog list={data} onclose={() => (editingList = false)} onsaved={changed} />
{/if}
{#if editing && data}
  <ListEntryDialog list={data} entry={editing} name={entryName(editing)} onclose={() => (editing = null)} onsaved={load} />
{/if}
{#if copying && data}
  <AccountListDialog
    kind={LIST_KINDS[data.holds]}
    values={picked.map((r) => r.value)}
    name={pickedName}
    onLists={[{ id: data.id }]}
    onclose={() => (copying = false)}
    onadded={changed}
  />
{/if}
<ChoiceHint />
{#if bulk}
  <bulk.Editor {id} early={bulk.early} onchange={(l) => (l ? changed() : leave())} onclose={() => (bulk = null)} />
{/if}

{#if missing}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art="lists" title="This list doesn't exist">
      Someone may have deleted it, or it belongs to another project.
      {#snippet action()}<Button href={pageHref(`/keys/${sk}/lists`)}>Show all lists</Button>{/snippet}
    </Empty>
  </div>
{:else if error && !data}
  <div class="flex flex-1 items-center justify-center p-6">
    <Failed what="this list" error={error} onretry={load} />
  </div>
{:else if data}
  <div class="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-4 py-2 text-[13px] md:px-5">
    {#if data.description && !data.blocklist}<p class="basis-full pt-1 text-pretty text-muted-foreground">{data.description}</p>{/if}
    {#if data.source}<Tag>Every project</Tag>{/if}
    <ListChoice list={data} {store} />
    {#if data.problem}
      <span class="flex min-w-0 items-center gap-1.5 text-destructive"><Icon name="alert" size={14} class="shrink-0" /><span class="truncate" title={data.problem}>Download failed: {data.problem}</span></span>
    {:else if data.url}
      <span class="truncate text-muted-foreground" title={data.url}>Updated {ago(data.refreshed)} from {new URL(data.url).host}</span>
    {/if}
    {#if others.length}
      <ul class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2" aria-label="Other rules that use this list">
        {#each others as r (r.id)}
          <li class="flex min-w-0 items-center gap-2">
            <ActionBadge action={r.action}>{effectOf(r)}</ActionBadge>
            <button type="button" class="cursor-pointer truncate rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" {@attach entityHover("rule", r.id)} onclick={() => openRule(r)}>{r.name}</button>
            {#if !r.enabled}<span class="shrink-0 text-muted-foreground">Turned off</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if data.otherKeys}<span class="text-muted-foreground">Used by {count(data.otherKeys, ["other key", "other keys"])}</span>{/if}
    {#if data.count}
      <span class="ms-auto flex items-center gap-2 max-sm:w-full">
        {#if kinds.length > 1}
          <Select size="sm" aria-label="Entry type" bind:value={kind} onchange={() => (page = 1)} options={[["", "Every type"], ...kinds.map(([k, n]) => [k, `${(ENTRY_NOUNS[k]?.[1] ?? k).replace(/^./, (c) => c.toUpperCase())}, ${nf.format(n)}`])]} />
        {/if}
        <label class="relative block w-52 max-sm:w-auto max-sm:flex-1">
          <span class="sr-only">Search this list</span>
          <Input type="search" size="sm" icon="search" placeholder="Search entries" title={data.holds === "user" ? "Matches emails, hashes and reasons" : "Matches values and reasons"} autocomplete="off" data-page-search value={query} oninput={(e) => onSearch(e.currentTarget.value)} />
          <LoadBar on={searching} />
        </label>
      </span>
    {/if}
  </div>

  {#if !data.rows.length}
    <div class="flex flex-1 items-center justify-center p-6">
      {#if filtered}
        <Empty art="search" variant="filtered">
          Nothing on {data.name} matches{search ? ` "${search}"` : " that type"}.
          {#snippet action()}<Button view size="sm" onclick={clearFilters}>Clear filters</Button>{/snippet}
        </Empty>
      {:else}
        <Empty art="lists" title="{data.name} is empty">
          {#snippet action()}<Button onclick={add}>Add entries</Button>{/snippet}
        </Empty>
      {/if}
    </div>
  {:else}
    <div bind:clientWidth={room}>
    <Table flush class="[&_table]:table-fixed [&_td]:h-11! [&_td]:py-1! [&_td:first-child]:border-e-0 [&_td:first-child]:ps-4! [&_td:first-child]:pe-0! [&_th:first-child]:border-e-0 [&_th:first-child]:ps-4! [&_th:first-child]:pe-0! md:[&_td:first-child]:ps-5! md:[&_th:first-child]:ps-5!" aria-busy={loading}>
      <TableHeader>
        <TableRow>
          {#if !data.source}<TableHead class="w-9 md:w-10"><Checkbox label="Select every entry on this page" disabled={!own.length} checked={allPicked} onchange={(on) => { for (const r of own) { if (on) selected.add(keyOf(r)); else selected.delete(keyOf(r)); } }} /></TableHead>{/if}
          <TableHead>Entry</TableHead>
          {#if shown.type}<TableHead class="w-28">Type</TableHead>{/if}
          {#if shown.reason}<TableHead class="w-[22%]">Reason</TableHead>{/if}
          {#if shown.added}<TableHead class="w-28">Added</TableHead>{/if}
          {#if shown.expires}<TableHead class="w-28">Expires</TableHead>{/if}
          {#if countable}
            <TableHead class="w-32 text-end max-sm:w-24" title="Requests on this project's keys in the last 7 days">Requests<span class="max-sm:hidden">{" "}in 7d</span></TableHead>
            {#if shown.blocked}<TableHead class="w-32 text-end" title="Requests from the entry that any rule blocked in the last 7 days">Blocked in 7d</TableHead>{/if}
          {/if}
          {#if shown.events}<TableHead class="w-30 text-end" title="Account events on {app.key.name} in the last 7 days">Events in 7d</TableHead>{/if}
          {#if shown.risk}<TableHead class="w-32">Risk</TableHead>{/if}
          {#if !data.source}<TableHead class="w-12"><span class="sr-only">Actions</span></TableHead>{/if}
        </TableRow>
      </TableHeader>
      <TableBody>
        {#each rows as row (keyOf(row))}
          {@const link = href(row)}
          {@const name = entryName(row)}
          {@const detail = detailOf(row)}
          {@const h = countable ? hitOf(row) : null}
          <TableRow data-state={selected.has(keyOf(row)) ? "selected" : undefined}>
            {#if !data.source}<TableCell>{#if !row.downloaded}<Checkbox label="Select {name}" checked={selected.has(keyOf(row))} onchange={(on) => { if (on) selected.add(keyOf(row)); else selected.delete(keyOf(row)); }} />{/if}</TableCell>{/if}
            <TableCell>
              <span class="flex min-w-0 items-center gap-2.5" title={link || row.kind === "asn" ? undefined : row.value}>
                {#if row.entity === "user"}<Avatar text={row.label} account={row.value} />{/if}
                <span class="flex min-w-0 flex-col">
                  <span class="flex min-w-0 items-baseline gap-2">
                    {#if link}
                      <a href={link} class="truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" {@attach entityHover(row.entity, row.value, { known: { label: row.label, ...row.profile?.latest } })}>{name}</a>
                    {:else}
                      <span class="truncate font-medium" {@attach row.kind === "asn" && entityHover("network", row.value)}>{name}</span>
                    {/if}
                    {#if detail && shown.added}<span class="shrink-[999] truncate text-[13px] text-muted-foreground">{detail}</span>{/if}
                  </span>
                  {#if !shown.added}<span class="truncate text-xs text-muted-foreground">{subOf(row)}</span>{/if}
                </span>
              </span>
            </TableCell>
            {#if shown.type}<TableCell class="text-muted-foreground">{typeOf(row)}</TableCell>{/if}
            {#if shown.reason}<TableCell class="truncate" title={row.note || undefined}>{row.note}</TableCell>{/if}
            {#if shown.added}<TableCell class="text-muted-foreground" title={row.added ? addedBy(row) : undefined}>{row.added ? ago(row.added) : ""}</TableCell>{/if}
            {#if shown.expires}<TableCell class="text-muted-foreground" title={row.expires ? fullFmt.format(row.expires) : undefined}>{row.expires ? `in ${until(row.expires)}` : "Never"}</TableCell>{/if}
            {#if countable}
              <TableCell class="text-end {h?.n ? '' : 'text-faint-foreground'}" title={h ? nf.format(h.n) : undefined}>{h ? compact(h.n) : UNCOUNTED.has(row.kind) ? "Not counted" : ""}</TableCell>
              {#if shown.blocked}<TableCell class="text-end {h?.blocked ? '' : 'text-faint-foreground'}" title={h ? nf.format(h.blocked) : undefined}>{h ? compact(h.blocked) : ""}</TableCell>{/if}
            {/if}
            {#if shown.events}<TableCell class="text-end {row.profile ? '' : 'text-faint-foreground'}" title={row.profile ? `Last seen ${ago(row.profile.last)}` : undefined}>{compact(row.profile?.events ?? 0)}</TableCell>{/if}
            {#if shown.risk}<TableCell><TopRisk scores={row.profile?.scores ?? {}} /></TableCell>{/if}
            {#if !data.source}<TableCell class="px-0! text-center">
              {#if !row.downloaded}<ListRowMenu {name} {link} onedit={() => (editing = row)} onkeep={row.expires && (() => clearExpiry(row))} onremove={() => remove(row)} />{/if}
            </TableCell>{/if}
          </TableRow>
        {/each}
      </TableBody>
    </Table>
    </div>
    {#if data.total > PAGE}
      <div class="flex items-center gap-3 border-t border-border px-4 py-3 text-[13px] md:px-5">
        <span role="status" class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)}</span>
        <Pagination class="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious disabled={page <= 1} onpointerenter={() => page > 1 && warm(pathOf(page - 1))} onclick={() => (page -= 1)} />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext disabled={page >= pages} onpointerenter={() => page < pages && warm(pathOf(page + 1))} onclick={() => (page += 1)} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    {/if}
  {/if}
{:else}
  <div class="min-h-12 border-b border-border" aria-busy="true"></div>
{/if}

{#if selected.size && !entity}
  <SelectionBar label="{pickedName} selected" region="Selected entries" onclear={() => selected.clear()}>
    <Button size="sm" variant="danger-ghost" class="ps-2" onclick={removePicked}><Icon name="trash" size={14} />Remove</Button>
    <Button view size="sm" variant="ghost" onclick={exportPicked}>Export</Button>
  </SelectionBar>
{:else if selected.size}
  <SelectionBar
    label="{pickedName} selected"
    {busy}
    onblock={() => blockPicked("block")}
    onchallenge={() => blockPicked("challenge")}
    onunblock={unblockPicked}
    onadd={() => (copying = true)}
    onexport={exportPicked}
    onclear={() => selected.clear()}
    more={removeMenu}
  />
{/if}

{#snippet removeMenu()}
  <MenuItem icon="trash" danger onselect={removePicked}>Remove from {data.name}</MenuItem>
{/snippet}
