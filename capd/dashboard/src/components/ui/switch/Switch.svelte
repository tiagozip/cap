<script>
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  checked = $bindable(false),
  onCheckedChange,
  onclick,
  ...rest
} = $props();
const drag = (node) => {
  let from = null;
  let began = 0;
  let toward = 0;
  let at = 0;
  let moved = false;
  let settled = false;

  const release = () => {
    from = null;
    delete node.dataset.dragging;
    node.style.removeProperty("--at");
  };

  const handlers = {
    pointerdown: (event) => {
      settled = false;
      if (event.button || node.disabled || from !== null) return;
      from = event.clientX;
      began = event.timeStamp;
      moved = false;
      node.setPointerCapture(event.pointerId);
    },
    pointermove: (event) => {
      if (from === null) return;
      const dx = event.clientX - from;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      const style = getComputedStyle(node);
      const travel = Number.parseFloat(
        style.getPropertyValue("--toggle-travel"),
      );
      const flip = style.direction === "rtl" ? -1 : 1;
      toward = dx * flip;
      at = Math.min(
        1,
        Math.max(0, (checked ? 1 : 0) + (dx * flip) / (travel || 16)),
      );
      node.dataset.dragging = "";
      node.style.setProperty("--at", at);
    },
    pointerup: (event) => {
      if (from === null) return;
      release();
      const { left, right, top, bottom } = node.getBoundingClientRect();
      const outside =
        event.clientX < left - 16 ||
        event.clientX > right + 16 ||
        event.clientY < top - 16 ||
        event.clientY > bottom + 16;
      if (!moved && !outside) return;
      const flicked = event.timeStamp - began < 250;
      const next = flicked ? toward > 0 : at >= 0.5;
      if (moved && next !== checked) node.click();
      settled = true;
      setTimeout(() => {
        settled = false;
      });
    },
    pointercancel: release,
  };
  const swallow = (event) => {
    if (!settled) return;
    settled = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  for (const [name, handler] of Object.entries(handlers))
    node.addEventListener(name, handler);
  node.addEventListener("click", swallow, true);
  return () => {
    for (const [name, handler] of Object.entries(handlers))
      node.removeEventListener(name, handler);
    node.removeEventListener("click", swallow, true);
  };
};
</script>

<button
  {@attach drag}
  type="button"
  role="switch"
  aria-checked={checked}
  data-slot="switch"
  data-on={checked ? "true" : "false"}
  class={cn(
    "t-toggle",
    "peer group/switch relative inline-flex h-5 w-9 shrink-0 touch-pan-y items-center rounded-full border border-transparent outline-none after:absolute after:-inset-x-3 after:-inset-y-2 disabled:cursor-not-allowed disabled:opacity-50 data-[on=false]:bg-control data-[on=true]:bg-brand",
    className,
  )}
  onclick={(event) => {
    checked = !checked;
    onCheckedChange?.(checked);
    onclick?.(event);
  }}
  {...rest}
>
  <span aria-hidden="true" class="pointer-events-none ms-px block rtl:-scale-x-100">
    <span data-slot="switch-thumb" class="t-toggle-thumb block h-4 rounded-full bg-white"></span>
  </span>
</button>
