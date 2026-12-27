<script>
import { tick, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { Button, Empty } from "../../components/cap/index.js";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "../../components/ui/index.js";
import { wantLabels } from "../../lib/account-labels.svelte.js";
import { ruleNames } from "../../lib/catalog.svelte.js";
import { nf } from "../../lib/locale.js";
import { toast } from "../../lib/ui.svelte.js";
import { scrollToTop } from "../../lib/utils.js";
import { ask, recall } from "../explore/answers.js";
import GroupsTable from "../explore/GroupsTable.svelte";
import { accountsOn } from "../keyTabs.js";
import { groupRequest } from "./grouped.js";
import Selection from "./Selection.svelte";

let {
  siteKey,
  by,
  tree,
  range,
  beat = 0,
  onfilter,
  onexclude,
  empty,
} = $props();

const PAGE = 50;
const DEEPEST = 1001;
const PATH = $derived(`/keys/${siteKey}/explore`);

let sort = $state("events");
let page = $state(0);
let data = $state.raw(null);
let error = $state("");
let everything = $state(false);
let table = $state(null);
const selected = new SvelteSet();
let seq = 0;

const wanted = (at = page, order = sort) =>
  groupRequest({ by, tree, range, sort: order, page: at });
const warm = (at, order) => ask("POST", PATH, wanted(at, order));
const warmPage = (at) => at >= 0 && at < pages && warm(at);

async function load() {
  const my = ++seq;
  const group = by;
  const body = wanted();
  const show = (res) => {
    error = "";
    data = { ...res, by: group };
    if (group === "account")
      wantLabels(
        siteKey,
        res.rows.map((r) => r.value),
      );
  };
  const known = recall("POST", PATH, body);
  if (known) show(known);
  const res = await ask("POST", PATH, body);
  if (my !== seq || (res && res === known)) return;
  if (res && !res.error) return show(res);
  error = res?.error ?? "Couldn't load these groups";
  if (!data) return;
  page = data.page;
  toast("Couldn't load these groups, try again", "error");
}

const clear = () => {
  everything = false;
  selected.clear();
};

let scope = "";
let grouped = null;
$effect(() => {
  const next = JSON.stringify([by, tree, range]);
  beat;
  untrack(() => {
    if (next !== scope) {
      scope = next;
      if (by !== grouped) sort = "events";
      grouped = by;
      page = 0;
      clear();
    }
    load();
  });
});

const turn = async (d) => {
  page += d;
  clear();
  await load();
  await tick();
  scrollToTop(table);
  warmPage(page + d);
};

const rows = $derived(data?.rows ?? []);
const pages = $derived(
  data ? Math.min(DEEPEST, Math.max(1, Math.ceil(data.total / PAGE))) : 1,
);
const pageState = $derived.by(() => {
  if (everything) return "all";
  const n = rows.filter((r) => selected.has(r.value)).length;
  return !n ? "none" : n === rows.length ? "all" : "some";
});
const pick = (value, on) => {
  if (everything) {
    everything = false;
    for (const r of rows) selected.add(r.value);
  }
  selected[on ? "add" : "delete"](value);
};
const pickPage = (on) => {
  everything = false;
  if (!on) selected.clear();
  else for (const r of rows) selected.add(r.value);
};
const people = $derived(accountsOn(siteKey));
</script>

<div bind:this={table} class="ev-groups @container min-h-[60vh] scroll-mt-40 border-t border-border md:scroll-mt-28">
  {#if error && !data}
    <div class="px-5">
      <Empty art="offline" title="Couldn't load these groups">
        {error}
        {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
      </Empty>
    </div>
  {:else if data && !rows.length}
    <div class="px-5">{@render empty()}</div>
  {:else if data}
    <GroupsTable
      {rows}
      groupBy={data.by}
      {siteKey}
      rules={ruleNames.names}
      {sort}
      {onfilter}
      {onexclude}
      onwarm={(id) => id !== sort && warm(0, id)}
      onsort={(id) => {
        sort = id;
        page = 0;
        clear();
        load();
      }}
      picked={(value) => everything || selected.has(value)}
      {pageState}
      onpick={people ? pick : undefined}
      onpickpage={pickPage}
    />
    <div class="flex items-center gap-3 border-t border-border px-4 py-3 text-sm md:px-5">
      <span role="status" class="me-auto text-muted-foreground tabular-nums">
        {nf.format(data.page * PAGE + 1)} to {nf.format(data.page * PAGE + rows.length)} of {nf.format(data.total)}
      </span>
      {#if pages > 1}
        <Pagination class="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious disabled={!page} onpointerenter={() => warmPage(page - 1)} onfocus={() => warmPage(page - 1)} onclick={() => turn(-1)} />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext disabled={page + 1 >= pages} onpointerenter={() => warmPage(page + 1)} onfocus={() => warmPage(page + 1)} onclick={() => turn(1)} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      {/if}
    </div>
    {#if selected.size || everything}
      <Selection
        {siteKey}
        by={data.by}
        picked={[...selected]}
        count={selected.size}
        {rows}
        total={data.total}
        bind:everything
        tree={() => tree}
        range={() => range}
        onclear={clear}
        onapplied={() => {
          clear();
          load();
        }}
      />
    {/if}
  {/if}
</div>

<style>
  .ev-groups :global([data-slot="table-container"]) {
    border: 0;
    border-radius: 0;
  }

  .ev-groups :global([data-slot="table-cell"]) {
    height: 2.75rem;
    padding: 0.375rem 0.5rem;
    vertical-align: middle;
  }

  .ev-groups :global([data-slot="table-head"]) {
    padding-inline: 0.5rem;
  }

  .ev-groups
    :global(:is([data-slot="table-head"], [data-slot="table-cell"]):first-child) {
    padding-inline-start: 1.25rem;
  }

  .ev-groups
    :global(:is([data-slot="table-head"], [data-slot="table-cell"]):last-child) {
    padding-inline-end: 1.25rem;
  }
</style>
