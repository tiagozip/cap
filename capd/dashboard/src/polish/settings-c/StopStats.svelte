<script>
let { label, value, rows = [] } = $props();
</script>

<div class="rounded-xl bg-foreground/5 px-4 pt-3.5 pb-1.5">
  <p class="text-[13px] text-muted-foreground">{label}</p>
  <p class="pb-2 text-[26px] leading-9 font-semibold tracking-tight tabular-nums">{value}</p>
  {#if rows.length}
    <dl class="text-sm">
      {#each rows as [name, amount] (name)}
        <div class="line flex items-baseline justify-between gap-4 py-2">
          <dt class="text-muted-foreground">{name}</dt>
          <dd class="font-medium tabular-nums">{amount}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</div>

<style>
  .line {
    border-top: 1px solid color-mix(in oklab, var(--foreground) 9%, transparent);
  }
</style>
