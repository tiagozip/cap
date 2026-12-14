<script>
import { compact } from "../../../lib/format.js";

let { items } = $props();
let width = $state(0);
const cols = $derived.by(() => {
  const n = items.length;
  const fit = Math.max(1, Math.floor(width / 136));
  if (fit >= n) return n;
  const half = Math.ceil(n / 2);
  return fit >= half ? half : Math.min(2, n);
});
const spanOf = (i) => {
  const rest = items.length % cols;
  return rest && i === items.length - 1 ? cols - rest + 1 : 1;
};
</script>

<dl bind:clientWidth={width} class="grid gap-px overflow-hidden rounded-xl border border-border bg-border" style="grid-template-columns: repeat({cols}, minmax(0, 1fr))">
  {#each items as item, i (item.label)}
    {@const number = typeof item.value === "number"}
    <div class="flex min-w-0 flex-col justify-between gap-0.5 bg-popover px-3 py-2.5" style="grid-column: span {spanOf(i)}">
      <dt class="line-clamp-2 text-xs text-pretty text-muted-foreground">{item.label}</dt>
      <dd class="truncate text-lg font-semibold tabular-nums {number && !item.value ? 'text-faint-foreground' : (item.tone ?? '')}" title={item.title}>
        {#if item.onclick}
          <button type="button" class="-mx-1 min-w-6 cursor-pointer rounded-sm px-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onclick={item.onclick}>{number ? compact(item.value) : item.value}</button>
        {:else}
          {number ? compact(item.value) : (item.value ?? "None")}
        {/if}
      </dd>
      {#if item.note}<dd class="truncate text-xs text-muted-foreground tabular-nums" title={item.note}>{item.note}</dd>{/if}
    </div>
  {/each}
</dl>
