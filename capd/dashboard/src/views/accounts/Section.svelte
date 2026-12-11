<script>
import { Card } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";

let {
  title,
  count = null,
  id,
  aside,
  children,
  flush = false,
  asideClass = "",
  class: className = "",
} = $props();
const headingId = `sec-${Math.random().toString(36).slice(2, 8)}`;
</script>

<Card variant="layered" {id} class="min-w-0 scroll-mt-16 {className}" role="region" aria-labelledby={headingId}>
  <div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-1 ps-3 pe-1">
    <h2 id={headingId} class="text-sm font-medium">{title}{#if count != null}<span class="ms-2 font-normal text-muted-foreground tabular-nums">{compact(count)}</span>{/if}</h2>
    {#if aside}<div class="ms-auto flex items-center gap-1 {asideClass}">{@render aside()}</div>{/if}
  </div>
  <div class="flex min-w-0 flex-1 flex-col gap-3 rounded-lg bg-background {flush ? 'overflow-hidden' : 'px-4 py-3'}">{@render children()}</div>
</Card>
