<script>
import { tick, untrack } from "svelte";
import { Button, Icon, Input, ZeroRows } from "../../components/cap/index.js";
import { Card, SlidingTabs } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { kept, noteRows, rowsBefore } from "../../polish/overview/returning.js";
import { entityHover } from "../accounts/entity/hover.svelte.js";

let { tabs, href, onpeek, visible = 9, label, class: cls = "" } = $props();

const siteKey = app.key?.siteKey;
const first = untrack(() => tabs[0].id);
const place = `${siteKey}:${first}`;
const expected = rowsBefore(siteKey, first);
const memory = kept.get(place) ?? {};
kept.set(place, memory);

let active = $state(memory.active ?? first);
let sort = $state(memory.sort ?? "n");
let query = $state("");
let all = $state(false);
let base = $state(0);
let extra = $state(0);
let box = $state();
let card = $state(null);
let fewer = $state(null);
let closing = null;
let list = $state();
let more = $state(null);

$effect(() => {
  Object.assign(memory, { active, sort });
});

const tab = $derived(tabs.find((t) => t.id === active) ?? tabs[0]);
const rows = $derived(tab.rows);
const reserve = $derived(
  Math.max(
    3,
    ...tabs.map((t) => Math.min(visible, t.rows?.length ?? expected)),
  ),
);

$effect(() => {
  if (tabs.every((t) => t.rows)) noteRows(siteKey, first, reserve);
});

const wanted = $derived(query.trim().toLowerCase());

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

const shown = $derived(
  ordered(
    (rows ?? []).filter(
      (r) => !wanted || tab.name(r).toLowerCase().includes(wanted),
    ),
  ).slice(0, all ? undefined : visible),
);

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const settle = () => {
  for (const a of card?.getAnimations() ?? []) a.cancel();
};

const reset = () => {
  settle();
  all = false;
  query = "";
};

const unroll = (from, to, duration) => {
  const style = getComputedStyle(card);
  const edge = (cut) =>
    `inset(-1px -1px ${cut}px -1px round ${style.borderRadius})`;
  return card.animate(
    [
      { clipPath: from == null ? style.clipPath : edge(from) },
      { clipPath: edge(to) },
    ],
    {
      duration: still ? 0 : duration,
      easing: style.getPropertyValue("--ease-out"),
      fill: "forwards",
    },
  );
};

const expand = async () => {
  const room = list.clientHeight;
  base = box.offsetHeight;
  extra = 0;
  all = true;
  await tick();
  extra = Math.max(0, Math.min(340, list.scrollHeight - room));
  const opening = unroll(extra, -1, 200);
  opening.finished.then(
    () => !closing && opening.cancel(),
    () => {},
  );
  await tick();
  fewer?.focus({ preventScroll: true });
  card.scrollIntoView({
    block: "nearest",
    behavior: still ? "auto" : "smooth",
  });
};

const collapse = async () => {
  if (closing || !all) return;
  const inside = card.contains(document.activeElement);
  const running = card.getAnimations().some((a) => a.playState === "running");
  closing = unroll(running ? null : -1, extra, 160);
  await closing.finished.catch(() => {});
  closing = null;
  if (!card) return;
  reset();
  await tick();
  if (inside) more?.focus({ preventScroll: true });
};

const sortBy = (id) => {
  sort = id;
  list?.scrollTo({ top: 0 });
};
</script>

{#snippet sorter(id, label, width = "w-16")}
  <button
    type="button"
    class="-mx-1 flex h-6 {width} shrink-0 items-center justify-end gap-0.5 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {sort === id ? 'text-foreground' : ''}"
    aria-pressed={sort === id}
    title="Sort by {label.toLowerCase()}"
    onclick={() => sortBy(id)}
  >
    <Icon name="down" size={12} class={sort === id ? "" : "opacity-0"} />
    {label}
  </button>
{/snippet}

{#snippet header()}
  <div class="flex min-h-7 shrink-0 items-center gap-2 border-b border-border text-xs text-muted-foreground">
    <span class="mr-auto">{tab.column}</span>
    {#if tab.risk}
      {@render sorter("blocked", "Block rate", "w-20")}
      {@render sorter("n", "Events", "w-14")}
    {:else}
      <span class="w-14 text-right">Events</span>
    {/if}
  </div>
{/snippet}

{#snippet row(r)}
  {@const s = share(r)}
    <a
      href={href([`${tab.field}:${r.value}`])}
      class="trail touch -mx-2 flex h-9 w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [@media(hover:hover)]:hover:bg-nav-hover"
      onpointerenter={() => onpeek?.(tab.field, r.value)}
      onpointerleave={() => onpeek?.(tab.field, null)}
      onfocus={() => onpeek?.(tab.field, r.value)}
      onblur={() => onpeek?.(tab.field, null)}
      title={["asn_org", "agent"].includes(tab.field) ? undefined : `Show events where ${tab.column.toLowerCase()} is ${tab.name(r)}`}
    >
      <span class="flex min-w-0 flex-1 items-center gap-2">
        {#if tab.icon}{@render tab.icon(r)}{/if}
        <span class="truncate leading-5" {@attach tab.field === "asn_org" ? entityHover("network", r.label, { known: { org: r.value } }) : tab.field === "agent" && entityHover("agent", r.value)}>{tab.name(r)}</span>
      </span>
      {#if tab.risk}
        <span class="w-10 shrink-0 text-right tabular-nums {s >= 0.1 && r.n >= 5 ? 'font-medium text-destructive' : 'text-muted-foreground'}">
          {s ? `${s < 0.01 ? "<1" : Math.round(s * 100)}%` : ""}
        </span>
      {/if}
      <span class="w-12 shrink-0 text-right font-medium tabular-nums">{compact(r.n)}</span>
    </a>
{/snippet}

{#snippet content()}
    {#if tab.body}
      {@render tab.body()}
    {:else}
      {#if rows?.length === 0 && tab.off}
        <p class="m-auto max-w-56 text-center text-sm text-balance text-muted-foreground">{tab.empty}</p>
      {:else if rows?.length === 0}
        {@render header()}
        <ZeroRows label={tab.empty} />
      {:else}
          {@render header()}
          <div
            bind:this={list}
            class="-mx-2 flex-1 px-2 {all ? 'reel min-h-0 basis-0 overflow-y-auto overscroll-contain pb-6' : rows?.length > visible ? '[mask-image:linear-gradient(to_top,transparent_0.5rem,#000_4.5rem)]' : ''}"
          >
            <ul class="flex flex-col divide-y divide-border/60">
              {#each shown as r, i (i)}<li>{@render row(r)}</li>{/each}
            </ul>
            {#if rows && !shown.length}
              <p class="py-8 text-center text-sm text-muted-foreground">Nothing matches "{query}"</p>
            {/if}
          </div>
          {#if rows?.length > visible}
            {#if all}
              <div
                role="search"
                class="flex h-8 shrink-0 items-center gap-1"
              >
                <Input size="sm" icon="search" type="search" placeholder="Search {tab.label.toLowerCase()}" aria-label="Search {tab.label.toLowerCase()}" bind:value={query} />
                <Button variant="ghost" size="sm" bind:ref={fewer} class="shrink-0 text-muted-foreground [@media(hover:hover)]:hover:text-foreground" onclick={collapse}>Show fewer</Button>
              </div>
            {:else}
              <button bind:this={more} type="button" class="group absolute inset-x-0 bottom-0 flex h-11 cursor-pointer items-end justify-center rounded-md pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Show all {rows.length}" title="Show all {rows.length}" onclick={expand}>
                <Icon name="down" size={18} class="text-muted-foreground [@media(hover:hover)]:group-hover:text-foreground" />
              </button>
            {/if}
          {/if}
      {/if}
    {/if}
{/snippet}

<svelte:window
  onkeydown={(e) => {
    if (!all || e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    collapse();
  }}
  onpointerdown={(e) => {
    if (all && !box.contains(e.target)) collapse();
  }}
/>

<div bind:this={box} class="relative grid min-w-0 {all ? 'over z-20' : ''} {cls}" style:height={all ? `${base}px` : null}>
<Card variant="layered" bind:ref={card} class="min-w-0 scroll-my-4 {all ? 'absolute inset-x-0 top-0' : ''}" style={all ? `height: ${base + extra}px` : null}>
<div class="flex flex-1 flex-col">
  <div class="flex min-h-9 items-center overflow-x-auto pb-1">
    <SlidingTabs
      {label}
      tabs={tabs.map((t) => ({ id: t.id, label: t.label }))}
      bind:value={active}
      onChange={reset}
      flat
      pillClass="rounded-lg bg-background"
      activeTabClass="text-foreground"
      tabClass="rounded-lg px-3 py-1.5 text-sm font-medium"
    />
  </div>

  <div
    class="relative flex flex-1 flex-col rounded-lg bg-background px-4 pt-2 pb-2"
    style:min-height="{reserve * 2.3125 + 2.75}rem"
  >
    {@render content()}
  </div>
</div>
</Card>
</div>

<style>
  .over {
    filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.06))
      drop-shadow(0 12px 24px rgb(0 0 0 / 0.12));
  }

  .reel {
    scrollbar-width: none;
    mask-image: linear-gradient(#000 calc(100% - 24px), transparent);
  }
</style>
