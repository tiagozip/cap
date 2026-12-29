<script>
import { Icon } from "../../components/cap/index.js";

let { label = "Slide to turn off for good", hint, onoff } = $props();

let slide = $state(0);

const springBack = () => {
  const from = slide;
  if (!from) return;
  if (!matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    slide = 0;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / 420);
    slide = from * (1 - p) ** 3;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};

const release = () => {
  if (slide < 95) {
    springBack();
    return;
  }
  onoff();
};
</script>

<div class="slide relative h-9 overflow-hidden rounded-lg ring-1 ring-destructive/25 ring-inset" style:--slide={slide / 100}>
  <div class="slide-fill pointer-events-none absolute inset-y-[3px] start-[3px] rounded-[calc(var(--radius-lg)-3px)] bg-destructive/15"></div>
  <span class="pointer-events-none absolute inset-0 grid place-items-center ps-9 text-sm font-medium text-destructive" style:opacity={Math.max(0, 1 - slide / 30)}>{label}</span>
  <span class="pointer-events-none absolute inset-0 grid place-items-center pe-9 text-sm font-medium text-destructive" style:opacity={Math.max(0, (slide - 90) / 10)}>Let go to turn off</span>
  <input
    type="range"
    min="0"
    max="100"
    step="1"
    aria-label={hint}
    class="slide-input absolute inset-[3px] cursor-grab rounded-[calc(var(--radius-lg)-3px)] appearance-none bg-transparent active:cursor-grabbing"
    bind:value={slide}
    onpointerup={release}
    onkeyup={() => slide === 100 && release()}
    onblur={() => slide < 95 && springBack()}
  />
  <span class="slide-arrow pointer-events-none absolute inset-y-[3px] z-10 grid w-[30px] place-items-center text-white">
    <Icon name="right" size={16} />
  </span>
</div>

<style>
  .slide-fill {
    width: calc(var(--slide) * (100% - 36px) + 30px);
  }

  .slide-arrow {
    inset-inline-start: calc(var(--slide) * (100% - 36px) + 3px);
  }

  .slide-input::-webkit-slider-thumb {
    appearance: none;
    width: 30px;
    height: 30px;
    border-radius: calc(var(--radius-lg) - 3px);
    corner-shape: squircle;
    background: var(--destructive);
  }

  .slide-input::-moz-range-thumb {
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: calc(var(--radius-lg) - 3px);
    corner-shape: squircle;
    background: var(--destructive);
  }

  .slide-input:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
</style>
