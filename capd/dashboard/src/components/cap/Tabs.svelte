<script>
import { Badge, SlidingTabs } from "../ui/index.js";

let {
  value = $bindable(),
  items,
  label,
  onchange,
  aside,
  class: className = "",
} = $props();

const tabs = $derived(
  items.map((item) => ({
    id: item.id,
    text: item.label,
    count: item.count,
    label: item.count == null ? item.label : counted,
  })),
);

let strip = $state();
let fadeStart = $state(false);
let fadeEnd = $state(false);

const measure = () => {
  if (!strip) return;
  const left = Math.abs(strip.scrollLeft);
  fadeStart = left > 1;
  fadeEnd = strip.scrollWidth - strip.clientWidth - left > 1;
};

$effect(() => {
  if (!strip) return;
  const watch = new ResizeObserver(measure);
  watch.observe(strip);
  for (const tab of strip.children) watch.observe(tab);
  measure();
  return () => watch.disconnect();
});

const mask = $derived(
  fadeStart || fadeEnd
    ? `linear-gradient(to right, ${fadeStart ? "transparent, #000 1.5rem" : "#000"}, ${fadeEnd ? "#000 calc(100% - 1.5rem), transparent" : "#000"})`
    : null,
);
</script>

{#snippet counted(tab)}
  <span class="flex items-center gap-1 xl:gap-1.5">
    {tab.text}
    <Badge variant="secondary" size="sm" class="tabular-nums">{tab.count}</Badge>
  </span>
{/snippet}

<div class="flex items-center border-b border-border {className}">
  <div bind:this={strip} role="group" aria-label={label} class="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style:mask-image={mask} onscroll={measure}>
    <SlidingTabs
      {tabs}
      indicator="underline"
      bind:value={
        () => value ?? "",
        (v) => {
          if (v === value) return;
          value = v;
          onchange?.(v);
        }
      }
      pillClass="bg-foreground"
      tabClass="h-11 px-1.5 text-sm font-medium xl:px-2"
    />
  </div>
  {#if aside}<div class="flex shrink-0 items-center ps-3">{@render aside()}</div>{/if}
</div>
