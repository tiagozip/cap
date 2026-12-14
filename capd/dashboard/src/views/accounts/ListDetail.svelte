<script>
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Checkbox,
  Empty,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  RangePicker,
  Select,
} from "../../components/cap/index.js";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact, fullFmt, until } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { app, go, navigate, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast, undoable } from "../../lib/ui.svelte.js";
import { KIND_LABELS } from "../../polish/lists-hooks/entries.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import { applyBlocks, openBlock } from "./blocking.svelte.js";
import EntityHeader from "./entity/EntityHeader.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import ListAddDialog from "./ListAddDialog.svelte";
import ListEntryDialog from "./ListEntryDialog.svelte";
import ListFormDialog from "./ListFormDialog.svelte";
import {
  count,
  ENTRY_NOUNS,
  HOLDS,
  holdsLabel,
  holdsNoun,
  ruleEffect,
} from "./list-kinds.js";
import { LIST_KINDS, loadEntityLists } from "./lists.svelte.js";
import {
  deviceName,
  RANGES,
  topScore,
  userDetail,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import Section from "./Section.svelte";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv } from "./selection.js";

const PAGE = 50;
const sk = app.key.siteKey;
const id = app.route.id;
const nf = new Intl.NumberFormat();

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let query = $state("");
let search = $state("");
let kind = $state("");
let page = $state(1);
let data = $state(null);
let loading = $state(true);
let error = $state(null);
let missing = $state(false);
let adding = $state(false);
let editingList = $state(false);
let editing = $state(null);
let bulk = $state(null);
let copying = $state(false);
let busy = $state(false);
let hits = $state(null);
let seq = 0;
const selected = new SvelteSet();
const removing = new SvelteSet();

async function load() {
  const my = ++seq;
  loading = true;
  const res = await api(
    "GET",
    `/keys/${sk}/lists/${encodeURIComponent(id)}${qs({ range, search, kind, page, limit: PAGE })}`,
  );
  if (my !== seq) return;
  loading = false;
  if (!res || res.error) {
    missing = res?.error === "List not found";
    error = res?.error ?? "Couldn't load this list";
    return;
  }
  error = null;
  data = res;
}

$effect(() => {
  range;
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
  }, 250);
};

const changed = () => {
  selected.clear();
  load();
  loadEntityLists(sk);
};

const entity = $derived(!!data && !!HOLDS[data.holds]);
const noun = $derived(holdsNoun(data?.holds));
const kinds = $derived(
  Object.entries(data?.counts ?? {}).sort((a, b) => b[1] - a[1]),
);
const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);
const rangeInfo = $derived(RANGES.find((r) => r.id === range) ?? RANGES[1]);
const filtered = $derived(!!search || !!kind);
const otherKeys = $derived(data?.otherKeys ?? 0);

const addRule = () => {
  ruleDraft.rule = {
    name: `Match ${data.name}`.slice(0, 80),
    enabled: true,
    match: "all",
    action: "flag",
    conditions: [
      {
        field: data.holds === "user" ? "account_list" : "list",
        op: "in_list",
        value: data.id,
      },
    ],
  };
  go(`/keys/${sk}/protection`);
};

const nameOf = (row) => {
  if (row.entity === "user") return userName(row.label, row.value);
  if (row.entity === "device") return pawName(row.value);
  if (row.kind === "asn") return `AS${row.value}`;
  if (row.kind === "country") return countryName(row.value) ?? row.value;
  return row.value;
};

const href = (row) =>
  row.entity === "user"
    ? pageHref(`/keys/${sk}/users/${row.value}`)
    : row.entity === "device"
      ? pageHref(`/keys/${sk}/devices/${row.value}`)
      : row.entity === "ip"
        ? pageHref(`/keys/${sk}/ips/${encodeURIComponent(row.value)}`)
        : null;

const detailOf = (row) => {
  const l = row.profile?.latest ?? {};
  if (row.entity === "user")
    return (
      userDetail(row.label, row.value) ??
      (row.label ? "User" : "No email synced")
    );
  if (row.entity === "device")
    return row.profile ? deviceName(row.profile.latest) : null;
  if (row.entity === "ip") return l.org || (l.asn ? `AS${l.asn}` : null);
  return KIND_LABELS[row.kind] ?? row.kind;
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
      if (!res?.success) return res?.error || `Couldn't remove ${name}`;
      load();
      loadEntityLists(sk);
    },
    undo: () => {
      for (const k of keys) removing.delete(k);
    },
  });
};

const remove = (row) => removeRows([row], nameOf(row));

async function clearExpiry(row) {
  const res = await api("PATCH", `/lists/${encodeURIComponent(id)}/items`, {
    items: [{ kind: row.kind, value: row.value, ttl: 0 }],
  });
  if (!res?.updated) {
    toast(res?.error || `Couldn't change ${nameOf(row)}`, "error");
    return;
  }
  toast(`${nameOf(row)} stays on ${data.name} until you remove it`);
  load();
}

async function deleteList() {
  const ok = await confirm({
    title: `Delete ${data.name}?`,
    message: `This removes the list and its ${count(data.count, ["entry", "entries"])} from every key. You can't undo it.`,
    confirmText: "Delete list",
    danger: true,
  });
  if (!ok) return;
  const res = await api("DELETE", `/lists/${encodeURIComponent(id)}`);
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the list", "error");
    return;
  }
  toast(`Deleted ${data.name}`);
  loadEntityLists(sk);
  navigate({ view: "key", siteKey: sk, tab: "lists" });
}

const openBulk = async () => {
  bulk = (await import("../lists/ListEditor.svelte")).default;
};

const keyOf = (row) => `${row.kind}:${row.value}`;
const rows = $derived(
  (data?.rows ?? []).filter((r) => !removing.has(keyOf(r))),
);
const picked = $derived(rows.filter((r) => selected.has(keyOf(r))));
const allPicked = $derived(
  rows.length > 0 && rows.every((r) => selected.has(keyOf(r))),
);
const pickedName = $derived(
  picked.length === 1
    ? nameOf(picked[0])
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

$effect(() => {
  const r = range;
  if (!data || entity) return;
  untrack(() =>
    api("GET", `/lists/${encodeURIComponent(id)}/hits${qs({ range: r })}`).then(
      (res) => {
        if (res?.hits && r === range) hits = res;
      },
    ),
  );
});

const hitOf = (row) => {
  if (!hits || row.kind === "cidr" || row.kind === "ua") return null;
  const key =
    row.kind === "org"
      ? `org:${String(row.value).toLowerCase()}`
      : `${row.kind}:${row.value}`;
  return hits.hits[key] ?? { n: 0, blocked: 0 };
};

const addedText = (row) =>
  row.by
    ? `by ${row.by.name === "Dashboard" ? "the dashboard" : row.by.name}`
    : "";

const subOf = (row) =>
  [
    (entity || kinds.length > 1) && detailOf(row),
    row.note,
    row.added && `added ${ago(row.added)} ${addedText(row)}`.trim(),
    row.expires && `expires in ${until(row.expires)}`,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());

const sameEffect = $derived(
  !!data &&
    data.rules.length > 1 &&
    new Set(data.rules.map((r) => ruleEffect(r))).size === 1,
);

const seenAny = $derived(rows.some((r) => r.profile));

const rawMetaOf = (row) => {
  if (entity) {
    const p = row.profile;
    if (p) return `${count(p.events, ["event", "events"])}, ${ago(p.last)}`;
    return row.entity && seenAny ? "Not seen" : null;
  }
  const h = hitOf(row);
  if (!h) return hits ? "Not counted" : null;
  if (!h.n) return null;
  return `${compact(h.n)} ${h.n === 1 ? "request" : "requests"}${h.blocked ? `, ${compact(h.blocked)} blocked` : ""}`;
};

const metaValues = $derived(rows.map(rawMetaOf));
const sameMeta = $derived(
  metaValues.every((v) => v == null) ||
    (metaValues.length > 1 &&
      metaValues.every((v) => v != null) &&
      new Set(metaValues).size === 1),
);
const metaOf = (row) => (sameMeta ? null : rawMetaOf(row));
const mixed = $derived(!entity ? false : kinds.length > 1);

const blurb = $derived(
  data?.description ||
    (data?.blocklist ? "Created from this key's IP blocking rules." : ""),
);

const scored = $derived(
  entity && rows.some((r) => topScore(r.profile?.scores)[1] > 0),
);

const totals = $derived(
  Object.values(hits?.hits ?? {}).reduce(
    (t, h) => ({ n: t.n + h.n, blocked: t.blocked + h.blocked }),
    { n: 0, blocked: 0 },
  ),
);

const stats = $derived.by(() => {
  if (!data) return [];
  const items = [
    { label: "Holds", value: mixed ? "Mixed" : holdsLabel(data.holds) },
    {
      label: "Entries",
      value: data.count,
      title: "Live entries, counted across every key",
    },
  ];
  const used = data.rules?.length > 0 || otherKeys > 0;
  if (!entity && hits && (used || totals.n > 0))
    items.push(
      {
        label: "Requests",
        value: totals.n,
        title: `Requests that matched an entry on every key in ${rangeInfo.long}`,
      },
      {
        label: "Blocked by any rule",
        value: totals.blocked,
        tone: "text-destructive",
      },
    );
  if (otherKeys > 0)
    items.push({
      label: "Other keys using it",
      value: otherKeys,
      title: "Other keys with a rule that uses this list",
    });
  items.push({
    label: "Created",
    value: data.created
      ? new Date(data.created).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year:
            new Date(data.created).getFullYear() === new Date().getFullYear()
              ? undefined
              : "numeric",
        })
      : "Unknown",
    title: data.created ? fullFmt.format(data.created) : undefined,
  });
  return items;
});
</script>

<PageHeader title={data?.name ?? "List"} back={{ href: pageHref(`/keys/${sk}/lists`), label: "All lists" }}>
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => { range = r; page = 1; }} />
    {#if data}
      <Button size="md" variant="primary" class="ps-3 max-sm:px-2.5 @max-2xl/header:px-2.5" aria-label={entity ? `Add ${noun[1]}` : "Add entries"} onclick={() => (entity ? (adding = true) : openBulk())}><Icon name="plus" size={14} /><span class="max-sm:sr-only @max-2xl/header:sr-only">{entity ? `Add ${noun[1]}` : "Add entries"}</span></Button>
      <Menu>
        {#snippet trigger(props)}
          <Button size="md" icon aria-label="More list actions" {...props}><Icon name="more" size={16} /></Button>
        {/snippet}
        <MenuItem icon="edit" onselect={() => (editingList = true)}>Edit name and description</MenuItem>
        {#if entity}<MenuItem icon="list" onselect={openBulk}>Paste many entries</MenuItem>{/if}
        <MenuItem icon="search" href={pageHref(`/keys/${sk}/${entity ? `${data.holds === 'user' ? 'users' : data.holds === 'device' ? 'devices' : 'ips'}?list=${encodeURIComponent(id)}` : 'events'}`)}>{entity ? `Show in ${holdsLabel(data.holds)}` : "Open events"}</MenuItem>
        <MenuSeparator />
        <MenuItem icon="trash" danger onselect={deleteList}>Delete list</MenuItem>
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
  <ListEntryDialog list={data} entry={editing} name={nameOf(editing)} onclose={() => (editing = null)} onsaved={load} />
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
{#if bulk}
  {@const Editor = bulk}
  <Editor {id} onchange={changed} onclose={() => (bulk = null)} />
{/if}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-8">
  {#if missing}
    <Empty art="lists" title="This list doesn't exist">
      Someone may have deleted it, or it belongs to another key.
      {#snippet action()}<Button size="sm" href={pageHref(`/keys/${sk}/lists`)}>Show all lists</Button>{/snippet}
    </Empty>
  {:else if error && !data}
    <Empty art="offline" title="Couldn't load this list">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex flex-col gap-4">
      {#if data}
        <EntityHeader title={data.name} icon="list" rings={[]} meta={blurb ? about : undefined} />
        <StatStrip items={stats} />
      {:else}
        <div class="h-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
      {/if}
    </header>

    {#if data}
      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Section title={entity && !mixed ? holdsLabel(data.holds) : "Entries"} count={filtered ? data.total : null}>
          {#snippet aside()}
            <span class="flex items-center gap-2">
              {#if kinds.length > 1}
                <Select size="sm" aria-label="Entry kind" bind:value={kind} onchange={() => (page = 1)} options={[["", "Every kind"], ...kinds.map(([k, n]) => [k, `${(ENTRY_NOUNS[k]?.[1] ?? k).replace(/^./, (c) => c.toUpperCase())}, ${nf.format(n)}`])]} />
              {/if}
              <label class="block w-48">
                <span class="sr-only">Search this list</span>
                <Input type="search" size="sm" icon="search" class="text-sm" placeholder="Search" title={data.holds === "user" ? "Matches emails, hashes and notes" : "Matches values and notes"} autocomplete="off" data-page-search value={query} oninput={(e) => onSearch(e.currentTarget.value)} />
              </label>
            </span>
          {/snippet}
          {#if !data.rows.length}
            {#if filtered}
              <Empty art="search" variant="filtered">
                Nothing on {data.name} matches{search ? ` "${search}"` : " that kind"}.
                {#snippet action()}<Button size="sm" onclick={() => { query = ""; search = ""; kind = ""; page = 1; }}>Clear filters</Button>{/snippet}
              </Empty>
            {:else}
              <Empty art="lists" title="{data.name} is empty">
                {entity ? `Add ${noun[1]} here, or select them in ${holdsLabel(data.holds)} and use Add to list.` : "Add entries to start matching them in rules."}
                {#snippet action()}<Button size="sm" variant="primary" onclick={() => (entity ? (adding = true) : openBulk())}>{entity ? `Add ${noun[1]}` : "Add entries"}</Button>{/snippet}
              </Empty>
            {/if}
          {:else}
            <div class="flex flex-col transition-opacity duration-200 {loading ? 'opacity-60' : ''}" aria-busy={loading}>
              <div class="flex h-8 items-center gap-3 border-b border-border text-xs text-muted-foreground">
                <Checkbox label="Select every entry on this page" disabled={!rows.length} checked={allPicked} onchange={(on) => { for (const r of rows) { if (on) selected.add(keyOf(r)); else selected.delete(keyOf(r)); } }} />
                <span class="flex-1">{entity && !mixed ? holdsNoun(data.holds)[0].replace(/^./, (c) => c.toUpperCase()) : "Entry"}</span>
                {#if !sameMeta}<span title={entity ? `Account events on ${app.key.name} in ${rangeInfo.long}` : `Requests on every key in ${rangeInfo.long}`}>{entity ? "Activity" : "Requests"}</span>{/if}
                {#if scored}<span class="w-24 text-end">Risk</span>{/if}
                <span class="w-6" aria-hidden="true"></span>
              </div>
              <EntityList size={rows.length}>
                {#each rows as row (keyOf(row))}
                  {@const link = href(row)}
                  {@const name = nameOf(row)}
                  <EntityRow href={link} primary={name} title={row.entity === "user" ? (row.label ? `${row.label}, ${row.value}` : row.value) : row.value} secondary={subOf(row)} meta={metaOf(row)} scores={scored ? (row.profile?.scores ?? {}) : null}>
                    {#snippet sub()}
                      <span class="max-sm:hidden">{subOf(row)}</span>
                      <span class="block whitespace-normal text-pretty sm:hidden">{subOf(row)}</span>
                    {/snippet}
                    {#snippet lead()}
                      <Checkbox label="Select {name}" checked={selected.has(keyOf(row))} onchange={(on) => { if (on) selected.add(keyOf(row)); else selected.delete(keyOf(row)); }} />
                      {#if row.entity === "user"}
                        <Avatar text={row.label} account={row.value} />
                      {:else if row.entity === "device"}
                        <span class="grid size-6 shrink-0 place-items-center rounded-md bg-foreground/8 text-muted-foreground" aria-hidden="true"><Icon name="monitor" size={13} /></span>
                      {/if}
                    {/snippet}
                    {#snippet end()}
                      <Menu width="w-56">
                        {#snippet trigger(props)}
                          <button {...props} type="button" class="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Actions for {name}">
                            <Icon name="more" size={14} />
                          </button>
                        {/snippet}
                        <MenuItem icon="edit" onselect={() => (editing = row)}>Edit note and expiry</MenuItem>
                        {#if row.expires}<MenuItem icon="clock" onselect={() => clearExpiry(row)}>Keep it until removed</MenuItem>{/if}
                        {#if link}<MenuItem icon="user" href={link}>Open profile</MenuItem>{/if}
                        <MenuSeparator />
                        <MenuItem icon="trash" danger onselect={() => remove(row)}>Remove from list</MenuItem>
                      </Menu>
                    {/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
              {#if data.total > PAGE}
                <div class="flex items-center gap-3 border-t border-border pt-3 text-[13px]">
                  <span class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)}</span>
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
                </div>
              {/if}
            </div>
          {/if}
        </Section>

        <aside class="flex min-w-0 flex-col" aria-label="Rules that use this list">
          <Section title="Rules on {app.key.name}" count={data.rules.length}>
            {#snippet aside()}
              <Button size="sm" variant="ghost" onclick={addRule}>Add a rule</Button>
            {/snippet}
            {#if sameEffect}
              <p class="-mt-1 text-[13px] text-muted-foreground">{ruleEffect(data.rules[0]).replace(/^./, (c) => c.toUpperCase())}.</p>
            {/if}
            <EntityList size={data.rules.length} empty="No rule on this key uses it yet." class={sameEffect ? "-mt-2" : ""}>
              {#each data.rules as r (r.id)}
                <EntityRow href={pageHref(`/keys/${sk}/protection`)} primary={r.name} title={r.name} secondary={[sameEffect ? "" : ruleEffect(r).replace(/^./, (c) => c.toUpperCase()), r.enabled ? "" : "turned off"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase())} />
              {/each}
            </EntityList>
          </Section>
        </aside>
      </div>
    {/if}
  {/if}
</div>

{#if selected.size && !entity}
  <div class="sticky bottom-0 flex items-center gap-2 border-t border-border bg-background px-4 py-2 text-[13px] md:px-5" role="region" aria-label="Selected entries">
    <span class="me-auto font-medium tabular-nums">{pickedName} selected</span>
    <Button size="sm" variant="danger-ghost" class="ps-2" onclick={removePicked}><Icon name="trash" size={14} />Remove</Button>
    <Button size="sm" variant="ghost" onclick={exportPicked}>Export</Button>
    <Button size="sm" variant="ghost" onclick={() => selected.clear()}>Clear</Button>
  </div>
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

{#snippet about()}
  <p class="text-[13px] text-pretty text-muted-foreground">{blurb}</p>
{/snippet}

{#snippet removeMenu()}
  <MenuItem icon="trash" danger onselect={removePicked}>Remove from {data.name}</MenuItem>
{/snippet}
