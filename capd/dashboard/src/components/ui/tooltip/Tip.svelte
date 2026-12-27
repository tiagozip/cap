<script>
import {
  tooltipOpened,
  warmth,
} from "../../../polish/overlays/warmth.svelte.js";
import Tooltip from "./Tooltip.svelte";
import TooltipContent from "./TooltipContent.svelte";

let { label, content, side = "top", align = "center", children } = $props();

const REST_MS = 120;
const LEAVE_MS = 80;
const id = $props.id();

let anchor = $state.raw(null);
let open = $state(false);
let pressed = false;
let timer;

const set = (next) => {
  clearTimeout(timer);
  if (open === next) return;
  open = next;
  tooltipOpened(next);
};
const show = (el) => {
  anchor = el;
  set(true);
};
const leave = () => {
  clearTimeout(timer);
  timer = setTimeout(set, LEAVE_MS, false);
};

$effect(() => () => {
  clearTimeout(timer);
  if (open) tooltipOpened(false);
});

const events = {
  "data-slot": "tooltip-trigger",
  tabindex: 0,
  onpointerenter({ pointerType, currentTarget }) {
    if (pointerType === "touch") return;
    clearTimeout(timer);
    timer = setTimeout(show, warmth.on ? 0 : REST_MS, currentTarget);
  },
  onpointerleave({ pointerType }) {
    pressed = false;
    if (pointerType !== "touch") leave();
  },
  onpointerdown() {
    pressed = true;
    set(false);
  },
  onfocus({ currentTarget }) {
    if (!pressed && currentTarget.matches(":focus-visible"))
      show(currentTarget);
  },
  onblur: () => set(false),
  onclick({ pointerType, currentTarget }) {
    pressed = false;
    if (pointerType === "touch" && !currentTarget.matches("a, button"))
      setTimeout(show, 0, currentTarget);
  },
};
</script>

{@render children?.({
  ...events,
  "aria-describedby": open ? id : undefined,
})}

{#if anchor}
  <Tooltip bind:open={() => open, set}>
    <TooltipContent
      {id}
      {side}
      {align}
      customAnchor={anchor}
      onpointerenter={() => clearTimeout(timer)}
      onpointerleave={leave}
    >
      {#if content}{@render content()}{:else}{label}{/if}
    </TooltipContent>
  </Tooltip>
{/if}
