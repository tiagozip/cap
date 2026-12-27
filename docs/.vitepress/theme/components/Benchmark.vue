<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { usePageStrings } from "./pages.strings.js";

const { t, locale, prefix, number, duration } = usePageStrings("bench");

const DEVICES = [
  { name: "M3, Chrome", ms: 490 },
  { name: "M3, Safari", ms: 700 },
  { name: "Galaxy S24", ms: 1100 },
  { name: "Pixel 9", ms: 1400 },
  { name: "iPhone 15", ms: 1900 },
  { name: "Redmi Note 11", ms: 2400 },
];

const fields = reactive({
  difficulty: { value: 1_000_000, start: 1_000_000, min: 1000, max: 100_000_000 },
  parts: { value: 4, start: 4, min: 1, max: 32 },
  workers: { value: 8, start: 8, min: 1, max: 16 },
  runs: { value: 5, start: 5, min: 1, max: 50 },
});
const NAMES = Object.keys(fields);
const texts = reactive({ difficulty: "", parts: "", workers: "", runs: "" });

const form = ref(null);
const phase = ref("idle");
const problem = ref("");
const invalid = ref(null);
const times = ref([]);
const planned = ref(0);
const live = ref(0);
const progress = ref(0);
const comparable = ref(false);

let active = null;
let halt = null;
let stopping = false;
let frame = 0;

const busy = computed(() => ["loading", "running"].includes(phase.value));
const changed = computed(() => NAMES.some((name) => fields[name].value !== fields[name].start));
const sorted = computed(() => [...times.value].sort((a, b) => a - b));
const median = computed(() => {
  const middle = sorted.value.length >> 1;
  return sorted.value.length % 2 ? sorted.value[middle] : (sorted.value[middle - 1] + sorted.value[middle]) / 2;
});
const middles = computed(() => sorted.value.slice(Math.ceil(sorted.value.length / 2) - 1, (sorted.value.length >> 1) + 1));
const slowest = computed(() => sorted.value.at(-1) ?? 0);
const overall = computed(() => (planned.value ? (times.value.length + progress.value / 100) / planned.value : 0));
const ceiling = computed(() => Math.max(slowest.value, live.value * 1.15, 1));
const bars = computed(() =>
  Array.from({ length: phase.value === "running" ? planned.value : times.value.length }, (_, i) => {
    const running = phase.value === "running" && i === times.value.length;
    const ms = times.value[i] ?? (running ? live.value : 0);
    return { ms, done: i < times.value.length, running, middle: !busy.value && times.value.length > 2 && middles.value.includes(ms), height: (ms / ceiling.value) * 100 };
  }),
);
const headline = computed(() => {
  if (phase.value === "running") return duration(Math.max(live.value, 100));
  if (times.value.length) return duration(median.value);
  if (phase.value === "failed") return t.value.failed(1);
  return phase.value === "loading" ? t.value.loading : t.value.idle;
});
const detail = computed(() => {
  const count = times.value.length;
  if (phase.value === "running") return t.value.running(count + 1, planned.value);
  if (!count) return "";
  const range = count > 1 ? t.value.range(duration(sorted.value[0]), duration(slowest.value)) : "";
  const title = phase.value === "stopped" ? t.value.stopped(count) : count === 1 ? t.value.single : t.value.median(count);
  return range ? `${title}${locale.value === "zh" ? "。" : ". "}${range}` : title;
});
const announcement = computed(() => (["done", "stopped"].includes(phase.value) ? `${headline.value}. ${detail.value}` : ""));
const ranking = computed(() => {
  if (!comparable.value || phase.value !== "done") return [];
  const rows = [...DEVICES, { name: t.value.you, ms: median.value, you: true }].sort((a, b) => a.ms - b.ms);
  const most = rows.at(-1).ms;
  return rows.map((row) => ({ ...row, share: row.ms / most }));
});

const show = (name) => {
  if (Number.isInteger(fields[name].value)) texts[name] = number(fields[name].value);
};

const type = (name) => {
  const digits = texts[name].replace(/[\s.,'’]/g, "");
  fields[name].value = /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
  if (invalid.value !== name) return;
  invalid.value = null;
  problem.value = "";
};

const nudge = (name, direction) => {
  if (busy.value) return;
  const { value, min, max, start } = fields[name];
  const from = Number.isInteger(value) ? value : start;
  const ladder = [1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000, 100_000_000];
  const next =
    name !== "difficulty"
      ? from + direction
      : direction > 0
        ? (ladder.find((step) => step > from) ?? max)
        : (ladder.findLast((step) => step < from) ?? min);
  fields[name].value = Math.min(max, Math.max(min, next));
  show(name);
  if (invalid.value === name) {
    invalid.value = null;
    problem.value = "";
  }
};

const restore = () => {
  for (const name of NAMES) {
    fields[name].value = fields[name].start;
    show(name);
  }
  invalid.value = null;
  problem.value = "";
};

const hex = (bytes) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

const json = (body) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const solve = async (each, count, onProgress) => {
  window.CAP_CUSTOM_FETCH = async (url, options) => {
    if (url === "/api/challenge") {
      return json({
        format: 2,
        token: "benchmark",
        expires: Date.now() + 600_000,
        challenges: Array.from({ length: count }, () => ({
          protocol: "hashwx",
          payload: { c: hex(32), d: each, n: 65536 },
        })),
      });
    }
    if (url === "/api/redeem") {
      return json({ success: true, token: "benchmark", expires: Date.now() + 60_000 });
    }
    return window.fetch(url, options);
  };

  active = new window.Cap({ apiEndpoint: "/api/", "data-cap-worker-count": fields.workers.value });
  active.addEventListener("progress", (event) => onProgress?.(event.detail.progress));
  try {
    const start = performance.now();
    await Promise.race([
      active.solve(),
      new Promise((_, reject) => {
        halt = reject;
      }),
    ]);
    return performance.now() - start;
  } finally {
    active.widget.remove();
    active = null;
    halt = null;
  }
};

const tick = (start) => {
  live.value = performance.now() - start;
  frame = requestAnimationFrame(() => tick(start));
};

const run = async () => {
  if (busy.value) return;

  const wrong = NAMES.find((name) => {
    const { value, min, max } = fields[name];
    return !Number.isInteger(value) || value < min || value > max;
  });
  if (wrong) {
    invalid.value = wrong;
    problem.value = t.value.between(t.value[wrong], number(fields[wrong].min), number(fields[wrong].max));
    await nextTick();
    form.value.querySelector(`#bench-${wrong}`).focus();
    return;
  }

  problem.value = "";
  times.value = [];
  live.value = 0;
  progress.value = 0;
  stopping = false;
  planned.value = fields.runs.value;
  comparable.value = ["difficulty", "parts", "workers"].every((name) => fields[name].value === fields[name].start);

  if (!window.Cap) {
    phase.value = "failed";
    problem.value = t.value.noWidget;
    return;
  }

  phase.value = "loading";
  const each = Math.max(1, Math.round(fields.difficulty.value / fields.parts.value));

  try {
    await solve(1, 1);
    if (stopping) throw new Error("aborted");
    phase.value = "running";
    for (let i = 0; i < planned.value && !stopping; i++) {
      progress.value = 0;
      cancelAnimationFrame(frame);
      tick(performance.now());
      const time = await solve(each, fields.parts.value, (value) => {
        progress.value = value;
      });
      progress.value = 0;
      times.value.push(time);
    }
    phase.value = stopping && times.value.length < planned.value ? "stopped" : "done";
  } catch (error) {
    if (stopping) phase.value = times.value.length ? "stopped" : "idle";
    else {
      console.error(`Benchmark run ${times.value.length + 1} failed:`, error);
      phase.value = "failed";
      const reason = /timed out/.test(error.message)
        ? t.value.timedOut
        : /fetch/i.test(error.message)
          ? t.value.noWidget
          : error.message;
      problem.value = times.value.length ? `${t.value.failed(times.value.length + 1)}. ${reason}` : reason;
    }
  } finally {
    cancelAnimationFrame(frame);
    live.value = 0;
  }

  if (phase.value !== "done") return;
  try {
    plausible("benchmark", {
      props: {
        protocol: "hashwx",
        difficulty: fields.difficulty.value,
        subChallenges: fields.parts.value,
        workers: fields.workers.value,
        runs: planned.value,
        median: median.value,
      },
    });
  } catch {}
};

const stop = () => {
  stopping = true;
  halt?.(new Error("aborted"));
};

onMounted(() => {
  const cores = Math.min(16, navigator.hardwareConcurrency || 8);
  Object.assign(fields.workers, { value: cores, start: cores, max: cores });
  NAMES.forEach(show);
});

onBeforeUnmount(stop);
</script>

<template>
  <div class="bench">
    <section class="stage" :data-phase="phase">
      <div class="stage-top">
        <div class="stage-copy">
          <p class="headline" :class="{ figure: phase === 'running' || times.length }">{{ headline }}</p>
          <p v-if="detail" class="detail">{{ detail }}</p>
          <p v-if="phase === 'failed' && problem && !invalid" class="problem" role="alert">{{ problem }}</p>
        </div>
        <button type="button" class="go" :data-stop="busy" @click="busy ? stop() : run()">
          {{ busy ? t.stop : times.length || phase === "failed" ? t.rerun : t.run }}
        </button>
      </div>

      <div v-if="planned > 1 && bars.length > 1" class="chart" role="img" :aria-label="`${t.chart}. ${times.map((ms, i) => t.runLabel(i + 1, duration(ms))).join(', ')}`">
        <div class="columns" :data-count="bars.length > 8 ? 'many' : bars.length > 5 ? 'some' : 'few'">
          <div v-for="(bar, i) in bars" :key="i" class="column">
            <span v-if="bar.done" class="value" :class="{ middle: bar.middle }">{{ duration(bar.ms) }}</span>
            <span class="bar" :class="{ done: bar.done, running: bar.running, middle: bar.middle }" :style="{ height: `max(3px, ${bar.height}%)` }"></span>
          </div>
        </div>
      </div>

      <span v-if="busy" class="track" aria-hidden="true"><span :style="{ transform: `scaleX(${overall})` }"></span></span>
      <p class="spoken" role="status">{{ announcement }}</p>
    </section>

    <form ref="form" class="settings" :aria-label="t.settings" @submit.prevent="run">
      <div class="fields">
        <div v-for="name in NAMES" :key="name" class="field" :data-invalid="invalid === name">
          <label :for="`bench-${name}`">{{ t[name] }}</label>
          <div class="entry">
            <input
              :id="`bench-${name}`"
              v-model="texts[name]"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              role="spinbutton"
              :aria-valuenow="Number.isInteger(fields[name].value) ? fields[name].value : undefined"
              :aria-valuemin="fields[name].min"
              :aria-valuemax="fields[name].max"
              :aria-invalid="invalid === name || undefined"
              :aria-describedby="invalid === name ? 'bench-problem' : undefined"
              :readonly="busy"
              @input="type(name)"
              @blur="show(name)"
              @keydown.up.prevent="nudge(name, 1)"
              @keydown.down.prevent="nudge(name, -1)"
              @keydown.enter.prevent="run"
            />
            <button type="button" tabindex="-1" :aria-label="t.less(t[name])" :disabled="busy || fields[name].value <= fields[name].min" @click="nudge(name, -1)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" /></svg>
            </button>
            <button type="button" tabindex="-1" :aria-label="t.more(t[name])" :disabled="busy || fields[name].value >= fields[name].max" @click="nudge(name, 1)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8M8 4v8" /></svg>
            </button>
          </div>
        </div>
      </div>
      <p v-if="invalid" id="bench-problem" class="problem" role="alert">{{ problem }}</p>
      <button v-if="changed && !busy" type="button" class="restore" @click="restore">{{ t.reset }}</button>
    </form>

    <section v-if="ranking.length" class="compare">
      <h2>{{ t.compare }}</h2>
      <ol>
        <li v-for="row in ranking" :key="row.name" :class="{ you: row.you }">
          <span class="device">{{ row.name }}</span>
          <span class="length" aria-hidden="true"><span :style="{ width: `${row.share * 100}%` }"></span></span>
          <span class="time">{{ row.you ? duration(row.ms) : duration(row.ms, 1) }}</span>
        </li>
      </ol>
      <p>{{ t.note }} <a :href="`${prefix}/guide/hashwx.html#cost`">{{ t.all }}</a></p>
    </section>
  </div>
</template>

<style scoped>
.bench {
  margin-top: 28px;
  container-type: inline-size;
}

.bench p {
  margin: 0;
}

.stage,
.settings {
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge);
}

.stage {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 32px;
  padding: 28px;
  border-radius: 16px 16px 0 0;
  overflow: hidden;
}

.stage-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}

.stage-copy {
  min-width: 0;
}

.bench .headline {
  color: var(--text);
  font-family: var(--font-serif);
  font-size: 32px;
  font-weight: 300;
  line-height: 44px;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

.bench .headline.figure {
  font-family: inherit;
  font-size: 80px;
  font-weight: 400;
  line-height: 80px;
  letter-spacing: -0.045em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bench .detail {
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: 15px;
  line-height: 22px;
  font-variant-numeric: tabular-nums;
}

.bench .problem {
  margin-top: 10px;
  color: var(--vp-c-danger-1);
  font-size: 15px;
  line-height: 22px;
  text-wrap: pretty;
}

.go {
  flex: none;
  min-width: 128px;
  height: 44px;
  padding: 0 18px;
  border-radius: 10px;
  background: var(--text);
  color: var(--ground);
  font-size: 15px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    color 150ms ease,
    scale 160ms var(--ease-out);
}

.go:active {
  scale: 0.98;
}

.go[data-stop="true"] {
  background: #ffffff14;
  color: var(--text);
}

.chart {
  padding-top: 20px;
}

.columns {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 128px;
  box-shadow: 0 1px var(--edge-strong);
}

.columns[data-count="many"] {
  gap: 3px;
}

.column {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 0;
  max-width: 72px;
  height: 100%;
}

.bar {
  flex: none;
  border-radius: 4px 4px 0 0;
  background: #ffffff14;
}

.bar.done {
  background: color-mix(in oklab, var(--accent) 45%, var(--panel));
}

.bar.middle {
  background: var(--accent);
}

.bar.running {
  background: color-mix(in oklab, var(--accent) 25%, var(--panel));
}

.value {
  margin-bottom: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 16px;
  text-align: center;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.value.middle {
  color: var(--text);
}

.columns[data-count="many"] .value {
  align-self: center;
  opacity: 0;
  pointer-events: none;
}

.track {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
  background: #ffffff14;
}

.track span {
  display: block;
  height: 100%;
  background: var(--accent);
  transform-origin: left;
  transition: transform 200ms linear;
}

.spoken {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.settings {
  margin-top: -1px;
  border-radius: 0 0 16px 16px;
}

.fields {
  display: grid;
  grid-template-columns: 1.6fr 1fr 1fr 1fr;
}

.field {
  min-width: 0;
  padding: 14px 10px 10px 20px;
}

.field + .field {
  box-shadow: inset 1px 0 var(--edge);
}

.field label {
  display: block;
  white-space: nowrap;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 20px;
}

.entry {
  display: flex;
  align-items: center;
}

.entry input {
  flex: 1;
  width: 0;
  min-width: 0;
  height: 40px;
  margin-left: -6px;
  padding: 0 0 0 6px;
  border-radius: 8px;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}

.field[data-invalid="true"] input {
  color: var(--vp-c-danger-1);
  text-decoration: underline wavy 1px;
  text-underline-offset: 5px;
}

.entry input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.entry button {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 40px;
  border-radius: 8px;
  color: var(--text-secondary);
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.entry button:disabled {
  opacity: 0.35;
}

.entry svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
}

.settings .problem {
  margin: 0;
  padding: 4px 20px 16px;
}

.restore {
  min-height: 40px;
  margin: 0 0 8px 12px;
  padding: 0 8px;
  border-radius: 8px;
  color: var(--accent);
  font-size: 14px;
}

.compare {
  margin-top: 40px;
}

.compare h2 {
  margin: 0 0 12px;
  padding: 0;
  border: 0;
  color: var(--text);
  font-size: 18px;
  line-height: 26px;
}

.compare :is(ol, li) {
  max-width: none;
}

.compare ol {
  margin: 0;
  padding: 0;
  list-style: none;
}

.compare li {
  display: grid;
  grid-template-columns: 136px minmax(0, 1fr) 64px;
  align-items: center;
  gap: 16px;
  height: 36px;
  margin: 0;
  color: var(--text-secondary);
  font-size: 15px;
}

.compare li.you {
  color: var(--text);
  font-weight: 500;
}

.length span {
  display: block;
  height: 10px;
  border-radius: 3px;
  background: #ffffff1f;
}

.you .length span {
  background: var(--accent);
}

.time {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.compare p {
  margin-top: 12px;
  font-size: 14px;
  line-height: 21px;
}

.go:focus-visible,
.restore:focus-visible,
.entry button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@container (max-width: 539px) {
  .stage {
    padding: 20px;
  }

  .stage-top {
    flex-direction: column;
    align-items: stretch;
  }

  .bench .headline {
    font-size: 26px;
    line-height: 32px;
  }

  .bench .headline.figure {
    font-size: 64px;
    line-height: 64px;
  }

  .fields {
    grid-template-columns: 1.4fr 1fr;
  }

  .field {
    padding: 12px 6px 8px 16px;
  }

  .field:nth-child(odd) {
    box-shadow: none;
  }

  .field:nth-child(3) {
    box-shadow: inset 0 1px var(--edge);
  }

  .field:nth-child(4) {
    box-shadow:
      inset 1px 0 var(--edge),
      inset 0 1px var(--edge);
  }

  .columns[data-count="some"] .value {
    opacity: 0;
  }

  .compare li {
    grid-template-columns: 112px minmax(0, 1fr) 56px;
    gap: 12px;
  }
}

@media (hover: hover) {
  .go:hover {
    background: #dfe5fa;
  }

  .go[data-stop="true"]:hover {
    background: #ffffff1f;
  }

  .entry button:hover:not(:disabled) {
    background: #ffffff0f;
    color: var(--text);
  }

  .restore:hover {
    background: #ffffff0a;
  }

  .column:hover .value {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .go,
  .track span {
    transition: none;
  }
}
</style>
