<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps({
  items: { type: Array, default: () => [] },
});

const PLATES = [
  { id: "work", tint: "#89b4fa", shift: "#b4befe" },
  { id: "instrumentation", tint: "#b4befe", shift: "#cba6f7" },
  { id: "behavior", tint: "#cba6f7", shift: "#f5c2e7" },
];
const TOP = PLATES.length - 1;
const DEPTH = 18;
const WALL = Array.from(
  { length: DEPTH },
  (_, n) => `${n + 1}px ${n + 1}px 0 color-mix(in oklab, var(--plate-wall) ${n < 2 ? 62 : 100 - n * 2.4}%, ${n < 2 ? "#fff" : "#11111b"})`,
).join(", ");
const RULES = [12.5, 25, 37.5, 50, 62.5, 75, 87.5];

const layers = computed(() =>
  PLATES.map((plate, index) => ({
    ...plate,
    level: TOP - index,
    title: props.items[index]?.[0] ?? "",
    body: (props.items[index]?.[1] ?? "").replace(/(\d)-(?=\p{L})/gu, "$1\u2011"),
  })),
);

const root = ref(null);
const stage = ref(null);
const wires = ref(null);
let stop = () => {};

onMounted(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let shown = 1;
  let drawn = -1;
  let visible = false;

  const parts = PLATES.map(({ id }) => ({
    plate: root.value.querySelector(`.layers-plate[data-layer="${id}"]`),
    heading: root.value.querySelector(`.layers-list [data-layer="${id}"] h3`),
    wire: root.value.querySelector(`.layers-wire[data-layer="${id}"]`),
  }));

  const trace = () => {
    const origin = wires.value.getBoundingClientRect();
    if (!origin.width) return;
    for (const { plate, heading, wire } of parts) {
      const slab = plate.getBoundingClientRect();
      const title = heading.getBoundingClientRect();
      const x0 = slab.right - plate.offsetWidth * 0.21 * (Math.SQRT2 - 1) - origin.left;
      const y0 = slab.top + slab.height / 2 + DEPTH * Math.SQRT2 * 0.29 - origin.top;
      const x1 = title.left - 18 - origin.left;
      const y1 = title.top + Number.parseFloat(getComputedStyle(heading).lineHeight) * 0.5 - origin.top;
      const pull = (x1 - x0) * 0.58;
      wire.setAttribute(
        "d",
        `M${x0.toFixed(2)} ${y0.toFixed(2)}C${(x0 + pull).toFixed(2)} ${y0.toFixed(2)} ${(x1 - pull).toFixed(2)} ${y1.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      );
    }
  };
  const tick = () => {
    frame = 0;
    const box = stage.value.getBoundingClientRect();
    const from = innerHeight * 0.96;
    const to = Math.max(72, (innerHeight - box.height) / 2);
    const goal = reduced.matches ? 1 : Math.min(1, Math.max(0, (from - box.top) / (from - to)));
    shown += (goal - shown) * 0.22;
    if (Math.abs(goal - shown) < 0.002) shown = goal;
    if (shown === drawn) return;
    drawn = shown;
    root.value.style.setProperty("--spread", shown.toFixed(4));
    trace();
    if (shown !== goal) schedule();
  };
  const schedule = () => {
    if (frame || !visible || document.hidden) return;
    frame = requestAnimationFrame(tick);
  };
  const views = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) return;
    const box = stage.value.getBoundingClientRect();
    if (box.top > innerHeight * 0.5 && !reduced.matches) shown = 0;
    schedule();
  });

  const sizes = new ResizeObserver(() => {
    trace();
    schedule();
  });

  views.observe(stage.value);
  sizes.observe(root.value);
  for (const { heading } of parts) sizes.observe(heading.parentElement);
  document.fonts?.ready.then(trace);
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule, { passive: true });
  document.addEventListener("visibilitychange", schedule);
  reduced.addEventListener("change", schedule);

  stop = () => {
    cancelAnimationFrame(frame);
    views.disconnect();
    sizes.disconnect();
    removeEventListener("scroll", schedule);
    removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", schedule);
    reduced.removeEventListener("change", schedule);
  };
});

onBeforeUnmount(() => stop());
</script>

<template>
  <div ref="root" class="layers" :style="{ '--top': TOP }">
    <div class="layers-diagram">
      <div ref="stage" class="layers-stage" aria-hidden="true">
        <span class="layers-cast"></span>
        <div
          v-for="layer in [...layers].reverse()"
          :key="layer.id"
          class="layers-plate"
          :data-layer="layer.id"
          :style="{ '--level': layer.level, '--plate-tint': layer.tint, '--plate-shift': layer.shift }"
        >
          <div class="layers-slab" :style="{ '--layers-wall': WALL }">
            <span v-if="layer.level < TOP" class="layers-occlusion"></span>
            <svg viewBox="0 0 100 100" class="layers-face">
              <g class="layers-etch">
                <path v-for="at in RULES" :key="at" :d="`M${at} 0V100M0 ${at}H100`" />
              </g>
              <g transform="translate(69 69) rotate(-45) scale(0.86)">
                <g v-if="layer.id === 'behavior'" class="layers-glyph">
                  <path class="layers-trail" d="M-40 4C-31 -9 -22 9 -9 -9" />
                  <path d="M-7 -13V11L-1 5.5L3.5 14.5L7.5 12.5L3.2 4H11Z" />
                </g>
                <g v-else-if="layer.id === 'instrumentation'" class="layers-glyph">
                  <path d="M-9 -9L-18 0L-9 9M9 -9L18 0L9 9M3.5 -13L-3.5 13" />
                </g>
                <g v-else class="layers-glyph">
                  <rect x="-10.5" y="-10.5" width="21" height="21" rx="4" />
                  <rect x="-4" y="-4" width="8" height="8" rx="1.5" />
                  <path d="M-5.5 -10.5V-16M0 -10.5V-16M5.5 -10.5V-16M-5.5 10.5V16M0 10.5V16M5.5 10.5V16M-10.5 -5.5H-16M-10.5 0H-16M-10.5 5.5H-16M10.5 -5.5H16M10.5 0H16M10.5 5.5H16" />
                </g>
              </g>
            </svg>
          </div>
        </div>
      </div>

      <ul class="layers-list" role="list">
        <li
          v-for="layer in layers"
          :key="layer.id"
          :data-layer="layer.id"
          :style="{ '--level': layer.level, '--plate-tint': layer.tint }"
        >
          <span class="layers-key" aria-hidden="true"></span>
          <h3>{{ layer.title }}</h3>
          <p>{{ layer.body }}</p>
        </li>
      </ul>

      <svg ref="wires" class="layers-wires" aria-hidden="true">
        <path
          v-for="layer in layers"
          :key="layer.id"
          class="layers-wire"
          :data-layer="layer.id"
          pathLength="1"
          :style="{ '--level': layer.level }"
        />
      </svg>
    </div>
  </div>
</template>

<style>
#homev2 .layers {
  position: relative;
  z-index: 1;
  --spread: 1;
  --plate: 190px;
  --rise: 100px;
  --stack: 16px;
  --reach: 150px;
  --lift: 38px;
  --plate-height: calc(var(--plate) * 0.82);
}
#homev2 .layers-diagram {
  position: relative;
  margin-top: 40px;
}
#homev2 .layers-stage {
  position: relative;
  margin-left: calc(var(--plate) * -0.087 - 20px);
  width: calc(var(--plate) * 1.414 + 40px);
  height: calc(var(--plate-height) + var(--rise) * var(--top) + 44px);
}
#homev2 .layers-plate {
  position: absolute;
  left: calc(50% - var(--plate) / 2);
  top: calc(var(--plate-height) / 2 + (var(--top) - var(--level)) * var(--rise) - var(--plate) / 2);
  width: var(--plate);
  height: var(--plate);
  transform: translateY(calc((1 - var(--spread)) * (var(--top) / 2 - var(--level)) * (var(--stack) - var(--rise)))) scaleY(0.58) rotate(45deg);
  will-change: transform;
}
#homev2 .layers-slab {
  --plate-body: color-mix(in oklab, var(--plate-tint) 58%, #11111b);
  --plate-wall: color-mix(in oklab, var(--plate-shift) 30%, var(--plate-body));
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 21%;
  background:
    radial-gradient(90% 90% at 0% 0%, #ffffff3d 0%, #ffffff00 62%),
    radial-gradient(80% 80% at 100% 100%, color-mix(in oklab, var(--plate-shift) 55%, transparent) 0%, transparent 70%),
    var(--plate-body);
  box-shadow:
    inset 1.5px 1.5px 0.5px #ffffffb3,
    inset -1px -1px 0.5px #ffffff40,
    inset 0 0 0 1px #ffffff24,
    inset 14px 14px 22px -14px #ffffff59,
    inset -16px -16px 26px -14px color-mix(in oklab, var(--plate-shift) 60%, transparent),
    var(--layers-wall),
    21px 21px 3px #0000004d;
}
@supports (color: oklch(from red l c h)) {
  #homev2 .layers-slab {
    --plate-body: oklch(from var(--plate-tint) calc(l * 0.66) calc(c * 1.5) h);
  }
}
#homev2 .layers-slab::after {
  content: "";
  position: absolute;
  inset: 6%;
  border-radius: 17%;
  box-shadow: inset 0 0 0 1px #ffffff29;
  pointer-events: none;
}
#homev2 .layers-face {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
#homev2 .layers-etch {
  fill: none;
  stroke: #fff;
  stroke-width: 0.4;
  opacity: 0.13;
}
#homev2 .layers-glyph {
  fill: none;
  stroke: #fff;
  stroke-width: 2.3;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.92;
}
#homev2 .layers-trail {
  stroke-width: 1.5;
  stroke-dasharray: 0.1 4.4;
  opacity: 0.8;
}
#homev2 .layers-occlusion {
  position: absolute;
  inset: 0;
  background: radial-gradient(75% 75% at 38% 38%, #0b0b14b3 0%, #0b0b1400 100%);
  opacity: calc(1 - var(--spread) * 0.55);
  pointer-events: none;
}
#homev2 .layers-cast {
  position: absolute;
  left: 12%;
  right: 12%;
  bottom: 0;
  height: calc(var(--plate-height) * 0.5);
  border-radius: 50%;
  background: radial-gradient(closest-side, #000000a6 0%, #00000000 100%);
  transform: translateY(calc((1 - var(--spread)) * var(--top) / 2 * (var(--stack) - var(--rise)) - 8px));
  pointer-events: none;
}
#homev2 .layers-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
#homev2 .layers-list li {
  position: relative;
  display: grid;
  align-content: start;
  gap: 6px;
}
@media (min-width: 901px) {
  #homev2 .layers-list li {
    --at: calc(var(--spread) - 0.4 - (var(--top) - var(--level)) * 0.05);
    position: absolute;
    top: calc(var(--plate-height) / 2 + (var(--top) - var(--level)) * var(--rise) - var(--lift) - 14px);
    left: max(calc(50% + 32px), calc(var(--plate) * 1.24 + var(--reach)));
    right: 0;
    max-width: 400px;
    opacity: clamp(0, calc((var(--at) - 0.16) * 6), 1);
  }
}
#homev2 .layers-list h3 {
  font-size: 1.1875rem;
  line-height: 1.25;
  letter-spacing: -0.02em;
}
#homev2 .layers-list p {
  color: var(--text-secondary);
  text-wrap: pretty;
}
#homev2 .layers-key {
  display: none;
}
#homev2 .layers-wires {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}
#homev2 .layers-wire {
  --at: calc(var(--spread) - 0.4 - (var(--top) - var(--level)) * 0.05);
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-dasharray: 1;
  stroke-dashoffset: clamp(0, calc(1 - var(--at) * 4), 1);
  opacity: clamp(0, calc(var(--at) * 12), 0.7);
}
@media (max-width: 1100px) {
  #homev2 .layers {
    --plate: 176px;
    --rise: 94px;
    --reach: 120px;
  }
}
@media (max-width: 900px) {
  #homev2 .layers {
    --plate: 156px;
    --rise: 84px;
  }
  #homev2 .layers-diagram {
    display: grid;
    gap: 36px;
    margin-top: 36px;
  }
  #homev2 .layers-stage {
    margin-inline: auto;
  }
  #homev2 .layers-wires {
    display: none;
  }
  #homev2 .layers-list {
    display: grid;
    gap: 24px;
  }
  #homev2 .layers-list li {
    padding-left: 34px;
  }
  #homev2 .layers-key {
    display: block;
    position: absolute;
    top: 7px;
    left: 2px;
    width: 15px;
    height: 15px;
    border-radius: 4px;
    background: color-mix(in oklab, var(--plate-tint) 72%, #11111b);
    box-shadow:
      inset 1px 1px 0 #ffffff80,
      2px 2px 0 color-mix(in oklab, var(--plate-tint) 36%, #11111b);
    transform: scaleY(0.58) rotate(45deg);
  }
}
@media (max-width: 600px) {
  #homev2 .layers-diagram {
    gap: 20px;
  }
}
</style>
