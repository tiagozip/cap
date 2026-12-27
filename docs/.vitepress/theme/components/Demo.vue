<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { demoInstrumentation, judgeDemo, onDemoError } from "../demoCheck.js";
import { createScene } from "../demoScene.js";
import { demoMode } from "./demoMode";
import { usePageStrings } from "./pages.strings.js";

const { t, locale, prefix, duration, number } = usePageStrings("demo");

const MODES = ["widget", "floating", "invisible"];
const RING = 2 * Math.PI * 9;

const root = ref(null);
const tabs = ref([]);
const stageEl = ref(null);
const card = ref(null);
const under = ref(null);
const over = ref(null);
const mine = ref(null);
const bot = ref(null);
const finish = ref(null);
const loaded = ref("waiting");
const floats = ref("waiting");
const stage = ref("idle");
const progress = ref(0);
const took = ref(null);
const text = ref("");
const reply = ref("");
const failed = ref(false);
const round = ref(0);

const at = computed(() => MODES.indexOf(demoMode.value));
const cap = (word) => word[0].toUpperCase() + word.slice(1);
const widgetLang = computed(() => (locale.value === "zh" ? "zh-cn" : locale.value));

let startedAt = 0;
let invisible = null;
let scene = null;
let timer = 0;

const track = (name, props) => {
  try {
    plausible(name, props && { props });
  } catch {}
};

const restart = () => {
  stage.value = "idle";
  failed.value = false;
  progress.value = 0;
  took.value = null;
  reply.value = "";
  startedAt = 0;
  text.value = t.value.text;
  round.value++;
  mine.value = null;
  bot.value = null;
  scene?.clear();
  invisible?.widget.remove();
  invisible = null;
};

const again = async () => {
  restart();
  await nextTick();
  root.value.querySelector(demoMode.value === "invisible" ? ".like" : "#comment")?.focus();
};

const select = (mode, focus) => {
  if (demoMode.value === mode) return;
  demoMode.value = mode;
  restart();
  track("demo-tab", { tab: mode });
  if (focus) tabs.value[MODES.indexOf(mode)]?.focus();
};

const onTabKey = (event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  const next = { Home: 0, End: MODES.length - 1 }[event.key] ?? (step && (at.value + step + MODES.length) % MODES.length);
  if (next === undefined) return;
  event.preventDefault();
  select(MODES[next], true);
};

const complete = async () => {
  stage.value = "done";
  await nextTick();
  finish.value?.focus({ preventScroll: true });
  if (!bot.value && demoMode.value === "floating") runScript();
};

const post = () => {
  reply.value = text.value.trim();
  track("demo-reply", { mode: demoMode.value });
  complete();
};

const onProgress = ({ detail }) => {
  if (!startedAt) {
    startedAt = performance.now();
    mine.value = scene?.path() ?? null;
    if (!bot.value && demoMode.value !== "floating") runScript();
  }
  progress.value = detail.progress;
  scene?.progress(detail.progress);
};

const onSolve = () => {
  took.value = startedAt ? performance.now() - startedAt : null;
  startedAt = 0;
  scene?.burst();
};

const onError = ({ detail }) => {
  if (["instr_blocked", "aborted"].includes(detail?.code)) return;
  startedAt = 0;
  if (stage.value !== "busy") return;
  stage.value = "idle";
  failed.value = true;
};

const runScript = () => {
  const goal = card.value.querySelector("cap-widget, .button");
  scene.runScript(goal);
};

const like = () => {
  if (stage.value === "busy") return;
  if (!invisible) {
    invisible = new window.Cap({ apiEndpoint: "/api/" });
    invisible.addEventListener("progress", onProgress);
    invisible.addEventListener("error", onError);
    invisible.addEventListener("solve", () => {
      onSolve();
      if (stage.value !== "busy") return;
      track("demo-reply", { mode: "invisible" });
      complete();
    });
  }
  failed.value = false;
  progress.value = 0;
  startedAt = 0;
  stage.value = "busy";
  invisible.solve().catch(() => {});
};

watch(locale, () => {
  text.value = t.value.text;
}, { immediate: true });

onMounted(() => {
  scene = createScene({
    stage: stageEl.value,
    under: under.value,
    over: over.value,
    card: card.value,
    onScriptEnd: (path) => {
      bot.value = path;
    },
  });
  window.CAP_CUSTOM_FETCH = async (url, options) => {
    if (url === "/api/challenge") {
      const hex = (size) =>
        Array.from(window.crypto.getRandomValues(new Uint8Array(size)), (byte) => byte.toString(16).padStart(2, "0")).join("");

      track("demo");

      return new Response(
        JSON.stringify({
          challenge: Array.from({ length: 50 }, () => [hex(16), hex(2)]),
          token: "",
          expires: Date.now() + 600000,
          ...(await demoInstrumentation()),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "/api/redeem") {
      judgeDemo(options);
      track("demo-solved");

      return new Response(
        JSON.stringify({ success: true, token: "demo", expires: Date.now() + 3600000 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return await window.fetch(url, options);
  };

  document.addEventListener("error", onDemoError);

  let script = document.querySelector("script[data-cap-floating-loaded]");
  if (!script) {
    script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/cap-widget/cap-floating.min.js";
    script.async = true;
    script.dataset.capFloatingLoaded = "waiting";
    document.head.appendChild(script);
  }
  floats.value = script.dataset.capFloatingLoaded;
  for (const [type, state] of [["load", "ready"], ["error", "missing"]])
    script.addEventListener(type, () => {
      script.dataset.capFloatingLoaded = state;
      floats.value = state;
    });

  timer = setTimeout(() => {
    if (loaded.value === "waiting") loaded.value = "missing";
  }, 10000);
  customElements.whenDefined("cap-widget").then(() => {
    loaded.value = "ready";
  });
});

onBeforeUnmount(() => {
  clearTimeout(timer);
  scene?.destroy();
  document.removeEventListener("error", onDemoError);
  invisible?.widget.remove();
});
</script>

<template>
  <div ref="root" class="demo-page" :data-mode="demoMode">
    <div class="modes" role="tablist" :aria-label="t.modes" :style="{ '--at': at }" @keydown="onTabKey">
      <span class="modes-thumb" aria-hidden="true"></span>
      <button
        v-for="(mode, index) in MODES"
        :id="`demo-tab-${mode}`"
        :key="mode"
        :ref="(el) => (tabs[index] = el)"
        type="button"
        role="tab"
        aria-controls="demo-panel"
        :aria-selected="demoMode === mode"
        :tabindex="demoMode === mode ? 0 : -1"
        @click="select(mode)"
      >
        {{ t[mode] }}
      </button>
    </div>

    <div id="demo-panel" role="tabpanel" :aria-labelledby="`demo-tab-${demoMode}`">
      <p class="hint">{{ t[`try${cap(demoMode)}`] }}</p>

      <div ref="stageEl" class="stage" :data-done="stage === 'done'">
        <canvas ref="under" aria-hidden="true"></canvas>

        <div ref="card" class="card">
          <ul class="thread">
            <li>
              <span class="face" aria-hidden="true">M</span>
              <div>
                <p class="who">Mara <span>{{ t.time }}</span></p>
                <p class="said">{{ t.caption }}</p>
              </div>
            </li>
            <Transition name="mine">
              <li v-if="reply">
                <span class="face" data-who="you" aria-hidden="true">
                  <img src="/logo-small.webp" alt="" width="20" height="20" />
                </span>
                <div>
                  <p class="who">{{ t.you }} <span>{{ t.now }}</span></p>
                  <p class="said">{{ reply }}</p>
                </div>
              </li>
            </Transition>
          </ul>

          <div v-if="stage === 'done'" ref="finish" class="finish" role="status" tabindex="-1">
            <p class="finish-title">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path pathLength="1" d="m3.5 8.4 3 3 6-6.6" /></svg>
              {{ demoMode === "invisible" ? t.liked : t.posted }}
            </p>
            <p v-if="took !== null && took >= 100" class="finish-time">{{ t.took(duration(took)) }}</p>
            <table v-if="mine" class="paths">
              <thead>
                <tr><td></td><th scope="col" data-who="you">{{ t.you }}</th><th scope="col" data-who="script">{{ t.script }}</th></tr>
              </thead>
              <tbody>
                <tr><th scope="row">{{ t.moves }}</th><td>{{ number(mine.moves) }}</td><td>{{ bot ? number(bot.moves) : "–" }}</td></tr>
                <tr><th scope="row">{{ t.detour }}</th><td>{{ number(mine.detour) }}%</td><td>{{ bot ? `${number(bot.detour)}%` : "–" }}</td></tr>
              </tbody>
            </table>
            <p>{{ t.real }}</p>
            <div class="finish-actions">
              <a
                class="button"
                href="https://github.com/tiagozip/cap"
                target="_blank"
                rel="noopener"
                @click="track('star-cta', { source: 'demo-reply-modal' })"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6Z" />
                </svg>
                {{ t.star }}
              </a>
              <button type="button" class="button quiet" @click="again">{{ t.again }}</button>
            </div>
          </div>

          <div v-else-if="demoMode === 'invisible'" class="composer">
            <button type="button" class="button like" :aria-disabled="stage === 'busy' || loaded !== 'ready'" @click="loaded === 'ready' && like()">
              <span class="like-icon" :data-busy="stage === 'busy'" aria-hidden="true">
                <svg class="like-heart" viewBox="0 0 24 24">
                  <path d="M12 20.3 4.3 12.7a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.7.8.7-.8a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7Z" />
                </svg>
                <svg class="like-ring" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="9" :stroke-dasharray="RING" :stroke-dashoffset="RING * (1 - Math.max(8, progress) / 100)" />
                </svg>
              </span>
              {{ stage === "busy" ? t.liking : t.like }}
            </button>
            <p v-if="failed" class="problem" role="alert">{{ t.failed }}</p>
            <p v-else-if="loaded === 'missing'" class="problem" role="alert">{{ t.unavailable }}</p>
          </div>

          <form v-else :key="`${demoMode}-${round}`" class="composer" @submit.prevent="post">
            <div class="field">
              <label for="comment">{{ t.label }}</label>
              <textarea id="comment" v-model="text" name="comment" rows="2" required :placeholder="t.placeholder"></textarea>
            </div>
            <template v-if="demoMode === 'widget'">
              <div class="slot">
                <ClientOnly>
                  <cap-widget
                    v-if="loaded !== 'missing'"
                    class="demo-inline"
                    required
                    data-cap-api-endpoint="/api/"
                    :data-cap-lang="widgetLang"
                    @progress="onProgress"
                    @solve="onSolve"
                  ></cap-widget>
                </ClientOnly>
                <p v-if="loaded === 'waiting'" class="slot-note">{{ t.loading }}</p>
                <p v-if="loaded === 'missing'" class="problem" role="alert">{{ t.unavailable }}</p>
              </div>
              <button type="submit" class="button" :disabled="loaded !== 'ready'">{{ t.reply }}</button>
            </template>
            <template v-else>
              <p v-if="loaded === 'missing' || floats === 'missing'" class="problem" role="alert">{{ t.unavailable }}</p>
              <button
                type="submit"
                class="button"
                :disabled="loaded !== 'ready' || floats !== 'ready'"
                data-cap-floating="#demo-floating-widget"
                data-cap-floating-position="top"
                data-cap-floating-offset="10"
              >
                {{ t.reply }}
              </button>
            </template>
          </form>
        </div>

        <canvas ref="over" class="over" aria-hidden="true"></canvas>

        <button v-if="stage !== 'done'" type="button" class="run" data-untracked @click="runScript">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.4v9.2L12.5 8Z" /></svg>
          {{ t.run }}
        </button>
      </div>
      <p class="trace">{{ t.trace }}</p>

      <div class="code">
        <div v-for="mode in MODES" :key="mode" :data-for="mode">
          <slot :name="mode" />
        </div>
      </div>
      <p class="more">
        <a :href="`${prefix}/guide/${demoMode}.html`">{{ t[`docs${cap(demoMode)}`] }}</a>
      </p>
    </div>

    <ClientOnly>
      <cap-widget
        id="demo-floating-widget"
        :key="round"
        data-cap-api-endpoint="/api/"
        :data-cap-lang="widgetLang"
        style="display: none"
        @progress="onProgress"
        @solve="onSolve"
      ></cap-widget>
    </ClientOnly>
  </div>
</template>

<style scoped>
.demo-page {
  position: relative;
  margin-top: 24px;
  container-type: inline-size;
}

.modes {
  position: relative;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: min(100%, 384px);
  padding: 4px;
  border-radius: 12px;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge);
}

.modes-thumb {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px) / 3);
  border-radius: 8px;
  background: #ffffff14;
  transform: translateX(calc(var(--at) * 100%));
  transition: transform 260ms var(--ease-out);
}

.modes button {
  position: relative;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 8px;
  color: var(--text-secondary);
  font-size: 14px;
  white-space: nowrap;
  transition: color 160ms ease;
}

.modes button[aria-selected="true"] {
  color: var(--text);
}

.hint {
  margin: 12px 0 20px !important;
  text-wrap: pretty;
}

.stage {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 640px;
  padding: 56px 24px 72px;
  border-radius: 16px;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--edge);
  overflow: hidden;
}

.stage canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.stage .over {
  z-index: 2;
}

.stage[data-done="true"] .over {
  z-index: 0;
}

.card {
  position: relative;
  z-index: 1;
  width: min(100%, 380px);
  border-radius: 16px;
  background: #1e1e2e;
  box-shadow:
    0 0 0 1px var(--edge-strong),
    0 2px 4px #0000002e,
    0 12px 28px -8px #00000059,
    0 32px 64px -24px #00000073;
}

.card p {
  margin: 0;
}

.run {
  position: absolute;
  z-index: 3;
  right: 16px;
  bottom: 16px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 14px 0 12px;
  border-radius: 10px;
  background: #1e1e2e;
  box-shadow: inset 0 0 0 1px var(--edge-strong);
  color: var(--text);
  font-size: 14px;
  transition:
    background-color 150ms ease,
    scale 160ms var(--ease-out);
}

.run:active {
  scale: 0.97;
}

.run svg {
  width: 16px;
  height: 16px;
  fill: #f38ba8;
}

.trace {
  margin: 12px 0 0 !important;
  color: var(--text-faint);
  font-size: 14px;
  line-height: 21px;
  text-wrap: pretty;
}

.finish .paths {
  display: table;
  width: 100%;
  margin: 8px 0;
  border-collapse: collapse;
  font-size: 14px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
}

.paths tr {
  border: 0;
  background: none;
}

.paths :is(th, td) {
  padding: 5px 0;
  border: 0;
  background: none;
  color: var(--text);
  font-weight: 400;
  text-align: right;
}

.paths :is(th, td) + :is(th, td) {
  padding-left: 16px;
}

.paths th[scope="row"] {
  color: var(--text-secondary);
  text-align: left;
}

.paths th[data-who="you"] {
  color: var(--accent);
}

.paths th[data-who="script"] {
  color: #f38ba8;
}

.thread {
  margin: 0;
  padding: 20px;
  list-style: none;
}

.thread li {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  gap: 12px;
  margin: 0;
  padding: 0;
}

.thread li::before {
  display: none;
}

.thread li + li {
  margin-top: 16px;
}

.face {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f5c2e7;
  color: var(--ground);
  font-size: 14px;
  font-weight: 500;
}

.face[data-who="you"] {
  background: #89b4fa33;
}

.face img {
  width: 20px;
  height: 20px;
  object-fit: contain;
}

.who {
  color: var(--text);
  font-size: 14px;
  line-height: 18px;
}

.who span {
  margin-left: 4px;
  color: var(--text-faint);
  font-size: 13px;
}

.said {
  color: var(--text-secondary);
  font-size: 15px;
  line-height: 22px;
  overflow-wrap: anywhere;
}

.composer,
.finish {
  display: grid;
  gap: 10px;
  padding: 16px;
  box-shadow: inset 0 1px var(--edge);
}

.field {
  display: grid;
  border-radius: 10px;
  background: var(--ground);
  box-shadow: inset 0 0 0 1px var(--edge-strong);
}

.field:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.field label {
  padding: 8px 12px 0;
  color: var(--text-faint);
  font-size: 13px;
  line-height: 18px;
}

.field textarea {
  display: block;
  width: 100%;
  min-height: 56px;
  padding: 2px 12px 8px;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 16px;
  line-height: 22px;
  outline: none;
  resize: none;
}

.slot {
  position: relative;
  min-height: 58px;
}

.demo-inline {
  position: relative;
  display: block;
  width: 100%;
  --cap-widget-width: 100%;
  --cap-background: var(--ground);
}

.demo-inline:not(:defined) {
  display: none;
}

.slot-note {
  display: grid;
  place-items: center;
  height: 58px;
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px var(--edge);
  color: var(--text-faint);
  font-size: 14px;
}

.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 10px;
  background: var(--text);
  color: var(--ground) !important;
  font-size: 15px;
  font-weight: 500;
  text-decoration: none !important;
  transition:
    background-color 150ms ease,
    scale 160ms var(--ease-out);
}

.button:active {
  scale: 0.98;
}

.button:disabled {
  opacity: 0.5;
}

.button.quiet {
  background: #ffffff0f;
  color: var(--text) !important;
}

.button > svg {
  width: 16px;
  height: 16px;
  margin-left: -2px;
  fill: currentColor;
}

.like-icon {
  position: relative;
  width: 20px;
  height: 20px;
  margin-left: -4px;
}

.like-icon svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  transition:
    opacity 200ms var(--ease-out),
    scale 200ms var(--ease-out);
}

.like-ring {
  opacity: 0;
  rotate: -90deg;
  scale: 0.6;
}

.like-ring circle:first-child {
  opacity: 0.25;
}

.like-ring circle:last-child {
  stroke-linecap: round;
  transition: stroke-dashoffset 200ms linear;
}

.like-icon[data-busy="true"] .like-heart {
  opacity: 0;
  scale: 0.6;
}

.like-icon[data-busy="true"] .like-ring {
  opacity: 1;
  scale: 1;
}

.problem {
  color: var(--vp-c-danger-1);
  font-size: 14px;
  line-height: 20px;
}

.finish {
  gap: 6px;
  padding: 20px;
  outline: none;
}

.finish p {
  font-size: 14px;
  line-height: 21px;
  text-wrap: pretty;
}

.finish .finish-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 17px;
  line-height: 24px;
}

.finish-title svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--vp-c-success-1);
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
}

.finish .finish-time {
  color: var(--text);
}

.finish-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.finish-actions .button {
  flex: 1 1 auto;
  min-height: 40px;
  font-size: 14px;
  white-space: nowrap;
}

.code {
  margin-top: 16px;
}

.demo-page[data-mode="widget"] .code > :not([data-for="widget"]),
.demo-page[data-mode="floating"] .code > :not([data-for="floating"]),
.demo-page[data-mode="invisible"] .code > :not([data-for="invisible"]) {
  display: none;
}

.more {
  margin-top: 12px !important;
}

.modes button:focus-visible,
.run:focus-visible,
.button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@container (max-width: 539px) {
  .stage {
    min-height: 0;
    padding: 40px 16px 80px;
  }

  .modes button {
    min-height: 40px;
  }
}

@media (hover: hover) {
  .modes button:hover {
    color: var(--text);
  }

  .run:hover {
    background: #262638;
  }

  .button:hover:not(:disabled) {
    background: #dfe5fa;
  }

  .button.quiet:hover {
    background: #ffffff1a;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .mine-enter-active {
    transition:
      opacity 320ms var(--ease-out),
      transform 420ms var(--ease-out),
      filter 320ms var(--ease-out);
  }

  .mine-enter-from {
    opacity: 0;
    transform: translateY(40px);
    filter: blur(4px);
  }

  .finish {
    animation: finish-in 300ms var(--ease-out) both;
  }

  .finish-title svg {
    animation: finish-tick 360ms var(--ease-out) 140ms both;
  }
}

@media (prefers-reduced-motion: reduce) {
  .modes-thumb,
  .run,
  .like-icon svg,
  .button {
    transition: none;
  }
}

@keyframes finish-in {
  from {
    opacity: 0;
    filter: blur(4px);
  }
}

@keyframes finish-tick {
  from {
    stroke-dashoffset: 1;
  }
}

</style>
