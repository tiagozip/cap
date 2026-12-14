<script>
import {
  Button,
  Empty,
  Icon,
  Input,
  PageHeader,
} from "../../components/cap/index.js";
import { SlidingTabs } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { app, navigate, pageHref, pageQuery } from "../../lib/state.svelte.js";
import { ACTION_LABELS } from "../rules/rules.js";
import BlockedList from "./BlockedList.svelte";
import { isKeyList, keyLists, openBlock } from "./blocking.svelte.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import ListFormDialog from "./ListFormDialog.svelte";
import { createdOn, holdsLabel, holdsNoun, sameNames } from "./list-kinds.js";
import { loadEntityLists } from "./lists.svelte.js";
import Section from "./Section.svelte";

const sk = app.key.siteKey;
const nf = new Intl.NumberFormat();

let data = $state(null);
let error = $state("");
let creating = $state(false);
let query = $state("");
let reload = $state(0);
let view = $state(pageQuery().get("view") === "blocked" ? "blocked" : "lists");

const pickView = (v) => {
  view = v;
  history.replaceState(
    null,
    "",
    pageHref(`/keys/${sk}/lists${v === "blocked" ? "?view=blocked" : ""}`),
  );
};

async function load() {
  const res = await api("GET", `/keys/${sk}/lists`);
  if (!res?.lists) {
    error = res?.error || "Couldn't load lists";
    return;
  }
  error = "";
  data = res;
}
load();

const twins = $derived(sameNames(data?.lists ?? []));
const shown = $derived.by(() => {
  const q = query.trim().toLowerCase();
  const lists = (data?.lists ?? []).toSorted(
    (a, b) => isKeyList(sk, b.id) - isKeyList(sk, a.id),
  );
  return q
    ? lists.filter((l) =>
        `${l.name} ${l.description} ${holdsLabel(l.holds)}`
          .toLowerCase()
          .includes(q),
      )
    : lists;
});

const created = (id) => {
  loadEntityLists(sk);
  navigate({ view: "key", siteKey: sk, tab: "lists", id });
};

const secondLine = (l) => {
  const parts = [];
  if (l.blocklist || l.id === keyLists(sk).block)
    parts.push("This key's block list");
  else if (l.id === keyLists(sk).challenge)
    parts.push("This key's challenge list");
  else if (l.source === "disposable")
    parts.push("Imported from disposable-email-domains");
  if (l.description && !parts.length) parts.push(l.description);
  if (twins.has(l.name)) parts.push(createdOn(l.created));
  return parts.join(", ");
};

const usage = (l) =>
  l.rules.length
    ? `${ACTION_LABELS[l.rules[0].action] ?? "Matches"}${l.rules.length > 1 ? `, ${l.rules.length} rules` : ""}`
    : "Not used here";
</script>

<PageHeader title={view === "blocked" ? "Blocked" : "Lists"}>
  {#snippet nav()}
    <nav class="flex items-stretch gap-5 self-stretch max-md:hidden" aria-label="Lists and blocks">
      {#each [["lists", "Lists"], ["blocked", "Blocked"]] as [id, label] (id)}
        <a
          href={pageHref(`/keys/${sk}/lists`)}
          aria-current={view === id ? "page" : undefined}
          class="flex items-center rounded-sm text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring {view === id ? 'font-medium text-foreground' : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
          onclick={(e) => {
            e.preventDefault();
            pickView(id);
          }}
        >{label}</a>
      {/each}
    </nav>
  {/snippet}
  {#snippet actions()}
    {#if view === "blocked"}
      <Button size="md" variant="primary" class="ps-3" onclick={() => openBlock({ siteKey: sk, action: "block", paste: true, onapplied: () => (reload += 1) })}><Icon name="plus" size={14} />Block a list</Button>
    {:else}
      <Button size="md" variant="primary" class="ps-3" onclick={() => (creating = true)}><Icon name="plus" size={14} />New list</Button>
    {/if}
  {/snippet}
</PageHeader>

{#if creating}
  <ListFormDialog onclose={() => (creating = false)} onsaved={created} />
{/if}

<div class="flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-5">
  <SlidingTabs label="View" tabs={[{ id: "lists", label: "Lists" }, { id: "blocked", label: "Blocked" }]} indicator="underline" value={view} onChange={pickView} pillClass="bg-foreground" tabClass="h-12 px-2 text-sm font-medium" class="-ms-2 -mt-3 gap-1 self-start md:hidden" />

  {#if view === "blocked"}
    {#key reload}<BlockedList siteKey={sk} />{/key}
  {:else}
    <Section title="Lists" count={data?.lists.length ?? null}>
      {#snippet aside()}
        {#if (data?.lists.length ?? 0) > 6}
          <label class="relative block w-44 max-sm:w-36">
            <span class="sr-only">Search lists</span>
            <Input type="search" size="sm" icon="search" class="text-sm" placeholder="Search lists" autocomplete="off" data-page-search bind:value={query} />
          </label>
        {/if}
      {/snippet}
      {#if error && !data}
        <Empty art="offline" title="Couldn't load lists">
          {error}
          {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
        </Empty>
      {:else if data && !data.lists.length}
        <Empty art="lists" title="No lists yet">
          Put users, devices or IPs on a list, then match them in a rule.
          {#snippet action()}<Button size="sm" variant="primary" onclick={() => (creating = true)}>Create a list</Button>{/snippet}
        </Empty>
      {:else if data && !shown.length}
        <Empty art="search" variant="filtered">
          No list name or description has "{query.trim()}" in it.
          {#snippet action()}<Button size="sm" onclick={() => (query = "")}>Clear search</Button>{/snippet}
        </Empty>
      {:else if !data}
        <div class="flex flex-col gap-2 py-1" aria-busy="true">
          {#each Array(4) as _, i (i)}<span class="block h-9 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style:opacity={1 - i * 0.15}></span>{/each}
        </div>
      {:else}
        <div class="-mt-1 flex h-8 items-center gap-3 border-b border-border text-xs text-muted-foreground max-lg:hidden">
          <span class="flex-1">List</span>
          <span class="w-36 text-end" title="What the rules on {app.key.name} do with each list">Rules on {app.key.name}</span>
          <span class="w-40 text-end">Entries</span>
        </div>
        <EntityList size={shown.length} class="-mt-3 max-lg:mt-0">
          {#each shown as l (l.id)}
            {@const line = secondLine(l)}
            {@const noun = Object.values(l.counts ?? {}).filter(Boolean).length > 1 ? ["entry", "entries"] : holdsNoun(l.holds)}
            <EntityRow href={pageHref(`/keys/${sk}/lists/${encodeURIComponent(l.id)}`)} primary={l.name} title={l.name} secondary={line}>
              {#snippet sub()}
                <span class="max-lg:hidden">{line}</span>
                <span class="block whitespace-normal text-pretty lg:hidden">{line}{#if line}<br />{/if}<span class={l.rules.length ? "text-foreground" : ""}>{usage(l)}</span></span>
              {/snippet}
              {#snippet end()}
                <span class="w-36 shrink-0 truncate text-end text-[13px] max-lg:hidden {l.rules.length ? '' : 'text-muted-foreground'}" title={l.rules.map((r) => r.name).join(", ") || undefined}>{usage(l)}</span>
                <span class="w-40 shrink-0 text-end text-[13px] whitespace-nowrap tabular-nums max-lg:w-auto">{nf.format(l.count)} <span class="text-muted-foreground">{l.count === 1 ? noun[0] : noun[1]}</span></span>
              {/snippet}
            </EntityRow>
          {/each}
        </EntityList>
      {/if}
    </Section>
  {/if}
</div>
