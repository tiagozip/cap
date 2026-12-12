<script>
import { Combobox } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";
import "../../../polish/overlays/motion.css";

let {
  id,
  value = $bindable(""),
  options = [],
  placeholder = "Search",
  empty = "No results",
  lead,
  invalid = false,
  size = "default",
  class: className,
  "aria-label": ariaLabel,
  onchange,
} = $props();

let open = $state(false);
let query = $state("");

const picked = $derived(options.find((o) => o.value === value));
const shown = $derived.by(() => {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((o) =>
    `${o.label} ${o.value} ${o.hint ?? ""}`.toLowerCase().includes(q),
  );
});
</script>

<Combobox.Root
  type="single"
  bind:open
  bind:value={
    () => value,
    (v) => {
      value = v;
      onchange?.(v);
    }
  }
  inputValue={open ? query : (picked?.label ?? "")}
  items={options.map((o) => ({ value: o.value, label: o.label }))}
  onOpenChange={(v) => {
    if (!v) query = "";
  }}
>
  <div
    data-slot="combobox"
    class={cn(
      "relative flex w-full items-center rounded-lg border focus-field border-input bg-transparent bg-clip-padding text-sm has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 dark:bg-input/30",
      size === "sm" ? "h-8" : "h-9",
      className,
    )}
  >
    {#if lead && picked && !open}<span class="ps-2.5">{@render lead(picked)}</span>{/if}
    <Combobox.Input
      {id}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      {placeholder}
      autocomplete="off"
      spellcheck="false"
      oninput={(e) => {
        query = e.currentTarget.value;
        open = true;
      }}
      onfocus={(e) => e.currentTarget.select()}
      class="h-full min-w-0 flex-1 bg-transparent ps-2.5 outline-none placeholder:text-muted-foreground"
    />
    <Combobox.Trigger
      aria-label="Show options"
      class="grid h-full w-8 shrink-0 cursor-pointer place-items-center text-muted-foreground outline-none"
    >
      <Icon name="selector" class="size-4" />
    </Combobox.Trigger>
  </div>
  <Combobox.Portal>
    <Combobox.Content
      side="bottom"
      align="start"
      sideOffset={6}
      data-slot="combobox-content"
      class="relative isolate z-[95] max-h-[min(18rem,var(--bits-floating-available-height))] w-(--bits-floating-anchor-width) min-w-48 origin-(--bits-floating-transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-150 ease-out data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
    >
      <Combobox.Viewport class="max-h-[min(18rem,var(--bits-floating-available-height))] overflow-y-auto overscroll-contain p-1">
        {#each shown as o, i (o.value)}
          {#if o.group && o.group !== shown[i - 1]?.group}
            <span class="block px-2 pt-2 pb-1 text-xs text-muted-foreground" aria-hidden="true">{o.group}</span>
          {/if}
          <Combobox.Item
            value={o.value}
            label={o.label}
            class="group/combobox-item relative flex w-full cursor-default items-center gap-2 rounded-md py-1.5 ps-1.5 pe-8 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
          >
            {#snippet children({ selected })}
              {#if lead}{@render lead(o)}{/if}
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate">{o.label}</span>
                {#if o.hint}<span class="truncate text-xs text-muted-foreground">{o.hint}</span>{/if}
              </span>
              <span class="pointer-events-none absolute end-2 flex size-4 items-center justify-center transition-[opacity,filter,scale] duration-200 ease-out motion-reduce:transition-none {selected ? '' : 'scale-75 opacity-0 blur-[2px]'}">
                <Icon name="check" class="size-4" />
              </span>
            {/snippet}
          </Combobox.Item>
        {:else}
          <div class="flex flex-col items-center gap-2 px-4 py-6 text-center text-sm text-muted-foreground">
            <Icon name="search" class="size-5 opacity-60" />
            {query ? `Nothing matches "${query}"` : empty}
          </div>
        {/each}
      </Combobox.Viewport>
    </Combobox.Content>
  </Combobox.Portal>
</Combobox.Root>
