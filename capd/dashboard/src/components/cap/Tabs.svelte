<script>
import { tick } from "svelte";
import Icon from "../Icon.svelte";
import { SlidingTabs } from "../ui/index.js";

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
    color: item.color,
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
  return () => watch.disconnect();
});

$effect(() => {
  value;
  if (!strip) return;
  let live = true;
  tick().then(() => {
    const tab = live && strip?.querySelector("[data-current]");
    if (!tab) return;
    const from = strip.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    const past =
      Math.min(0, at.left - from.left - 44) ||
      Math.max(0, at.right - from.right + 44);
    if (past) strip.scrollBy({ left: past });
  });
  return () => {
    live = false;
  };
});

const mask = $derived(
  fadeStart || fadeEnd
    ? `linear-gradient(to right, ${fadeStart ? "transparent 1.25rem, #000 2.75rem" : "#000"}, ${fadeEnd ? "#000 calc(100% - 2.75rem), transparent calc(100% - 1.25rem)" : "#000"})`
    : null,
);
</script>

{#snippet counted(tab)}
  <span class="flex items-center gap-1.5">
    {#if tab.color}<span class="size-2 shrink-0 rounded-[2px]" style:background={tab.color} aria-hidden="true"></span>{/if}
    {tab.text}
    <span class="font-normal text-muted-foreground tabular-nums">{tab.count}</span>
  </span>
{/snippet}

{#snippet more(side, to)}
  <button
    type="button"
    tabindex="-1"
    aria-hidden="true"
    class="absolute inset-y-0 {side} flex w-7 cursor-pointer items-center justify-center text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
    onpointerdown={(e) => e.preventDefault()}
    onclick={() => strip.scrollBy({ left: to * strip.clientWidth * 0.7, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
  ><Icon name={to > 0 ? "right" : "left"} size={13} /></button>
{/snippet}

<div class="flex items-center border-b border-border {className}">
  <div class="relative flex min-w-0 flex-1">
  <div bind:this={strip} role="group" aria-label={label} class="@container flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style:mask-image={mask} onscroll={measure}>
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
      tabClass="h-11 px-2.5 text-sm font-medium xl:px-3"
    />
  </div>
  {#if fadeStart}{@render more("left-0", -1)}{/if}
  {#if fadeEnd}{@render more("right-0", 1)}{/if}
  </div>
  {#if aside}<div class="flex shrink-0 items-center ps-3">{@render aside()}</div>{/if}
</div>
