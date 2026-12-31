<script>
import { Icon } from "../../components/cap/index.js";

let { icon, mark, label, for: target, detail, below, children } = $props();
</script>

<div>
  <div class="flex min-h-13 items-center gap-3 py-2.5 text-sm">
    <span class="grid size-4 shrink-0 place-items-center text-muted-foreground">
      {#if mark}{@render mark()}{:else}<Icon name={icon} size={16} />{/if}
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
      <svelte:element this={target ? "label" : "span"} for={target} class="truncate font-medium text-foreground">{label}</svelte:element>
      {#if detail}
        <span class="truncate text-xs text-muted-foreground">{@render detail()}</span>
      {/if}
    </div>
    <span class="flex shrink-0 items-center justify-end gap-2">{@render children()}</span>
  </div>
  {@render below?.()}
</div>