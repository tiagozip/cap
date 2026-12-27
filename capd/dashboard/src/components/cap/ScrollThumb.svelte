<script>
let { of, top = 4, slot, class: className = "" } = $props();

const BOTTOM = 6;
let bar = $state({ top: 0, height: 0 });
let dragging = $state(false);

const room = () => of.clientHeight - top - BOTTOM;

export const sync = () => {
  if (!of) return;
  const { scrollTop, scrollHeight, clientHeight } = of;
  const track = room();
  if (scrollHeight <= clientHeight + 1 || track <= 0) {
    bar = { top, height: 0 };
    return;
  }
  const height = Math.max(32, (track * clientHeight) / scrollHeight);
  bar = {
    top: top + ((track - height) * scrollTop) / (scrollHeight - clientHeight),
    height,
  };
};

$effect(() => {
  if (!of) return;
  const target = of;
  const sizes = new ResizeObserver(sync);
  const watch = () => {
    sizes.disconnect();
    sizes.observe(target);
    for (const child of target.children) sizes.observe(child);
  };
  const children = new MutationObserver(watch);
  watch();
  children.observe(target, { childList: true });
  target.addEventListener("scroll", sync, { passive: true });
  return () => {
    sizes.disconnect();
    children.disconnect();
    target.removeEventListener("scroll", sync);
  };
});

const grab = (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);
  dragging = true;
  const startY = e.clientY;
  const startTop = of.scrollTop;
  const ratio = (of.scrollHeight - of.clientHeight) / (room() - bar.height);
  const move = (ev) => {
    of.scrollTop = startTop + (ev.clientY - startY) * ratio;
  };
  const up = () => {
    dragging = false;
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
};
</script>

  <div
    data-slot={slot}
    class="group absolute end-0.5 z-30 hidden w-3 cursor-default touch-none md:flex md:justify-center {className}"
    style:top="{bar.top + (of?.offsetTop ?? 0)}px"
    style:height="{bar.height}px"
    style:display={bar.height ? null : "none"}
    onpointerdown={grab}
    aria-hidden="true"
  >
    <span class="w-1.5 rounded-full bg-foreground/20 transition-[scale] duration-150 ease-out group-hover:scale-x-133 group-hover:bg-foreground/35 {dragging ? 'scale-x-133 bg-foreground/45' : ''}"></span>
  </div>
