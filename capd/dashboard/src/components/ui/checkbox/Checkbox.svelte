<script>
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  checked = $bindable(false),
  indeterminate = $bindable(false),
  disabled = false,
  onCheckedChange,
  ...rest
} = $props();

const tick = "M1 4L3.8 7L9.4 1";
const dash = "M1.2 4L5.2 4L9.2 4";
let drawn = tick;
const shapeOf = (on, mixed) => {
  if (mixed) drawn = dash;
  else if (on) drawn = tick;
  return drawn;
};

const toggle = (e) => {
  e.preventDefault();
  const next = indeterminate || !checked;
  indeterminate = false;
  checked = next;
  onCheckedChange?.(next);
};
const onkeydown = (e) => {
  if (e.key === " ") toggle(e);
  if (e.key === "Enter") e.preventDefault();
};

const line = $derived(shapeOf(checked, indeterminate));
</script>

<button
  type="button"
  role="checkbox"
  aria-checked={indeterminate ? "mixed" : checked}
  data-state={indeterminate ? "indeterminate" : checked ? "checked" : "unchecked"}
  {disabled}
  onclick={toggle}
  {onkeydown}
  data-slot="checkbox"
  class={cn(
    "t-check",
    "peer relative flex size-4 shrink-0 items-center justify-center rounded-[5px] border border-check-edge bg-check contrast-more:border-control data-[state=unchecked]:[@media(hover:hover)]:hover:border-control after:absolute after:-inset-x-3 after:-inset-y-2 outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand",
    className,
  )}
  {...rest}
>
  <span data-slot="checkbox-indicator" class="grid place-content-center text-brand-foreground">
      <svg
        viewBox="-0.3 -0.3 11 8.6"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        class="size-3"
      >
        <path d={line} style:d={`path("${line}")`} />
      </svg>
    </span>
</button>

<style>
  :global(.t-check svg path) {
    stroke-dasharray: 13;
    stroke-dashoffset: 13;
  }
  :global(.t-check:is([aria-checked="true"], [aria-checked="mixed"]) svg path) {
    stroke-dashoffset: 0;
  }
  :global(.t-check[aria-checked="false"] svg path) {
    opacity: 0;
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(.t-check) {
      transition:
        background 0.15s var(--ease-out),
        border-color 0.15s var(--ease-out),
        box-shadow 0.15s var(--ease-out),
        scale 0.25s var(--spring);
    }
    :global(.t-check:active:not(:disabled)) {
      scale: 0.9;
      transition-duration: 0.15s, 0.15s, 0.15s, 0.07s;
      transition-timing-function: var(--ease-out);
    }
    :global(.t-check svg path) {
      transition:
        stroke-dashoffset 0.12s var(--ease-out),
        opacity 0s 0.12s;
    }
    :global(.t-check:is([aria-checked="true"], [aria-checked="mixed"]) svg path) {
      transition:
        stroke-dashoffset 0.24s var(--ease-out),
        d 0.2s var(--ease-out);
    }
  }
</style>
