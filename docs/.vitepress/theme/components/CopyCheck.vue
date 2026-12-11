<script setup>
import { onBeforeUnmount, ref, useId, watch } from "vue";

const props = defineProps({
  copied: { type: Boolean, default: false },
  size: { type: Number, default: 15 },
  strokeWidth: { type: Number, default: 1.8 },
});

const id = useId();
const SIDE = 13;
const RADIUS = 3.75;
const OFFSET = 3.25;
const DISC = 8;
const SEAM = 2.4;

const mix = (a, b, t) => a + (b - a) * t;
const pose = (shift, t) => {
  const at = 12 - SIDE / 2 + shift * OFFSET;
  const side = mix(SIDE, DISC * 2, t);
  return { x: mix(at, 12 - DISC, t), y: mix(at, 12 - DISC, t), width: side, height: side, rx: mix(RADIUS, DISC, t) };
};

const t = ref(props.copied ? 1 : 0);
let frame = 0;
const ease = (x) => 1 - (1 - x) ** 4;

watch(
  () => props.copied,
  (copied) => {
    cancelAnimationFrame(frame);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      t.value = copied ? 1 : 0;
      return;
    }
    const from = t.value;
    const to = copied ? 1 : 0;
    const delay = copied ? 0 : 70;
    const start = performance.now() + delay;
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / 340));
      t.value = mix(from, to, ease(k));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  },
);

onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="copy-check"
    :data-copied="copied || undefined"
  >
    <mask :id="id" maskUnits="userSpaceOnUse">
      <rect width="24" height="24" fill="#fff" />
      <rect v-bind="pose(1, t)" fill="#000" stroke="#000" :stroke-width="strokeWidth + SEAM" />
    </mask>
    <rect class="cc-back" v-bind="pose(-1, t)" :mask="`url(#${id})`" />
    <rect v-bind="pose(1, t)" />
    <path class="cc-tick" d="M8.5 12.3L11.1 14.9L15.5 9.7" pathLength="1" />
  </svg>
</template>

<style>
.copy-check {
  flex: none;
}
.copy-check .cc-back {
  transition:
    translate 160ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 100ms linear 120ms;
}
.copy-check[data-copied] .cc-back {
  opacity: 0;
  transition:
    translate 160ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 80ms linear 40ms;
}
.copy-check .cc-tick {
  stroke-dasharray: 1 2;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 120ms linear;
}
.copy-check[data-copied] .cc-tick {
  stroke-dashoffset: 0;
  transition: stroke-dashoffset 220ms cubic-bezier(0.22, 1, 0.36, 1) 130ms;
}
@media (hover: hover) {
  :where(button, a, [role="button"]):not(:disabled):hover .copy-check:not([data-copied]) .cc-back {
    translate: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .copy-check .cc-back,
  .copy-check .cc-tick {
    transition: none;
  }
}
</style>
