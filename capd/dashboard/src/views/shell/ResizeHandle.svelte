<script>
import { useSidebar } from "../../components/ui/index.js";
import { clampWidth, LIMITS, saveWidth, sidebarWidth } from "./width.svelte.js";

const sidebar = useSidebar();
let handle = $state(null);
let drag = $state(null);
let live = $state(null);
let frame = 0;

const shell = () => handle.closest("[data-slot=sidebar]");
const current = () =>
  handle.closest("[data-slot=sidebar-container]").offsetWidth;
const rtl = () => getComputedStyle(handle).direction === "rtl";
const pointAt = (e) => (rtl() ? innerWidth - e.clientX : e.clientX);

const paint = () => {
  frame = 0;
  shell()?.style.setProperty("--sidebar-width", `${live}px`);
};

const stop = () => {
  cancelAnimationFrame(frame);
  frame = 0;
  drag = null;
  live = null;
};

const start = (e) => {
  if (e.button || e.detail > 1) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const from = current();
  drag = { grip: pointAt(e) - from, from, moved: false };
};

const move = (e) => {
  if (!drag) return;
  const wanted = pointAt(e) - drag.grip;
  if (wanted < LIMITS.fold) {
    stop();
    sidebar.setOpen(false);
    return;
  }
  const next = clampWidth(wanted);
  if (next === (live ?? drag.from)) return;
  drag.moved = true;
  live = next;
  frame ||= requestAnimationFrame(paint);
};

const end = () => {
  if (!drag) return;
  if (drag.moved) saveWidth(live);
  stop();
  shell()?.style.removeProperty("--sidebar-width");
};

const step = (e) => {
  const by = { ArrowRight: rtl() ? -8 : 8, ArrowLeft: rtl() ? 8 : -8 }[e.key];
  const to = { Home: LIMITS.min, End: LIMITS.max }[e.key] ?? current() + by;
  if (Number.isNaN(to)) return;
  e.preventDefault();
  saveWidth(clampWidth(to));
};

$effect(() => {
  if (!sidebar.open) shell()?.style.removeProperty("--sidebar-width");
});
</script>

<div
  bind:this={handle}
  role="separator"
  tabindex="0"
  aria-label="Resize sidebar"
  aria-orientation="vertical"
  aria-valuenow={live ?? sidebarWidth.px ?? LIMITS.usual}
  aria-valuemin={LIMITS.min}
  aria-valuemax={LIMITS.max}
  data-dragging={drag ? "" : undefined}
  class="absolute inset-y-0 end-0 w-2 cursor-col-resize touch-none outline-none select-none after:absolute after:end-0 after:top-5 after:bottom-0 after:w-0.5 after:rounded-full after:bg-foreground/40 after:opacity-0 after:transition-opacity after:duration-150 focus-visible:after:opacity-100 data-dragging:after:opacity-100 [@media(hover:hover)]:hover:after:opacity-100"
  onpointerdown={start}
  onpointermove={move}
  onpointerup={end}
  onlostpointercapture={end}
  ondblclick={() => saveWidth(null)}
  onkeydown={step}
></div>
