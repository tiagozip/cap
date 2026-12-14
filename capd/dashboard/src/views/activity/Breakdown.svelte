<script>
import {
  Button,
  Dialog,
  Icon,
  Input,
  Skeleton,
} from "../../components/cap/index.js";
import { Card, SlidingTabs } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";

let {
  tabs,
  tint = "var(--foreground)",
  stale = false,
  onpick,
  href,
  onpeek,
  visible = 8,
  label,
  class: cls = "",
} = $props();

let active = $state(tabs[0].id);
let details = $state(false);
let query = $state("");
let sort = $state("n");
let settled = $state(false);

$effect(() => {
  const t = setTimeout(() => {
    settled = true;
  }, 600);
  return () => clearTimeout(t);
});

const tab = $derived(tabs.find((t) => t.id === active) ?? tabs[0]);
const rows = $derived(tab.rows);
const peak = $derived(
  Math.max(1, ...(rows ?? samples.breakdown).map((r) => r.n)),
);

const filtered = $derived(
  query.trim()
    ? (rows ?? []).filter((r) =>
        tab.name(r).toLowerCase().includes(query.trim().toLowerCase()),
      )
    : (rows ?? []),
);

const share = (r) => (r.n ? (r.blocked ?? 0) / r.n : 0);

const ordered = (list) =>
  [...list].sort(
    (a, b) =>
      (sort === "n" || !tab.risk
        ? 0
        : (b.n >= 5 ? share(b) : -1) - (a.n >= 5 ? share(a) : -1)) ||
      b.n - a.n ||
      tab.name(a).localeCompare(tab.name(b)),
  );
</script>

{#snippet sorter(id, label, width = "w-16")}
  <button
    type="button"
    class="-mx-1 flex h-6 {width} shrink-0 items-center justify-end gap-0.5 rounded px-1 outline-none duration-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {sort === id ? 'text-foreground' : ''}"
    aria-pressed={sort === id}
    title="Sort by {label.toLowerCase()}"
    onclick={() => (sort = id)}
  >
    <Icon name="down" size={12} class={sort === id ? "" : "opacity-0"} />
    {label}
  </button>
{/snippet}

{#snippet header()}
  <div class="flex items-center gap-2 px-2 pb-1 text-[11px] font-medium text-muted-foreground">
    <span class="mr-auto">{tab.column}</span>
    {#if tab.risk}
      {@render sorter("blocked", tab.riskLabel ?? "Blocked", "w-12")}
      {@render sorter("n", tab.countLabel ?? "Events", "w-14")}
    {:else}
      <span class="w-14 text-right">{tab.countLabel ?? "Events"}</span>
    {/if}
  </div>
{/snippet}

{#snippet row(r, i)}
  {@const s = share(r)}
  <li>
    <svelte:element
      this={href ? "a" : "button"}
      type={href ? undefined : "button"}
      href={href?.([`${tab.field}:${r.value}`])}
      class="group relative flex w-full items-center gap-2 rounded-md px-2 text-left min-h-8 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] transition-[scale] duration-150"
      onpointerenter={() => onpeek?.(tab.field, r.value)}
      onpointerleave={() => onpeek?.(tab.field, null)}
      onfocus={() => onpeek?.(tab.field, r.value)}
      onblur={() => onpeek?.(tab.field, null)}
      title="Show events where {tab.column.toLowerCase()} is {tab.name(r)}"
      onclick={() => {
        details = false;
        if (!href) onpick([`${tab.field}:${r.value}`]);
      }}
    >
      <span
        class="{settled ? 'bar' : ''} absolute inset-y-0 left-0 rounded-md transition-[width,background-color] duration-300 ease-(--ease-out) motion-reduce:transition-none"
        style:width="{Math.max(1.5, (r.n / peak) * 100)}%"
        style:background="color-mix(in oklab, {tint} 10%, transparent)"
        style:--delay="{Math.min(i, 8) * 28}ms"
      ></span>
      <span data-bone="ignore" class="trail absolute inset-0 rounded-md bg-foreground/0 duration-100 [@media(hover:hover)]:group-hover:bg-foreground/[0.035]"></span>
      <span class="relative flex min-w-0 flex-1 items-center gap-2">
        {#if tab.icon}{@render tab.icon(r)}{/if}
        <span class="line-clamp-3 leading-5">{tab.name(r)}</span>
      </span>
      {#if tab.risk}
        <span class="relative shrink-0 text-right text-xs tabular-nums w-10 {s >= 0.1 ? 'font-medium text-destructive' : 'text-muted-foreground'}">
          {s ? `${s < 0.01 ? "<1" : Math.round(s * 100)}%` : "0%"}
        </span>
      {/if}
      <span class="relative shrink-0 text-right font-medium tabular-nums w-12">{compact(r.n)}</span>
    </svelte:element>
  </li>
{/snippet}

{#snippet content()}
    {#if tab.body}
      {@render tab.body()}
    {:else}
      <Skeleton class="skeleton-fill" data={rows} sample={samples.breakdown} empty={rows?.length === 0} preload={tab.image && rows?.slice(0, visible).map(tab.image)} label="Loading {tab.label.toLowerCase()}">
        {#snippet emptyMessage()}
          <p class="m-auto max-w-56 text-center text-sm text-balance text-muted-foreground">{tab.empty}</p>
        {/snippet}
        {#snippet children(list)}
          {@render header()}
          <ul class="flex flex-col gap-0.5">
            {#each ordered(list).slice(0, visible) as r, i (r.value)}{@render row(r, i)}{/each}
          </ul>
          {#if list.length > visible}
            <div class="mt-auto flex justify-center pt-2">
              <Button variant="ghost" size="sm" onclick={() => (details = true)}>
                Show all {list.length}
              </Button>
            </div>
          {/if}
        {/snippet}
      </Skeleton>
    {/if}
{/snippet}

<Card variant="layered" class="min-w-0 {cls}">
<div class="flex flex-1 flex-col">
  <div class="overflow-x-auto px-1 pb-1">
    <SlidingTabs
      {label}
      tabs={tabs.map((t) => ({ id: t.id, label: t.label }))}
      bind:value={active}
      flat
      pillClass="rounded-lg bg-background"
      activeTabClass="text-foreground"
      tabClass="rounded-lg px-3 py-1.5 text-sm font-medium"
    />
  </div>

  <div
    class="flex flex-1 flex-col rounded-lg bg-background p-3 lg:min-h-72 transition-opacity duration-200 {stale ? 'opacity-60' : ''}"
  >
    {@render content()}
  </div>
</div>
</Card>

{#if details}
  <Dialog title={tab.label} size="md" onclose={() => ((details = false), (query = ""))}>
    <Input icon="search" type="search" placeholder="Search {tab.label.toLowerCase()}" aria-label="Search {tab.label.toLowerCase()}" bind:value={query} />
    <div class="-mx-2 max-h-[60dvh] overflow-y-auto">
      {@render header()}
      <ul class="flex flex-col gap-0.5">
        {#each ordered(filtered) as r, i (r.value)}{@render row(r, i)}{/each}
      </ul>
      {#if !filtered.length}
        <p class="py-8 text-center text-sm text-muted-foreground">Nothing matches "{query}"</p>
      {/if}
    </div>
  </Dialog>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .bar {
      transform-origin: left;
      animation: bar-in 560ms var(--ease-out) var(--delay) backwards;
    }
  }

  @keyframes bar-in {
    from {
      transform: scaleX(0);
    }
  }
</style>
