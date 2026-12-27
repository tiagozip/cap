<script>
import More from "../../../components/cap/More.svelte";

let {
  size = 0,
  empty = "",
  more = 0,
  onmore = null,
  children,
  class: className = "",
} = $props();
</script>

{#if size}
  <More more={more > 0 && !!onmore} label="Show {more} more" {onmore}>
    <ul class="@container flex min-w-0 flex-col divide-y divide-border/60 {className}">{@render children()}</ul>
  </More>
{:else if empty}
  <p class="text-[13px] text-pretty text-muted-foreground">{empty}</p>
{/if}
