<script>
import { Icon, Tag } from "../../components/cap/index.js";
import { Card } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { pageHref } from "../../lib/state.svelte.js";
import { isStopped } from "../../views/bots/bots.js";
import Creature from "../../views/bots/Creature.svelte";
import { noteRows, rowsBefore } from "./returning.js";

let { siteKey, bots } = $props();

const SHOWN = 9;
const loose = (b) => (isStopped(b) ? 0 : b.passed);
const top = $derived(
  bots?.toSorted((a, b) => loose(b) - loose(a) || b.n - a.n).slice(0, SHOWN),
);
const rows = $derived(top?.length ?? rowsBefore(siteKey, "bots"));

$effect(() => {
  if (top) noteRows(siteKey, "bots", top.length);
});

const href = $derived(pageHref(`/keys/${siteKey}/bots`));
const flagged = (b) => {
  if (!b.passed) return "None";
  if (b.passed === b.n) return "All";
  const pct = Math.round((b.passed / b.n) * 100);
  return pct < 1 ? "<1%" : `${Math.min(99, pct)}%`;
};
</script>

<Card variant="layered" class="min-w-0" role="region" aria-label="Signal clusters">
  <div class="flex min-h-9 items-center justify-between ps-4 pe-1 pb-1">
    <h2 class="text-sm font-medium">Signal clusters</h2>
    <a {href} class="trail touch flex h-8 items-center gap-1 rounded-[calc(var(--radius)-4px)] px-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover">View all<Icon name="right" size={13} /></a>
  </div>
  <div class="flex min-w-0 flex-1 flex-col rounded-lg bg-background px-4 py-2" style:min-height="{Math.max(6, rows * 2.3125 + 2.6875)}rem">
  {#if top?.length === 0}
    <p class="m-auto text-sm text-muted-foreground">No signal clusters in this period</p>
  {:else if top}
    <div class="flex min-h-7 items-center gap-2.5 border-b border-border text-xs text-muted-foreground" aria-hidden="true">
      <span class="flex-1">Cluster</span>
      <span class="w-14 text-end">Attempts</span>
      <span class="w-14 text-end">Let in</span>
    </div>
    <ul class="flex flex-col divide-y divide-border/60">
      {#each top as b, i (i)}
        <li>
          <a href="{href}?bot={b.id}" class="trail touch -mx-2 flex h-9 items-center gap-2.5 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover">
            <Creature id={b.id} size={22} blocked={isStopped(b)} />
            <span class="flex min-w-0 flex-1 items-center gap-2"><span class="truncate">{b.name}</span>{#if isStopped(b)}<Tag>Blocked</Tag>{/if}</span>
            <span class="w-14 text-end font-medium tabular-nums">{compact(b.n)}<span class="sr-only"> attempts</span></span>
            <span class="w-14 text-end tabular-nums {!isStopped(b) && b.passed ? 'font-semibold text-destructive' : 'text-muted-foreground'}">{flagged(b)}<span class="sr-only"> let in</span></span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
  </div>
</Card>
