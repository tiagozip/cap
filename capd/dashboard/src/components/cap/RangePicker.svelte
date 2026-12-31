<script>
import { spanOf } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import Icon from "../Icon.svelte";
import Popover from "../ui/popover/Popover.svelte";
import PopoverContent from "../ui/popover/PopoverContent.svelte";
import PopoverTrigger from "../ui/popover/PopoverTrigger.svelte";
import Button from "./Button.svelte";

let {
  value,
  variant = "ghost",
  ranges,
  onchange,
  custom: given = null,
  oncustom: ongiven,
  dates = false,
  onpeek,
  since = null,
  class: className = "",
} = $props();

const picked = $derived(dates ? spanOf(value) : value);
const custom = $derived(picked === value ? given : picked);
const oncustom = $derived(
  dates ? ({ from, to }) => onchange(`${from}-${to}`) : ongiven,
);

const current = $derived(ranges.find((r) => r.id === value) ?? ranges[0]);
const label = $derived.by(() => {
  if (!custom) return current.label;
  if (custom.label) return custom.label;
  const a = new Date(custom.from);
  const b = new Date(custom.to - 1);
  const year = new Date().getFullYear();
  const fmt = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year:
      a.getFullYear() === year && b.getFullYear() === year
        ? undefined
        : "numeric",
  });
  return a.toDateString() === b.toDateString()
    ? custom.to - custom.from < 86_400_000 - 3_600_000
      ? `${fmt.format(a)}, ${new Intl.DateTimeFormat(locale, { timeStyle: "short" }).formatRange(a, new Date(custom.to))}`
      : fmt.format(a)
    : `${fmt.format(a)} to ${fmt.format(b)}`;
});

const row =
  "trail flex items-center gap-2 rounded-md px-2.5 py-1.5 pointer-coarse:min-h-11 text-start text-sm outline-none select-none focus-visible:bg-accent focus-visible:text-accent-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-accent-foreground aria-pressed:font-medium";

let open = $state(false);
let calendar = $state(null);
let list = $state(null);
let picking = $state(false);

const preload = async () => {
  if (!oncustom || calendar) return;
  calendar = (await import("./RangeCalendar.svelte")).default;
};

const pick = (id) => {
  open = false;
  if (id !== value || custom) onchange(id);
};

const pickSince = () => {
  open = false;
  oncustom({ from: since, to: Date.now(), label: "Since your last visit" });
};

const move = (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const items = [...list.querySelectorAll("button")];
  const at = items.indexOf(document.activeElement);
  items[(at + step + items.length) % items.length]?.focus();
};
</script>

<Popover
  bind:open
  onOpenChange={(v) => {
    if (!v) return;
    preload();
    picking = !!custom && !custom.label;
  }}
>
  <PopoverTrigger>
    {#snippet child({ props })}
      <Button {...props} {variant} onpointerenter={preload} onfocus={preload} class="pe-3 focus-visible:z-10 {className}" aria-label="Time range: {label}">
        <span class="tabular-nums {!custom && current.short ? 'max-sm:hidden @max-2xl/header:hidden' : ''}">{label}</span>
        {#if !custom && current.short}<span class="hidden tabular-nums max-sm:inline @max-2xl/header:inline">{current.short}</span>{/if}
        <Icon name="down" size={13} class="-me-1 text-muted-foreground" />
      </Button>
    {/snippet}
  </PopoverTrigger>
  <PopoverContent
    align="end"
    sideOffset={6}
    arrow={false}
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      list?.querySelector("[aria-pressed='true']")?.focus();
    }}
    class="z-[95] w-auto max-w-[calc(100vw-2rem)] max-h-(--bits-floating-available-height) flex-row-reverse gap-0 overflow-y-auto rounded-xl p-1.5 max-sm:w-[calc(100vw-2rem)] max-sm:flex-col"
  >
    <div bind:this={list} class="flex w-44 shrink-0 flex-col max-sm:w-full" role="toolbar" aria-orientation="vertical" aria-label="Time ranges" tabindex="-1" onkeydown={move}>
      {#if since && oncustom}
        <button
          type="button"
          aria-pressed={!!custom?.label}
          class={row}
          onclick={pickSince}
        >
          <span class="flex min-w-0 flex-1 flex-col">
            Since your last visit
            <span class="text-xs font-normal text-muted-foreground">{ago(since)}</span>
          </span>
          <span class="flex w-4 justify-end">{#if custom?.label}<Icon name="check" size={14} />{/if}</span>
        </button>
        <div class="-mx-1.5 my-1.5 h-px bg-border" role="none"></div>
      {/if}
      {#each ranges as r (r.id)}
        {@const active = !custom && r.id === value}
        <button
          type="button"
          aria-pressed={active}
          class={row}
          onpointerenter={() => onpeek?.(r.id)}
          onpointerleave={() => onpeek?.(null)}
          onfocus={() => onpeek?.(r.id)}
          onblur={() => onpeek?.(null)}
          onclick={() => pick(r.id)}
        >
          <span class="min-w-0 flex-1">{r.label}</span>
          <span class="flex w-4 justify-end">{#if active}<Icon name="check" size={14} />{/if}</span>
        </button>
      {/each}
      {#if oncustom}
        <div class="-mx-1.5 my-1.5 h-px bg-border" role="none"></div>
        <button
          type="button"
          aria-pressed={!!custom && !custom.label}
          aria-expanded={picking}
          class="{row} {picking ? 'bg-accent text-accent-foreground' : ''}"
          onclick={() => (picking = true)}
        >
          <span class="min-w-0 flex-1">Custom range...</span>
          <span class="flex w-4 justify-end">{#if custom && !custom.label}<Icon name="check" size={14} />{/if}</span>
        </button>
      {/if}
    </div>
    {#if oncustom && picking}
      <div class="-my-1.5 me-1.5 border-e border-border py-1.5 ps-1.5 pe-3 max-sm:-mx-1.5 max-sm:mt-1.5 max-sm:mb-0 max-sm:border-e-0 max-sm:border-t max-sm:px-1.5 max-sm:pt-1.5 max-sm:pb-0">
        {#if calendar}
          {@const Calendar = calendar}
          <Calendar
            custom={custom?.label ? null : custom}
            onpick={(range) => {
              open = false;
              oncustom(range);
            }}
          />
        {:else}
          <div class="h-[18.5rem] w-[15.5rem] max-sm:h-[21.5rem] max-sm:w-full"></div>
        {/if}
      </div>
    {/if}
  </PopoverContent>
</Popover>
