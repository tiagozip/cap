<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from "vue";

defineProps({ t: { type: Object, required: true }, lp: { type: String, default: "" } });

const modes = [
  { id: "checkbox", key: "cellModesCheckbox" },
  { id: "floating", key: "cellModesFloating" },
  { id: "invisible", key: "cellModesInvisible" },
];

const art = ref(null);
const inline = ref(null);
const bubble = ref(null);
const state = reactive({ mode: 0, pop: false, press: false, inv: "idle" });

const timers = [];
let turn = 0;
let seen = false;
let quiet = false;
let io = null;

const wait = (ms) => new Promise((r) => timers.push(setTimeout(r, ms)));
const solve = (w) =>
  new Promise((resolve) => {
    if (!w?.solve) return resolve();
    const done = () => {
      w.removeEventListener("solve", done);
      w.removeEventListener("error", done);
      resolve();
    };
    w.addEventListener("solve", done);
    w.addEventListener("error", done);
    w.solve();
  });

const play = async (index) => {
  const mine = ++turn;
  const id = modes[index].id;
  state.mode = index;
  state.pop = false;
  state.press = false;
  state.inv = "idle";
  if (quiet) {
    state.pop = id === "floating";
    state.inv = id === "invisible" ? "done" : "idle";
    if (id !== "invisible") solve(id === "checkbox" ? inline.value : bubble.value);
    return;
  }
  if (id === "checkbox") inline.value?.reset?.();
  await wait(320);
  if (mine !== turn) return;
  if (id !== "checkbox") inline.value?.reset?.();
  bubble.value?.reset?.();
  await wait(560);
  if (mine !== turn) return;
  if (id === "checkbox") await solve(inline.value);
  if (id !== "checkbox") {
    state.press = true;
    await wait(170);
    if (mine !== turn) return;
    state.press = false;
  }
  if (id === "floating") {
    state.pop = true;
    await wait(420);
    if (mine !== turn) return;
    await solve(bubble.value);
  }
  if (id === "invisible") {
    state.inv = "spin";
    await wait(1100);
    if (mine !== turn) return;
    state.inv = "done";
  }
  await wait(1900);
  if (mine !== turn || !seen || document.hidden) return;
  play((index + 1) % modes.length);
};

onMounted(() => {
  quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!("IntersectionObserver" in window)) return;
  io = new IntersectionObserver(
    ([entry]) => {
      const now = entry.intersectionRatio >= 0.55;
      if (now === seen) return;
      seen = now;
      if (seen) return play(state.mode);
      turn += 1;
    },
    { threshold: [0, 0.55] },
  );
  timers.push(setTimeout(() => art.value && io?.observe(art.value), 120));
});

onBeforeUnmount(() => {
  turn += 1;
  io?.disconnect();
  for (const id of timers) clearTimeout(id);
});
</script>

<template>
  <article class="cell tb-c-modes">
    <div ref="art" class="tb-art mo-art">
      <div class="mo-form" :data-mode="modes[state.mode].id" aria-hidden="true">
        <span class="mo-field">you@site.com</span>
        <div class="mo-slot">
          <div class="mo-slot-in">
            <cap-widget ref="inline" class="mo-cap" data-cap-api-endpoint="/toolbox/" inert></cap-widget>
          </div>
        </div>
        <span class="mo-btn" :class="{ 'is-press': state.press }" :data-inv="state.inv">
          <span class="mo-state">
            <span class="mo-spin"></span>
            <svg class="mo-tick" viewBox="0 0 16 16"><path pathLength="1" d="M4 8.4l2.6 2.6L12 5.6" /></svg>
          </span>
          {{ t.cellModesButton }}
        </span>
        <div class="mo-bubble" :class="{ 'is-in': state.pop }">
          <cap-widget ref="bubble" class="mo-cap" data-cap-api-endpoint="/toolbox/" inert></cap-widget>
        </div>
      </div>
      <div class="mo-switch" :style="{ '--at': state.mode }">
        <span class="mo-thumb" aria-hidden="true"></span>
        <button v-for="(m, index) in modes" :key="m.id" type="button" :aria-pressed="state.mode === index" @click="play(index)">
          {{ t[m.key] }}
        </button>
      </div>
    </div>
    <div class="tb-copy">
      <h3>{{ t.cellModesTitle }}</h3>
      <p>{{ t.cellModesBody }}</p>
    </div>
  </article>
</template>

<style>
#homev2 .cell.tb-c-modes .mo-art {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 22px 28px 14px;
  overflow: visible;
}
#homev2 .cell.tb-c-modes .mo-form {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(100%, 280px);
  height: 134px;
  font: 13px/1 Inter, var(--font-sans);
}
#homev2 .cell.tb-c-modes .mo-field {
  display: flex;
  align-items: center;
  height: 34px;
  padding: 0 12px;
  border-radius: 10px;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px #ffffff14;
  color: #6c7086;
}
#homev2 .cell.tb-c-modes .mo-slot {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 520ms var(--tb-move);
}
#homev2 .cell.tb-c-modes .mo-slot-in {
  min-height: 0;
  overflow: hidden;
  transition:
    opacity 300ms var(--tb-ease),
    filter 300ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-form:not([data-mode="checkbox"]) .mo-slot {
  grid-template-rows: 0fr;
}
#homev2 .cell.tb-c-modes .mo-form:not([data-mode="checkbox"]) .mo-slot-in {
  opacity: 0;
  filter: blur(4px);
}
#homev2 .cell.tb-c-modes .mo-cap {
  display: block;
  width: 100%;
  pointer-events: none;
  --cap-widget-width: 100%;
  --cap-widget-height: 48px;
  --cap-widget-padding: 13px;
  --cap-gap: 11px;
  --cap-checkbox-size: 22px;
  --cap-checkbox-margin: 0px;
  --cap-background: var(--panel);
  --cap-border-color: #ffffff1f;
  --cap-border-radius: 10px;
  --cap-color: var(--text);
  --cap-checkbox-background: transparent;
  --cap-checkbox-border: 1px solid #585b70;
  --cap-checkbox-border-radius: 6px;
  --cap-spinner-color: var(--accent);
  --cap-spinner-background-color: #313244;
  --cap-font: Inter, var(--font-sans);
}
#homev2 .cell.tb-c-modes .mo-slot-in .mo-cap {
  margin-top: 8px;
}
#homev2 .cell.tb-c-modes .mo-cap::part(label) {
  font-size: 13px;
}
#homev2 .cell.tb-c-modes .mo-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 36px;
  margin-top: 8px;
  border-radius: 10px;
  background: var(--text);
  font-weight: 500;
  color: var(--accent-ink);
  transition: scale 180ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-btn.is-press {
  scale: 0.97;
  transition-duration: 80ms;
}
#homev2 .cell.tb-c-modes .mo-state {
  position: relative;
  width: 13px;
  height: 13px;
  margin-left: -6px;
}
#homev2 .cell.tb-c-modes [data-inv="idle"] .mo-state {
  display: none;
}
#homev2 .cell.tb-c-modes .mo-tick {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #1f8a3b;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 320ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-spin {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1.5px solid #1e1e2e;
  border-right-color: transparent;
  opacity: 0;
}
#homev2 .cell.tb-c-modes [data-inv="spin"] .mo-spin {
  opacity: 1;
  animation: mo-spin 700ms linear infinite;
}
#homev2 .cell.tb-c-modes [data-inv="done"] .mo-tick {
  stroke-dashoffset: 0;
}
@keyframes mo-spin {
  to {
    rotate: 360deg;
  }
}
#homev2 .cell.tb-c-modes .mo-bubble {
  position: absolute;
  left: 12px;
  right: 12px;
  top: 86px;
  border-radius: 10px;
  box-shadow:
    0 1px 1px #00000014,
    0 2px 2px #00000014,
    0 4px 4px #00000014,
    0 8px 8px #00000014,
    0 16px 16px #00000014;
  transform-origin: 50% -20%;
  opacity: 0;
  transform: translateY(-10px) scale(0.9);
  filter: blur(4px);
  pointer-events: none;
  transition:
    opacity 180ms ease-in,
    transform 180ms ease-in,
    filter 180ms ease-in;
}
#homev2 .cell.tb-c-modes .mo-bubble.is-in {
  opacity: 1;
  transform: none;
  filter: none;
  transition:
    opacity 320ms var(--tb-ease),
    transform 420ms var(--tb-ease),
    filter 320ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-switch {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: min(100%, 280px);
  padding: 3px;
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px #ffffff14;
}
#homev2 .cell.tb-c-modes .mo-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px) / 3);
  border-radius: 7px;
  background: #ffffff12;
  transform: translateX(calc(var(--at) * 100%));
  transition: transform 360ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-switch button {
  position: relative;
  height: 26px;
  padding: 0 6px;
  border-radius: 7px;
  font: 13px/1 Inter, var(--font-sans);
  color: var(--text-faint);
  white-space: nowrap;
  cursor: pointer;
  transition: color 200ms var(--tb-ease);
}
#homev2 .cell.tb-c-modes .mo-switch button[aria-pressed="true"] {
  color: var(--text);
}
#homev2 .cell.tb-c-modes .mo-switch button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
@media (hover: hover) {
  #homev2 .cell.tb-c-modes .mo-switch button:hover {
    color: var(--text);
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .cell.tb-c-modes :is(.mo-slot, .mo-slot-in, .mo-bubble, .mo-btn, .mo-tick, .mo-thumb, .mo-switch button) {
    transition: none;
  }
}
</style>
