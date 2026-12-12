<script>
import { Command, Popover } from "bits-ui";
import { flip } from "svelte/animate";
import { cubicOut } from "svelte/easing";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";
import "../../../polish/overlays/motion.css";

let {
  id,
  value = $bindable([]),
  options = [],
  placeholder = "Pick some",
  empty = "Nothing to pick yet",
  noun = ["item", "items"],
  lead,
  invalid = false,
  class: className,
  onchange,
} = $props();

let open = $state(false);
let query = $state("");
let anchor = $state(null);
let input = $state(null);

const byValue = $derived(new Map(options.map((o) => [o.value, o])));
const shown = $derived.by(() => {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((o) =>
    `${o.label} ${o.value} ${o.hint ?? ""}`.toLowerCase().includes(q),
  );
});

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const pop = (_node, { out = false } = {}) =>
  reduced()
    ? { duration: 0 }
    : {
        duration: out ? 140 : 180,
        easing: cubicOut,
        css: (t) =>
          `opacity: ${t}; transform: scale(${(out ? 0.8 : 0.94) + t * (out ? 0.2 : 0.06)})`,
      };

const set = (next) => {
  value = next;
  onchange?.(next);
};

const toggle = (v) => {
  set(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  query = "";
  input?.focus();
};

const remove = (v) => {
  set(value.filter((x) => x !== v));
  input?.focus();
};
</script>

<Command.Root shouldFilter={false} loop label={noun[1]}>
  <Popover.Root bind:open>
    <div
      bind:this={anchor}
      data-slot="combobox-chips"
      class={cn(
        "flex min-h-9 w-full cursor-text flex-wrap items-center gap-1 rounded-lg border focus-field border-input bg-transparent bg-clip-padding px-2.5 py-1 text-sm has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 has-data-[slot=combobox-chip]:ps-1 dark:bg-input/30",
        className,
      )}
      role="presentation"
      onpointerdown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        input?.focus();
        open = true;
      }}
    >
      {#each value as v (v)}
        {@const o = byValue.get(v)}
        <span
          data-slot="combobox-chip"
          class="isolate flex h-[1.3125rem] w-fit max-w-full origin-left items-center gap-1 rounded-full bg-foreground/15 ps-2 text-xs font-medium whitespace-nowrap text-foreground"
          in:pop
          out:pop={{ out: true }}
          animate:flip={{ duration: reduced() ? 0 : 220, easing: cubicOut }}
        >
          {#if lead && o}{@render lead(o)}{/if}
          <span class="min-w-0 truncate">{o?.label ?? v}</span>
          <button
            type="button"
            tabindex="-1"
            aria-label="Remove {o?.label ?? v}"
            class="-ms-1 grid size-[1.3125rem] shrink-0 cursor-pointer place-items-center rounded-full opacity-50 outline-none transition-opacity duration-150 [@media(hover:hover)]:hover:opacity-100"
            onpointerdown={(e) => e.preventDefault()}
            onclick={() => remove(v)}
          >
            <Icon name="x" class="pointer-events-none size-3" />
          </button>
        </span>
      {/each}
      <Command.Input
        bind:ref={input}
        bind:value={query}
        {id}
        aria-label="Find {noun[1]}"
        aria-invalid={invalid || undefined}
        aria-expanded={open}
        placeholder={value.length ? "" : placeholder}
        autocomplete="off"
        spellcheck="false"
        oninput={() => (open = true)}
        onfocus={() => (open = true)}
        onkeydown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            open = false;
            return;
          }
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) open = true;
          if (e.key === "Backspace" && !query && value.length) {
            e.preventDefault();
            remove(value.at(-1));
          }
        }}
        class="h-6 min-w-20 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
      />
    </div>      <Popover.Content
        customAnchor={anchor}
        side="bottom"
        align="start"
        sideOffset={6}
        trapFocus={false}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (anchor?.contains(e.target)) e.preventDefault();
        }}
        data-slot="combobox-content"
        class="relative isolate z-[95] w-(--bits-floating-anchor-width) min-w-56 origin-(--bits-floating-transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-150 ease-out data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
      >
        <Command.List class="max-h-[min(18rem,var(--bits-floating-available-height))] overflow-y-auto overscroll-contain p-1" aria-multiselectable="true">
          {#each shown as o, i (o.value)}
            {#if o.group && o.group !== shown[i - 1]?.group}
              <span class="block px-2 pt-2 pb-1 text-xs text-muted-foreground" aria-hidden="true">{o.group}</span>
            {/if}
            {@const on = value.includes(o.value)}
            <Command.Item
              value={o.value}
              onSelect={() => toggle(o.value)}
              class="relative flex w-full cursor-default items-center gap-2 rounded-md py-1.5 ps-1.5 pe-2 text-sm outline-hidden select-none data-[selected]:bg-accent data-[selected]:text-accent-foreground"
            >
              <span aria-hidden="true" class="flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-100 {on ? 'border-primary bg-primary text-primary-foreground' : 'border-input dark:bg-input/30'}">
                {#if on}<Icon name="check" class="size-3" stroke={3} />{/if}
              </span>
              {#if lead}{@render lead(o)}{/if}
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate">{o.label}{#if on}<span class="sr-only">, picked</span>{/if}</span>
                {#if o.hint}<span class="truncate text-xs text-muted-foreground">{o.hint}</span>{/if}
              </span>
            </Command.Item>
          {:else}
            <div class="flex flex-col items-center gap-2 px-4 py-6 text-center text-sm text-muted-foreground">
              <Icon name="search" class="size-5 opacity-60" />
              {query ? `No ${noun[1]} match "${query}"` : empty}
            </div>
          {/each}
        </Command.List>
      </Popover.Content>
  </Popover.Root>
</Command.Root>
