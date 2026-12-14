<script>
import {
  Button,
  Empty,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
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
import { ago } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import { COUNT_LABELS } from "../../polish/lists-hooks/entries.js";
import Avatar from "./Avatar.svelte";
import {
  ACTION_TEXT,
  applyBlocks,
  byText,
  DURATIONS,
  expiresText,
  keyLists,
  openBlock,
  TARGET_KINDS,
} from "./blocking.svelte.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import Section from "./Section.svelte";

let { siteKey } = $props();

const PAGE = 50;
const LINKS = { user: "users", device: "devices", ip: "ips" };
const nf = new Intl.NumberFormat();
const lists = keyLists(siteKey);

let action = $state("");
let kind = $state("");
let query = $state("");
let search = $state("");
let page = $state(1);
let data = $state(null);
let error = $state("");
let loading = $state(false);
let seq = 0;

async function load() {
  const my = ++seq;
  loading = true;
  const res = await api(
    "GET",
    `/keys/${siteKey}/blocks${qs({ action, kind, search, page })}`,
  );
  if (my !== seq) return;
  loading = false;
  if (!res || res.error || !Array.isArray(res.rows)) {
    error = res?.error || "Couldn't load blocked entries";
    return;
  }
  error = "";
  data = res;
}

$effect(() => {
  action;
  kind;
  search;
  page;
  load();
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

const pages = $derived(data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1);
const filtered = $derived(!!search || !!action || !!kind);
const sameKind = $derived(
  !!data?.rows.length && new Set(data.rows.map((r) => r.kind)).size === 1,
);
const sameAction = $derived(
  !!data?.rows.length && new Set(data.rows.map((r) => r.action)).size === 1,
);
const nameOf = (r) =>
  r.label ||
  (r.kind === "user"
    ? "Unknown user"
    : r.kind === "country"
      ? countryName(r.value)
      : r.kind === "asn"
        ? `AS${r.value}`
        : r.value);
const targetOf = (r) => ({ kind: r.kind, value: r.value });

const kindOf = (r) =>
  TARGET_KINDS[r.kind] ??
  (r.kind === "asn" ? "Network" : COUNT_LABELS[r.kind]?.[0]) ??
  r.kind;

const subOf = (r) =>
  [
    sameKind ? "" : kindOf(r),
    r.expiresAt ? `until ${expiresText(r).replace(/^until /, "")}` : "",
    r.note,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());

const unblock = (r) =>
  applyBlocks(
    siteKey,
    { action: "unblock", targets: [targetOf(r)] },
    {
      name: nameOf(r),
      onapplied: load,
      restore: [{ target: targetOf(r), block: r }],
    },
  );

const update = (r, changes) =>
  applyBlocks(
    siteKey,
    {
      action: r.action,
      targets: [targetOf(r)],
      expires: r.expiresAt
        ? Math.max(
            Math.round(
              ((r.expiresAt < 1e12 ? r.expiresAt * 1000 : r.expiresAt) -
                Date.now()) /
                1000,
            ),
            60,
          )
        : null,
      ...(r.note && { note: r.note }),
      ...changes,
    },
    {
      name: nameOf(r),
      onapplied: load,
      restore: [{ target: targetOf(r), block: r }],
    },
  );
</script>

<Section title={sameAction ? (ACTION_TEXT[data.rows[0].action] ?? "Blocked") : "Blocked and challenged"} count={data?.total ?? null} asideClass="max-sm:ms-0 max-sm:w-full max-sm:flex-wrap max-sm:pb-1">
  {#snippet aside()}
    {#if !data || data.total || filtered || query}
    <label class="relative block w-44 max-sm:w-auto max-sm:basis-full">
      <span class="sr-only">Search blocked entries</span>
      <Input type="search" size="sm" icon="search" class="text-sm" placeholder="Search" autocomplete="off" data-page-search value={query} oninput={(e) => onSearch(e.currentTarget.value)} />
    </label>
    <label class="max-sm:min-w-0 max-sm:flex-1">
      <span class="sr-only">Action</span>
      <Select size="sm" class="max-sm:w-full max-sm:[&_select]:w-full" bind:value={action} onchange={() => (page = 1)} options={[["", "Any action"], ["block", "Blocked"], ["challenge", "Asked for a code"]]} />
    </label>
    <label class="max-sm:min-w-0 max-sm:flex-1">
      <span class="sr-only">Kind</span>
      <Select size="sm" class="max-sm:w-full max-sm:[&_select]:w-full" bind:value={kind} onchange={() => (page = 1)} options={[["", "Every kind"], ["user", "Users"], ["device", "Devices"], ["ip", "IPs"], ["cidr", "IP ranges"], ["asn", "Networks"], ["country", "Countries"]]} />
    </label>
    {/if}
  {/snippet}

  <p class="-mt-1 text-[13px] text-muted-foreground">
    {sameKind && data?.rows.length ? `Every ${kindOf(data.rows[0]).toLowerCase()} on` : "Everything on"} this key's <a href={pageHref(`/keys/${siteKey}/lists/${lists.block}`)} class="text-foreground underline decoration-foreground/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground">block list</a> or <a href={pageHref(`/keys/${siteKey}/lists/${lists.challenge}`)} class="text-foreground underline decoration-foreground/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground">challenge list</a>.
  </p>

  {#if error && !data}
    <Empty art="offline" title="Couldn't load blocked entries">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else if data && !data.rows.length}
    <Empty art={filtered ? "search" : "blocks"} variant={filtered ? "filtered" : "full"} title={filtered ? "No results" : "Nobody is blocked"}>
      {filtered ? "No blocked or challenged entry matches these filters." : "Block users, devices and IPs from their profile or a pasted list."}
      {#snippet action()}
        {#if filtered}
          <Button size="sm" onclick={() => { query = ""; search = ""; action = ""; kind = ""; page = 1; }}>Clear filters</Button>
        {:else}
          <Button size="sm" variant="primary" onclick={() => openBlock({ siteKey, action: "block", paste: true, onapplied: load })}>Block a list</Button>
        {/if}
      {/snippet}
    </Empty>
  {:else if !data}
    <div class="flex flex-col gap-2 py-1" aria-busy="true">
      {#each Array(6) as _, i (i)}<span class="block h-9 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style:opacity={1 - i * 0.12}></span>{/each}
    </div>
  {:else}
    <div class="flex flex-col transition-opacity duration-200 {loading ? 'opacity-60' : ''}" aria-busy={loading}>
      <div class="flex h-8 items-center gap-3 border-b border-border text-xs text-muted-foreground max-lg:hidden">
        <span class="flex-1">Entry</span>
        {#if !sameAction}<span class="w-40">Action</span>{/if}
        <span class="w-32 text-end">Added</span>
        <span class="w-6" aria-hidden="true"></span>
      </div>
      <EntityList size={data.rows.length} class="-mt-1 max-lg:mt-0">
        {#each data.rows as r (`${r.kind}:${r.value}`)}
          {@const link = LINKS[r.kind] ? pageHref(`/keys/${siteKey}/${LINKS[r.kind]}/${encodeURIComponent(r.value)}`) : null}
          <EntityRow href={link} primary={nameOf(r)} title={r.value} secondary={subOf(r)}>
            {#snippet sub()}
              <span class="max-lg:hidden">{subOf(r)}</span>
              <span class="block whitespace-normal text-pretty lg:hidden">
                {#if !sameAction}<span class={r.action === "challenge" ? "text-warning-ink" : "text-destructive"}>{ACTION_TEXT[r.action] ?? r.action}</span>{", "}{/if}{subOf(r) ? `${subOf(r)}, ` : ""}{r.addedAt ? `added ${ago(r.addedAt)}` : ""}
              </span>
            {/snippet}
            {#snippet lead()}
              {#if r.kind === "user" || r.kind === "email"}<Avatar text={r.label} account={r.kind === "user" ? r.value : null} />{/if}
            {/snippet}
            {#snippet end()}
              {#if !sameAction}
                <span class="flex w-40 shrink-0 items-center gap-1.5 text-[13px] max-lg:hidden {r.action === 'challenge' ? 'text-warning-ink' : 'text-destructive'}">
                  <Icon name={r.action === "challenge" ? "shield" : "ban"} size={13} />
                  {ACTION_TEXT[r.action] ?? r.action}
                </span>
              {/if}
              <span class="flex w-32 shrink-0 flex-col items-end text-[13px] max-lg:hidden">
                <span class="tabular-nums" title={r.addedAt ? new Date(r.addedAt).toLocaleString() : undefined}>{r.addedAt ? ago(r.addedAt) : ""}</span>
                {#if byText(r.by)}<span class="max-w-full truncate text-xs text-muted-foreground" title={byText(r.by)}>by {byText(r.by)}</span>{/if}
              </span>
              <Menu width="w-52">
                {#snippet trigger(props)}
                  <button {...props} type="button" class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Change or remove {nameOf(r)}"><Icon name="more" size={15} /></button>
                {/snippet}
                <MenuItem icon="check" onselect={() => unblock(r)}>Unblock</MenuItem>
                {#if r.action === "challenge"}
                  <MenuItem icon="ban" onselect={() => update(r, { action: "block" })}>Block instead</MenuItem>
                {:else}
                  <MenuItem icon="shield" onselect={() => update(r, { action: "challenge" })}>Ask for a code instead</MenuItem>
                {/if}
                <MenuSeparator />
                <MenuLabel>Keep for</MenuLabel>
                {#each DURATIONS as [v, text] (v)}
                  <MenuItem inset onselect={() => update(r, { expires: v === "forever" ? null : Number(v) })}>{v === "forever" ? "Until you unblock" : `${text} from now`}</MenuItem>
                {/each}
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
