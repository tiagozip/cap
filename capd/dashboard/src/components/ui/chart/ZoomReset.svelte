<script>
import Icon from "../icon/Icon.svelte";
import { shortSpan, spanLabel } from "./scale.js";

let {
  from,
  to,
  bucket,
  onpick,
  onreset,
  class: klass = "absolute top-0 right-0 z-40 shadow-overlay",
} = $props();
</script>

<div class="flex h-7 items-stretch overflow-hidden rounded-md bg-popover text-xs text-muted-foreground {klass}">
  {#if onpick}
    <button
      type="button"
      class="flex cursor-pointer items-center gap-1 border-e border-border px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-foreground/5 [@media(hover:hover)]:hover:text-foreground"
      onclick={() => onpick(from, to)}
    >
      View events
    </button>
  {/if}
  <button
    type="button"
    class="flex cursor-pointer items-center gap-1.5 ps-2.5 pe-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-foreground/5 [@media(hover:hover)]:hover:text-foreground"
    aria-label="Reset zoom, showing {spanLabel(from, to, bucket)}"
    onclick={onreset}
  >
    <span class="tabular-nums">{shortSpan(from, to, bucket)}</span>
    <Icon name="x" size={13} />
  </button>
</div>
