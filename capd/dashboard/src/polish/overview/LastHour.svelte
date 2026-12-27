<script>
let { value, format, href } = $props();
</script>

<a
  {href}
  class="trail touch flex h-8 cursor-pointer items-center rounded-[calc(var(--radius)-3px)] px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
  title="Show events from the last hour"
>
  <span><span class="font-medium text-foreground tabular-nums">{format(value)}</span><span class="ms-1 max-sm:hidden">in the last hour</span><span class="ms-1 sm:hidden">in 1h</span></span>
</a>
