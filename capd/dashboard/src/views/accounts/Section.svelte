<script>
import { getContext } from "svelte";
import { compact } from "../../lib/format.js";

let {
  title,
  count = null,
  id,
  mark,
  tabs,
  aside,
  children,
  class: className = "",
} = $props();
const inAside = getContext("aside") ?? false;
const headingId = `sec-${Math.random().toString(36).slice(2, 8)}`;
</script>

<section {id} class="flex min-w-0 scroll-mt-16 flex-col gap-3 py-4 {className}" aria-labelledby={headingId}>
  <div class="flex min-h-6 items-center gap-x-1.5">
    {#if tabs}{@render tabs()}{/if}
    <h2 id={headingId} class={tabs ? "sr-only" : "text-[15px]/6 font-medium"}>{title}{#if count != null}<span class="ms-2 font-normal text-muted-foreground tabular-nums">{compact(count)}</span>{/if}</h2>
    {@render mark?.()}
    <span class="ms-1.5 h-px min-w-4 flex-1 {inAside ? '' : 'bg-foreground/20'}" aria-hidden="true"></span>
    {#if aside}<div class="-my-1 ms-1.5 flex items-center gap-1">{@render aside()}</div>{/if}
  </div>
  {@render children()}
</section>
