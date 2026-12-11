<script>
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
  <ul class="flex min-w-0 flex-col divide-y divide-border/60 {className}">{@render children()}</ul>
  {#if more > 0 && onmore}
    <button type="button" class="mt-1 flex h-7 items-center self-start rounded-sm text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={onmore}>Show {more} more</button>
  {/if}
{:else if empty}
  <p class="text-[13px] text-pretty text-muted-foreground">{empty}</p>
{/if}
