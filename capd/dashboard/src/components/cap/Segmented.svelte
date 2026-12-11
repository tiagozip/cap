<script>
import { SlidingTabs } from "../ui/index.js";

let {
  value = $bindable(),
  options,
  label,
  danger = [],
  size = "md",
  onchange,
  class: className = "",
} = $props();

const tabs = $derived(
  options.map((o) =>
    Array.isArray(o)
      ? { id: o[0], label: o[1] }
      : { id: o.value, label: o.label },
  ),
);
</script>

<div role="group" aria-label={label} class="flex shrink-0 {className}">
  <SlidingTabs
    {tabs}
    bind:value={
      () => value ?? "",
      (v) => {
        if (!v || v === value) return;
        value = v;
        onchange?.(v);
      }
    }
    class="w-full bg-foreground/6 p-0.5 {size === 'lg' ? 'rounded-[calc(var(--radius)-3px)]' : 'rounded-lg'}"
    pillClass={size === "lg" ? "rounded-[calc(var(--radius)-5px)]" : "rounded-md"}
    tabClass="flex-1 text-sm {size === 'lg' ? 'rounded-[calc(var(--radius)-5px)] h-8 px-3' : size === 'sm' ? 'rounded-md px-2.5 py-0.5' : 'rounded-md px-3 py-1'}"
    activeTabClass={danger.includes(value) ? "text-destructive" : undefined}
  />
</div>
