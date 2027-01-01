<script>
let { label, cells = ["w-12"], class: className = "" } = $props();
</script>

<div class="flex min-h-0 flex-1 flex-col text-sm text-muted-foreground {className}">
  <div class="flex min-h-9 items-center gap-2.5 py-1.5">
    <span class="min-w-0 flex-1 text-pretty">{label}</span>
    {#each cells as css, i (i)}<span class="{css} shrink-0 text-end tabular-nums" aria-hidden="true">0</span>{/each}
  </div>
  <div class="ruled flex-1" aria-hidden="true"></div>
</div>

<style>
  .ruled {
    background: repeating-linear-gradient(
      color-mix(in oklab, var(--border) 60%, transparent) 0 1px,
      transparent 1px calc(2.25rem + 1px)
    );
    mask-image: linear-gradient(#000, transparent);
  }
</style>
