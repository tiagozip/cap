<script>
import { Card } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";

let {
  title,
  count = null,
  id,
  aside,
  tabs,
  children,
  class: className = "",
} = $props();
const headingId = `card-${Math.random().toString(36).slice(2, 8)}`;
</script>

<Card variant="layered" {id} class="min-w-0 scroll-mt-16 {className}" role="region" aria-labelledby={headingId}>
  <div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 ps-3 pe-1 {tabs ? 'pb-1' : 'py-1'}">
    {#if tabs}<div class="flex min-w-0 items-center">{@render tabs()}</div>{/if}
    <h2 id={headingId} class="text-sm font-medium {tabs ? 'sr-only' : 'grow'}">{title}{#if count != null}<span class="ms-2 font-normal text-muted-foreground tabular-nums">{compact(count)}</span>{/if}</h2>
    {#if aside}<div class="flex items-center gap-2 {tabs ? 'ms-auto' : '-ms-2.5'}">{@render aside()}</div>{/if}
  </div>
  <div class="flex min-w-0 flex-1 flex-col gap-4 rounded-lg bg-background px-4 py-3.5">{@render children()}</div>
</Card>
