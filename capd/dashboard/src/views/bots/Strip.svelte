<script>
import { compact } from "../../lib/format.js";
import { barHeight, DAY, dayFmt } from "./days.js";

let {
  history,
  from,
  since = null,
  range,
  group = 3,
  height = 28,
  class: className = "",
} = $props();

const bars = $derived(
  Array.from({ length: Math.ceil(history.length / group) }, (_, i) =>
    history.slice(i * group, (i + 1) * group).reduce((a, b) => a + b, 0),
  ),
);
const peak = $derived(Math.max(1, ...bars));
const days = $derived(history.filter(Boolean).length);
let at = $state(null);
let width = 0;
let label = $state(0);
const x = $derived(
  at == null
    ? 0
    : Math.min(
        width - label,
        Math.max(0, ((at + 0.5) / bars.length) * width - label / 2),
      ),
);
const first = $derived(from + at * group * DAY);
const last = $derived(
  from + (Math.min(history.length, (at + 1) * group) - 1) * DAY,
);

const chosen = (i) =>
  from + (i + 1) * group * DAY > range.from &&
  from + i * group * DAY < range.to;

const point = (e) => {
  if (e.pointerType !== "mouse") return;
  const box = e.currentTarget.getBoundingClientRect();
  width = box.width;
  const i = Math.floor(((e.clientX - box.left) / box.width) * bars.length);
  at = Math.min(bars.length - 1, Math.max(0, i));
};
</script>

<span
  class="relative -my-4 flex items-end gap-px py-4 {className}"
  role="img"
  aria-label="Seen on {days} of the last {history.length} days"
  onpointermove={point}
  onpointerleave={() => (at = null)}
>
  {#if at != null}
    <span class="pointer-events-none absolute start-0 top-0 text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums" style:translate="{x}px 0" bind:clientWidth={label}>{dayFmt.formatRange(first, last)}<span class="ms-1.5 font-medium text-foreground">{bars[at] ? compact(bars[at]) : "None"}</span></span>
  {/if}
  <span class="flex min-w-0 flex-1 items-end gap-px" style:height="{height}px">
    {#each bars as n, i (i)}
      <span
        class="bar min-w-0 flex-1 rounded-[1px] {!n ? 'bg-border' : since != null && from + i * group * DAY >= since ? 'bg-foreground/30' : 'bg-(--chart-3)'}"
        style:height="{barHeight(n, peak, height, 4)}px"
        style:opacity={(at == null || at === i ? 1 : 0.5) * (chosen(i) || !n ? 1 : 0.45)}
      ></span>
    {/each}
  </span>
</span>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .bar {
      transition: opacity 100ms var(--ease-out);
    }
  }
</style>
