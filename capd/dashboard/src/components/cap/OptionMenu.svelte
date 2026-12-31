<script>
import { tick } from "svelte";
import Icon from "../Icon.svelte";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/index.js";
import OptionList from "./OptionList.svelte";

let {
  options,
  value,
  label,
  find = "Search",
  align = "start",
  trigger,
  onpick,
  open = $bindable(false),
} = $props();

const MANY = 15;
const uid = $props.id();
let query = $state("");
let active = $state(-1);
let button = $state(null);
let panel = $state(null);
let list = $state();
let width = $state(0);
let box = $state(null);
let first = "";

const searching = $derived(options.length > MANY);

const typed = (e) =>
  e.key.length === 1 &&
  e.key !== " " &&
  !e.metaKey &&
  !e.ctrlKey &&
  !e.altKey &&
  !e.isComposing;

const keydown = (e) => {
  button = e.currentTarget;
  if (open) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp" || typed(e)) {
    e.preventDefault();
    e.stopPropagation();
    if (typed(e)) {
      if (searching) query = e.key;
      else first = e.key;
    }
    open = true;
  }
};

const listKeydown = (e) => {
  if (e.key === "Tab") {
    open = false;
    button?.focus();
  } else if (!searching && typed(e)) {
    e.preventDefault();
    e.stopPropagation();
    list.jump(e.key);
  } else list.keydown(e);
};

const pick = async (option) => {
  open = false;
  await tick();
  button?.focus({ preventScroll: true });
  onpick(option);
};
</script>

<Popover
  bind:open
  onOpenChange={(v) => {
    if (v) width = 0;
    else if (panel?.contains(document.activeElement)) button?.focus({ preventScroll: true });
  }}
  onOpenChangeComplete={(v) => {
    if (v) width = panel?.offsetWidth ?? 0;
    else query = "";
  }}
>
  <PopoverTrigger>
    {#snippet child({ props })}
      {@render trigger({ ...props, role: value === undefined ? undefined : "combobox", "aria-haspopup": "listbox", "aria-controls": open ? `${uid}-list` : undefined, onkeydown: keydown, onclick: (e) => { button = e.currentTarget; props.onclick?.(e); } })}
    {/snippet}
  </PopoverTrigger>
  <PopoverContent
    bind:ref={panel}
    {align}
    sideOffset={6}
    arrow={false}
    onOpenAutoFocus={(e) => {
      if (searching && !matchMedia("(pointer: coarse)").matches) return;
      e.preventDefault();
      box?.focus({ preventScroll: true });
      if (first) list.jump(first);
      first = "";
    }}
    onCloseAutoFocus={(e) => {
      e.preventDefault();
      if (!document.activeElement || document.activeElement === document.body || panel?.contains(document.activeElement)) button?.focus({ preventScroll: true });
    }}
    style={width ? `width: ${width}px` : undefined}
    class="z-[95] max-h-[min(22rem,var(--bits-popover-content-available-height))] w-max max-w-[min(26rem,calc(100vw-1.5rem))] min-w-[max(8rem,var(--bits-popover-anchor-width))] gap-0 overflow-hidden p-0"
  >
    {#if searching}
    <label class="flex shrink-0 items-center gap-2 border-b border-border px-3.5">
      <Icon name="search" size={15} class="shrink-0 text-faint-foreground" />
      <span class="sr-only">{find}</span>
      <input
        bind:value={query}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls="{uid}-list"
        aria-activedescendant={active >= 0 ? `${uid}-list-${active}` : undefined}
        autocomplete="off"
        spellcheck="false"
        placeholder={find}
        class="h-10 w-0 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint-foreground pointer-coarse:text-base"
        onkeydown={listKeydown}
      />
    </label>
    {/if}
    <OptionList bind:this={list} bind:active bind:ref={box} onkeydown={searching ? undefined : listKeydown} id="{uid}-list" {options} {value} {query} {label} onpick={pick} />
  </PopoverContent>
</Popover>
