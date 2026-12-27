<script>
import { compact } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { DAY, dayFmt } from "./days.js";

let { history, from, first, since = null, range } = $props();

const LEAST = 14;
const HEIGHT = 72;

const skip = $derived(
  Math.max(
    0,
    Math.min(
      history.length - LEAST,
      Math.floor((Math.min(first, range.from) - from) / DAY) - 1,
    ),
  ),
);
const start = $derived(from + skip * DAY);
const days = $derived(history.slice(skip));
const peak = $derived(Math.max(1, ...days));
const blocked = $derived(
  since != null && since >= start ? (since - start) / DAY / days.length : null,
);
const inRange = (i) =>
  start + (i + 1) * DAY > range.from && start + i * DAY < range.to;
let at = $state(null);

const point = (e) => {
  const box = e.currentTarget.getBoundingClientRect();
  const i = Math.floor(((e.clientX - box.left) / box.width) * days.length);
  at = Math.min(days.length - 1, Math.max(0, i));
};
</script>

<figure class="flex flex-col gap-2">
  <figcaption class="flex items-baseline justify-between text-xs text-muted-foreground tabular-nums">
    {#if at == null}
      <span>Attempts a day</span>
      <span>Peak {compact(peak)}</span>
    {:else}
      <span>{dayFmt.format(start + at * DAY)}</span>
      <span class="font-medium text-foreground">{nf.format(days[at])}</span>
    {/if}
  </figcaption>
  <div
    class="relative flex items-end gap-px"
    style:height="{HEIGHT}px"
    role="img"
    aria-label="Attempts a day from {dayFmt.format(start)} to today, {nf.format(peak)} at most"
    onpointermove={point}
    onpointerleave={() => (at = null)}
  >
    {#each days as n, i (i)}
      <span class="flex h-full min-w-0 flex-1 items-end">
        <span
          class="bar w-full rounded-[2px] {!n ? 'bg-border' : since != null && start + i * DAY >= since ? 'bg-foreground/30' : 'bg-(--chart-3)'}"
          style:height="{n ? Math.max(3, (n / peak) * HEIGHT) : 2}px"
          style:opacity={(at == null || at === i ? 1 : 0.5) * (inRange(i) || !n ? 1 : 0.45)}
        ></span>
      </span>
    {/each}
    {#if blocked != null}
      <span class="pointer-events-none absolute inset-y-0 border-s border-dashed border-destructive" style:left="{blocked * 100}%" aria-hidden="true">
        <span class="absolute top-0 rounded-sm bg-(--pane-bg) px-1 text-xs whitespace-nowrap text-destructive {blocked > 0.5 ? 'end-1' : 'start-1'}">Blocked</span>
      </span>
    {/if}
  </div>
  <div class="flex justify-between text-xs text-muted-foreground tabular-nums" aria-hidden="true">
    <span>{dayFmt.format(start)}</span>
    <span>Today</span>
  </div>
</figure>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .bar {
      transition: opacity 100ms var(--ease-out);
    }
  }
</style>
