<script>
import { untrack } from "svelte";
import { cn } from "../../../lib/utils.js";

let {
  tabs,
  value = $bindable(),
  onChange,
  indicator = "pill",
  flat = false,
  class: className,
  pillClass,
  tabClass,
  activeTabClass,
  label,
} = $props();

const underline = $derived(indicator === "underline");
const raised = $derived(!underline && !flat);
let root = $state(null);
const tabEls = $state({});

let face = $state(null);
let placed = false;
let at = "";
const place = (slide) => {
  const tab = tabEls[value];
  if (!face || !tab?.offsetWidth) return;
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = tab;
  const spot = underline
    ? [offsetLeft, offsetTop + offsetHeight - 2, offsetWidth, 2]
    : [offsetLeft + 1, offsetTop + 1, offsetWidth - 2, offsetHeight - 2];
  if (spot.join() === at) return;
  at = spot.join();
  if (!slide || !placed) {
    face.style.transitionProperty = "none";
    requestAnimationFrame(() => {
      if (face) face.style.transitionProperty = "";
    });
  }
  placed = true;
  Object.assign(face.style, {
    translate: `${spot[0]}px ${spot[1]}px`,
    width: `${spot[2]}px`,
    height: `${spot[3]}px`,
  });
};

$effect(() => {
  value;
  if (placed) untrack(() => place(true));
});

$effect(() => {
  if (!face) return;
  const watch = new ResizeObserver(() => place(false));
  watch.observe(root);
  for (const { id } of tabs) if (tabEls[id]) watch.observe(tabEls[id]);
  return () => watch.disconnect();
});

const pick = (id) => {
  value = id;
  onChange?.(id);
};

const step = (event, from) => {
  const ids = tabs.map((tab) => tab.id);
  const at = ids.indexOf(from);
  const flip = getComputedStyle(root).direction === "rtl" ? -1 : 1;
  const to = {
    ArrowRight: ids[(at + flip + ids.length) % ids.length],
    ArrowLeft: ids[(at - flip + ids.length) % ids.length],
    Home: ids[0],
    End: ids.at(-1),
  }[event.key];
  if (to == null || to === from) return;
  event.preventDefault();
  tabEls[to]?.focus();
  pick(to);
};
</script>

<div bind:this={root} role={label ? "group" : undefined} aria-label={label} class={cn("relative inline-flex", !underline && "rounded-lg", className)}>
  <span
    bind:this={face}
    aria-hidden="true"
    data-slot="sliding-tabs-indicator"
    class={cn(
      "pointer-events-none absolute left-0 top-0 transition-[translate,width,height] duration-(--tabs-duration) ease-(--tabs-ease) motion-reduce:transition-none",
      underline ? "rounded-full" : "rounded-md",
      raised ? "sliding-tab-face" : "bg-foreground",
      pillClass,
    )}
  ></span>
  {#each tabs as tab (tab.id)}
    {@const current = tab.id === value}
    <button
      bind:this={tabEls[tab.id]}
      type="button"
      data-slot="sliding-tabs-item"
      data-current={current || undefined}
      data-underline={underline || undefined}
      aria-pressed={current}
      onclick={() => pick(tab.id)}
      onkeydown={(event) => step(event, tab.id)}
      class={cn(
        "trail group relative z-10 flex-none cursor-pointer rounded-md whitespace-nowrap text-muted-foreground [@media(hover:hover)]:hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        raised && "text-foreground/80 dark:text-muted-foreground",
        !underline && !current && "[@media(hover:hover)]:hover:bg-nav-hover",
        tabClass,
        current && (activeTabClass ?? (raised || underline ? "text-foreground" : "text-background hover:text-background")),
      )}
    >
      {#if import.meta.env.SSR && current && !underline}<span aria-hidden="true" class={cn("absolute inset-px -z-10 rounded-md", raised ? "sliding-tab-face" : "bg-foreground", pillClass)}></span>{/if}
      {#if import.meta.env.SSR && current && underline}
        <span aria-hidden="true" data-slot="sliding-tabs-indicator" class={cn("pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-0.5 rounded-full", pillClass)}></span>
      {/if}
      <span class={cn("flex items-center", underline && "trail -mx-1.5 rounded-md px-1.5 py-1", underline && !current && "[@media(hover:hover)]:group-hover:bg-nav-hover")}>
        {#if tab.icon}<span aria-hidden="true" class="flex shrink-0 pe-1.5">{@render tab.icon()}</span>{/if}
        {#if typeof tab.label === "function"}{@render tab.label(tab)}{:else}{tab.label}{/if}
      </span>
    </button>
  {/each}
</div>
