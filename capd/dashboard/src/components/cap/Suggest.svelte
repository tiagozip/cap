<script>
import { Popover } from "bits-ui";
import { Input } from "../ui/input/index.js";
import "../../polish/overlays/motion.css";
import OptionList, { same, toOptions } from "./OptionList.svelte";

let {
  value = $bindable(),
  ref = $bindable(null),
  suggestions,
  several = false,
  ...rest
} = $props();

const uid = $props.id();
let open = $state(false);
let active = $state(-1);
let list = $state();
let panel = $state(null);

const text = $derived(String(value ?? ""));
const items = $derived(toOptions(suggestions));
const part = $derived(several ? text.slice(text.lastIndexOf(",") + 1) : text);
const query = $derived(
  items.some((o) => same(o.value, part.trim())) ? "" : part.trim(),
);
const matching = $derived.by(() => {
  const needle = query.toLowerCase();
  return needle
    ? items.filter((o) =>
        `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(needle),
      )
    : items;
});
const shown = $derived(open && matching.length > 0);

const pick = (o) => {
  value = several
    ? `${text.slice(0, text.lastIndexOf(",") + 1)}${text.includes(",") ? " " : ""}${o.value}`
    : o.value;
  open = false;
  ref?.focus();
};

const keydown = (e) => {
  if (e.key === "Escape" && shown) {
    e.preventDefault();
    e.stopPropagation();
    open = false;
    return;
  }
  if (!shown) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      open = true;
    }
    return;
  }
  if (e.key === "Home" || e.key === "End") return;
  list?.keydown(e);
};
</script>

<Popover.Root bind:open={() => shown, (v) => (open = v)}>
  <Input
    bind:ref
    bind:value
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={shown}
    aria-controls={shown ? uid : undefined}
    aria-activedescendant={shown && active >= 0 ? `${uid}-${active}` : undefined}
    autocomplete="off"
    spellcheck="false"
    {...rest}
    oninput={() => (open = true)}
    onclick={() => (open = true)}
    onkeydown={keydown}
    onblur={(e) => {
      if (!panel?.contains(e.relatedTarget)) open = false;
    }}
  />
  <Popover.Portal>
    <Popover.Content
      bind:ref={panel}
      customAnchor={ref}
      side="bottom"
      align="start"
      sideOffset={6}
      collisionPadding={12}
      trapFocus={false}
      onOpenAutoFocus={(e) => e.preventDefault()}
      onCloseAutoFocus={(e) => e.preventDefault()}
      onInteractOutside={(e) => {
        if (e.target === ref) e.preventDefault();
      }}
      data-popup
      class="z-[95] flex max-h-[min(18rem,var(--bits-popover-content-available-height))] w-max max-w-[min(26rem,calc(100vw-1.5rem))] min-w-(--bits-popover-anchor-width) flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground outline-none"
    >
      <OptionList bind:this={list} bind:active id={uid} options={matching} label="Suggestions" eager={false} onpick={pick} />
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
