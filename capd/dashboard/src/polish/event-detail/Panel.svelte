<script>
import { Card } from "../../components/ui/index.js";

let {
  title = "",
  label = title,
  flush = false,
  aside,
  top,
  children,
} = $props();
</script>

<Card variant="layered" role="region" aria-label={label}>
  {#if title}
    <div class="flex min-h-9 items-center justify-between gap-3 ps-3 pe-1 pb-1">
      <h3 class="font-medium">{title}</h3>
      {@render aside?.()}
    </div>
  {/if}
  {#if top}
    {@render top()}
    <div class="p-1">{@render children()}</div>
  {:else}
    <div class="rounded-lg bg-background {flush ? 'p-1' : 'p-3'}">{@render children()}</div>
  {/if}
</Card>
