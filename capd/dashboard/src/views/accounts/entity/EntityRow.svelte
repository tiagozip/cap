<script>
import { compact } from "../../../lib/format.js";
import TopRisk from "../TopRisk.svelte";

let {
  href = null,
  onclick = null,
  primary,
  secondary = null,
  title = undefined,
  meta = null,
  count = null,
  unit = null,
  scores = null,
  wrap = false,
  lead,
  sub,
  end,
} = $props();

const link =
  "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline";
</script>

<li class="flex min-w-0 items-center gap-3 py-1.5 {secondary || sub ? 'min-h-11' : 'min-h-9'}">
  {#if lead}{@render lead()}{/if}
  <span class="flex min-w-0 flex-1 flex-col">
    {#if href}
      <a {href} class="py-0.5 text-[13px] tabular-nums {wrap ? 'text-pretty' : 'truncate'} {link}" {title}>{primary}</a>
    {:else if onclick}
      <button type="button" class="cursor-pointer py-0.5 text-start text-[13px] tabular-nums {wrap ? 'text-pretty' : 'truncate'} {link}" {title} {onclick}>{primary}</button>
    {:else}
      <span class="text-[13px] tabular-nums {wrap ? 'text-pretty' : 'truncate'}" {title}>{primary}</span>
    {/if}
    {#if sub}<span class="truncate text-xs text-muted-foreground tabular-nums">{@render sub()}</span>{:else if secondary}<span class="line-clamp-2 text-xs text-pretty text-muted-foreground tabular-nums">{secondary}</span>{/if}
  </span>
  {#if meta}<span class="shrink-0 text-xs text-muted-foreground tabular-nums {scores ? 'max-sm:hidden' : ''}">{meta}</span>{/if}
  {#if count != null}<span class="{unit ? 'whitespace-nowrap text-xs text-muted-foreground' : 'w-10 text-[13px]'} shrink-0 text-end tabular-nums">{#if unit}<span class="text-[13px] text-foreground">{compact(count)}</span> {count === 1 ? unit.replace(/s$/, "") : unit}{:else}{compact(count)}{/if}</span>{/if}
  {#if scores}<TopRisk {scores} />{/if}
  {#if end}{@render end()}{/if}
</li>
