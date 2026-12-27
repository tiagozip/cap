<script>
let { label, min, max, width = $bindable(null), onsave } = $props();

let handle = $state(null);
let grip = $state(null);
let shown = $state(0);

const pane = () => handle.parentElement;
const side = () => (getComputedStyle(handle).direction === "rtl" ? -1 : 1);
const fit = (px) => Math.round(Math.min(max, Math.max(min, px)));
const save = (px) => {
  width = px;
  onsave?.(px);
};

const start = (e) => {
  if (e.button || e.detail > 1) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  grip = { x: e.clientX, from: pane().offsetWidth, moved: false };
};
const move = (e) => {
  if (!grip) return;
  const next = fit(grip.from + (e.clientX - grip.x) * side());
  if (next === (width ?? grip.from)) return;
  grip.moved = true;
  width = next;
};
const end = () => {
  if (grip?.moved) save(width);
  grip = null;
};
const step = (e) => {
  const by = { ArrowRight: 8, ArrowLeft: -8 }[e.key];
  const to = { Home: min, End: max }[e.key] ?? pane().offsetWidth + by * side();
  if (Number.isNaN(to)) return;
  e.preventDefault();
  e.stopPropagation();
  save(fit(to));
};
$effect(() => {
  const watch = new ResizeObserver(() => {
    shown = pane()?.offsetWidth ?? 0;
  });
  watch.observe(pane());
  return () => watch.disconnect();
});
</script>

<div
  bind:this={handle}
  role="separator"
  tabindex="0"
  aria-label={label}
  aria-orientation="vertical"
  aria-valuenow={shown}
  aria-valuemin={min}
  aria-valuemax={max}
  data-dragging={grip ? "" : undefined}
  class="absolute inset-y-0 -end-1 z-10 w-2 cursor-col-resize touch-none outline-none select-none after:absolute after:inset-y-0 after:start-[3px] after:w-0.5 after:rounded-full after:bg-foreground/40 after:opacity-0 after:transition-opacity after:duration-150 focus-visible:after:opacity-100 data-dragging:after:opacity-100 max-[56rem]:hidden [@media(hover:hover)]:hover:after:opacity-100"
  onpointerdown={start}
  onpointermove={move}
  onpointerup={end}
  onlostpointercapture={end}
  ondblclick={() => save(null)}
  onkeydown={step}
></div>
