<script>
let {
  items,
  hidden = $bindable([]),
  focus = $bindable(null),
  label = "Legend",
  extra,
  class: klass = "",
} = $props();

const shown = $derived(items.filter((s) => !hidden.includes(s.id)));

const toggle = (id) => {
  focus = null;
  if (!hidden.length) {
    hidden = items.filter((s) => s.id !== id).map((s) => s.id);
    return;
  }
  if (hidden.includes(id)) hidden = hidden.filter((h) => h !== id);
  else if (shown.length === 1) hidden = [];
  else hidden = [...hidden, id];
};
</script>

<ul class="flex min-w-0 flex-wrap items-center gap-x-4 text-xs text-muted-foreground max-sm:gap-x-3 {klass}" aria-label={label}>
  {#each items as s (s.id)}
    {@const off = hidden.includes(s.id)}
    <li class="min-w-0">
      <button
        type="button"
        class="item touch flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {off ? 'text-faint-foreground' : ''}"
        aria-pressed={!off}
        onclick={() => toggle(s.id)}
        onpointerenter={(e) => {
          if (e.pointerType !== "touch" && !off && shown.length > 1) focus = s.id;
        }}
        onpointerleave={() => (focus = null)}
        onfocus={(e) => {
          if (!off && shown.length > 1 && e.currentTarget.matches(":focus-visible")) focus = s.id;
        }}
        onblur={() => (focus = null)}
      >
        <span class="swatch size-2 shrink-0 rounded-[2px]" class:off style:--c={s.color} aria-hidden="true"></span>
        <span class="max-w-48 truncate">{s.label}</span>
        {#if s.value != null}<span class="font-medium tabular-nums {off ? '' : 'text-foreground'}">{s.value}</span>{/if}
      </button>
    </li>
  {/each}
  {@render extra?.()}
</ul>

<style>
  .swatch {
    border: 1.5px solid var(--c);
    background-color: var(--c);
    transition: background-color 120ms ease-out;
  }

  .swatch.off {
    background-color: transparent;
  }
</style>
