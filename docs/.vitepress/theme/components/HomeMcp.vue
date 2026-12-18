<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import claude from "../../../../capd/dashboard/src/assets/agents/claude.svg?raw";
import CopyCheck from "./CopyCheck.vue";

const props = defineProps({
  t: { type: Object, required: true },
  lp: { type: String, default: "" },
});

const PROMPT =
  "Connect to my capd server over MCP. The endpoint is /mcp on my capd URL, so ask me for the URL if you don't know it. Setup steps for each agent are at https://trycap.dev/guide/capd/options.html#mcp-server";

const AGENTS = [
  {
    name: "Claude Code",
    icon: claude,
    past: ["list_blocked_ips", "get_analytics"],
    tools: [
      { name: "what_changed", ms: 184, args: { siteKey: "a3f09c1e7b", range: "1h" }, chips: { range: "1h" } },
      { name: "search_events", ms: 96, args: { siteKey: "a3f09c1e7b", range: "1h", f: "asn:64500" }, chips: { filter: "asn:64500" } },
      { name: "block_ip", ms: 41, args: { siteKey: "a3f09c1e7b", ip: "203.0.113.0/24", duration: 86400 }, chips: { ip: "203.0.113.0/24" } },
    ],
  },
];

const LAST = 5;

const box = ref(null);
const thread = ref(null);
const at = 0;
const stage = ref(0);
const open = ref(-1);
const band = ref(null);
const frame = ref(null);
const handsIn = ref(false);
const promptCopied = ref(false);

const chat = computed(() => props.t.mcpChats[at]);
const reply = computed(() => {
  let n = 0;
  return chat.value.reply.split("`").flatMap((part, i) =>
    i % 2 ? [{ text: part, code: true, n: n++ }] : part.split(" ").filter(Boolean).map((text) => ({ text, code: false, n: n++ })),
  );
});

let promptTimer = 0;
let seen;
let timer = 0;
let gen = 0;
let live = false;
let still = false;

const grow = async (change) => {
  const before = thread.value.offsetHeight;
  change();
  await nextTick();
  const delta = thread.value.offsetHeight - before;
  if (still || !delta) return;
  thread.value.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], {
    duration: 460,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  });
};

const play = async () => {
  const mine = ++gen;
  clearTimeout(timer);
  const pace = [500, ...AGENTS[at].tools.map((tool) => 620 + tool.ms * 3), reply.value.length * 55 + 420];
  for (const ms of pace) {
    await new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    });
    if (mine !== gen) return;
    await grow(() => {
      stage.value++;
    });
  }
};

const toggle = (i) =>
  grow(() => {
    open.value = open.value === i ? -1 : i;
  });

const copyPrompt = async () => {
  try {
    await navigator.clipboard.writeText(PROMPT);
  } catch {
    return;
  }
  promptCopied.value = true;
  clearTimeout(promptTimer);
  promptTimer = setTimeout(() => {
    promptCopied.value = false;
  }, 2200);
};

let card;
const onReady = (e) => {
  if (e.origin === location.origin && e.data === "hands-ready" && e.source === frame.value?.contentWindow) handsIn.value = true;
};
const aim = (e) => {
  const r = frame.value?.getBoundingClientRect();
  if (!r) return;
  frame.value.contentWindow?.postMessage({ type: "hands-pointer", x: e.clientX - r.left, y: e.clientY - r.top, out: e.type === "pointerleave" }, location.origin);
};

onMounted(() => {
  addEventListener("message", onReady);
  card = band.value.closest(".tb-c-mcp");
  card?.addEventListener("pointermove", aim);
  card?.addEventListener("pointerleave", aim);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    still = true;
    stage.value = LAST;
    return;
  }
  seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      live = true;
      seen.disconnect();
      play();
    },
    { threshold: 0.45 },
  );
  seen.observe(box.value);
});

onBeforeUnmount(() => {
  removeEventListener("message", onReady);
  card?.removeEventListener("pointermove", aim);
  card?.removeEventListener("pointerleave", aim);
  gen++;
  clearTimeout(timer);
  clearTimeout(promptTimer);
  seen?.disconnect();
});
</script>

<template>
  <div ref="band" class="mcp-hands" :class="{ 'mcp-hands-in': handsIn }">
    <iframe ref="frame" src="/hands/index.html" title="Line drawing of a robotic hand and a human hand reaching for each other" loading="lazy" tabindex="-1"></iframe>
  </div>
  <div class="mcp-copy">
    <h3>{{ props.t.mcpTitle }}</h3>
    <p>{{ props.t.mcpBody }}</p>
    <button type="button" class="btn btn-ghost mc-prompt" :class="{ 'is-copied': promptCopied }" data-cta="mcp_prompt" data-cta-location="home" @click="copyPrompt">
      <CopyCheck :copied="promptCopied" :size="16" :stroke-width="1.6" />
      <span class="mc-prompt-label">
        <span class="mc-pl-idle">{{ props.t.mcpPrompt }}</span>
        <span class="mc-pl-done">{{ props.t.heroCtaCopied }}</span>
      </span>
      <span class="sr-only" role="status">{{ promptCopied ? props.t.heroCtaCopied : "" }}</span>
    </button>
  </div>
  <div ref="box" class="mcp-box" role="group" :aria-label="props.t.mcpChatAlt">
    <div class="kb-client">
      <div class="kb-view">
        <div ref="thread" class="kb-thread">
          <Transition name="kb-swap" mode="out-in">
            <div :key="at" class="kb-turns">
              <div class="kb-turn kb-end">
                <span class="kb-bubble kb-sent">{{ chat.ask }}</span>
              </div>
              <div v-if="stage >= 1" class="kb-turn">
                <div class="kb-call" :data-state="stage >= 4 ? 'done' : 'running'" :data-open="open === 0 || undefined">
                  <button type="button" class="kb-call-row" :aria-expanded="open === 0" :disabled="stage < 4" @click="toggle(0)">
                    <svg class="kb-mark" :data-state="stage >= 4 ? 'done' : 'running'" viewBox="0 0 16 16" aria-hidden="true">
                      <circle class="kb-mark-ring" cx="8" cy="8" r="6.25" />
                      <circle class="kb-mark-fill" cx="8" cy="8" r="7" />
                      <path class="kb-mark-check" d="M5 8.4l2 2 4-4.6" />
                    </svg>
                    <span class="kb-tool" :class="{ 'kb-running': stage < 4 }" :style="{ '--spread': '24px' }">{{ stage < 4 ? AGENTS[at].tools[Math.min(stage - 1, 2)].name : `Ran ${AGENTS[at].tools.length} tools` }}</span>
                    <span class="kb-status">{{ stage >= 4 ? "what_changed, search_events, block_ip" : "" }}</span>
                    <svg class="kb-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.25 8 9.75l3.5-3.5" /></svg>
                  </button>
                  <div class="kb-json" :aria-hidden="open !== 0">
                    <div class="kb-json-inner">
                      <div class="kb-tools-list">
                        <div v-for="(tool, i) in AGENTS[at].tools" :key="i" class="kb-tools-item">
                          <span class="kb-tool">{{ tool.name }}</span>
                          <span class="kb-status">{{ chat.results[i] }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <p v-if="stage >= 4" class="kb-reply kb-stream">
                  <template v-for="part in reply" :key="part.n"><code v-if="part.code" class="kb-word kb-code" :style="{ '--w': part.n }">{{ part.text }}</code><span v-else class="kb-word" :style="{ '--w': part.n }">{{ part.text }}</span>{{ " " }}</template>
                </p>
              </div>
            </div>
          </Transition>
        </div>
      </div>
      <div class="kb-composer" aria-hidden="true">
        <span class="kb-field">{{ props.t.mcpAsk.replace("{agent}", AGENTS[at].name) }}</span>
        <span class="kb-send" :data-busy="(stage > 0 && stage < LAST) || undefined">
          <svg class="kb-send-go" viewBox="0 0 16 16"><path d="M8 12.5v-9M4.25 7.25 8 3.5l3.75 3.75" /></svg>
          <svg class="kb-send-stop" viewBox="0 0 16 16"><rect x="4.75" y="4.75" width="6.5" height="6.5" rx="1.5" /></svg>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mcp-box {
  display: grid;
  justify-items: center;
  align-content: center;
}

.kb-client {
  --kb-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --kb-line: var(--edge-strong);
  display: grid;
  width: min(100%, 400px);
  gap: 12px;
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 400;
  line-height: 1.25rem;
}

.kb-view {
  position: relative;
}

.kb-thread {
  position: relative;
  padding: 0;
  will-change: transform;
}


.kb-turns {
  display: grid;
  gap: 12px;
}

.kb-turn {
  display: grid;
  justify-items: start;
  gap: 10px;
  min-width: 0;
}

.kb-turn.kb-end {
  justify-items: end;
}

.kb-turn:not(.kb-end) {
  gap: 6px;
}

.kb-bubble {
  max-width: min(80%, 270px);
  padding: 8px 14px;
  border-radius: 18px;
  border-end-end-radius: 8px;
  background: color-mix(in oklab, var(--accent) 16%, var(--raised));
  font-size: 0.9375rem;
  line-height: 1.375;
  overflow-wrap: break-word;
  transform-origin: 100% 100%;
}

.kb-who {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.75rem;
  line-height: 1rem;
  font-weight: 500;
  color: var(--text-secondary);
}

.kb-who-icon {
  display: grid;
}

.kb-who-icon :deep(svg) {
  width: 14px;
  height: 14px;
}


.kb-mark {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.kb-mark-ring {
  stroke: var(--text-secondary);
  stroke-width: 1.25;
  stroke-dasharray: 1.2 2;
  transform-box: fill-box;
  transform-origin: 50% 50%;
  transition: opacity 200ms var(--kb-ease);
}

.kb-mark-fill {
  fill: var(--success);
  transform-box: fill-box;
  transform-origin: 50% 50%;
  transition:
    opacity 240ms var(--kb-ease),
    scale 240ms var(--kb-ease);
}

.kb-mark-check {
  stroke: var(--panel);
  stroke-width: 1.6;
  transition: opacity 240ms var(--kb-ease) 60ms;
}

.kb-mark[data-state="running"] :is(.kb-mark-fill, .kb-mark-check) {
  opacity: 0;
}

.kb-mark[data-state="running"] .kb-mark-fill {
  scale: 0.5;
}

.kb-mark[data-state="done"] .kb-mark-ring {
  opacity: 0;
}

.kb-calls {
  display: grid;
  gap: 2px;
  justify-self: stretch;
  margin-inline: -8px;
}

.kb-call-row {
  display: grid;
  grid-template-columns: 14px auto minmax(0, 1fr) 14px;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 4px 0;
  border: 0;
  border-radius: 10px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.8125rem;
  line-height: 1.125rem;
  text-align: start;
  cursor: pointer;
  transition: background-color 150ms var(--kb-ease);
}

.kb-call-row:disabled {
  cursor: default;
}

.kb-call-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.kb-tool {
  flex: none;
  font-weight: 500;
  color: var(--text);
}

.kb-chevron {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    opacity 200ms var(--kb-ease),
    rotate 200ms var(--kb-ease);
}

.kb-call[data-state="running"] .kb-chevron {
  opacity: 0;
}

.kb-call[data-open] .kb-chevron {
  rotate: 180deg;
}

.kb-status {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-faint);
}

.kb-status > span {
  justify-self: start;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-json {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  box-shadow: inset 0 0 0 transparent;
  transition:
    grid-template-rows 240ms var(--kb-ease),
    opacity 180ms var(--kb-ease);
}

.kb-call[data-open] .kb-json {
  grid-template-rows: 1fr;
  opacity: 1;
}

.kb-json-inner {
  overflow: hidden;
}

.kb-tools-list {
  display: grid;
  gap: 6px;
  margin: 4px 0 2px 22px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #ffffff06;
}

.kb-tools-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 0.8125rem;
  line-height: 1.25rem;
}

.kb-json-body {
  display: block;
  margin: 2px 8px 6px 30px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #ffffff06;
  font: 0.75rem/1.6 var(--font-code);
  color: var(--text-secondary);
  white-space: pre;
}

.kb-json-line {
  display: block;
}

.kb-json-arg {
  padding-left: 2ch;
}

.kb-json-key {
  color: var(--text);
}

.kb-json-str {
  color: #a6e3a1;
}

.kb-json-num {
  color: #fab387;
}

.kb-reply {
  font-size: 0.9375rem;
  line-height: 1.6;
  text-wrap: pretty;
}

.kb-code {
  padding: 1px 5px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px var(--edge);
  background: #ffffff0a;
  font: 0.8125rem/1.4 var(--font-code);
}

.kb-composer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 32px;
  align-items: center;
  gap: 12px;
  padding: 6px 6px 6px 18px;
  border-radius: 22px;
  background: color-mix(in oklab, var(--panel) 88%, transparent);
  box-shadow: inset 0 0 0 1px var(--edge);
}

.kb-field {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.9375rem;
  line-height: 1.375rem;
  color: var(--text-faint);
}


.kb-send {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 16px;
  background: #cdd6f414;
  color: var(--text-secondary);
}

.kb-send svg {
  grid-area: 1 / 1;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition:
    opacity 200ms var(--kb-ease),
    scale 200ms var(--kb-ease),
    filter 200ms var(--kb-ease);
}

.kb-send-stop {
  fill: currentColor;
  stroke: none;
}

.kb-send:not([data-busy]) .kb-send-stop,
.kb-send[data-busy] .kb-send-go {
  opacity: 0;
  scale: 0.25;
  filter: blur(4px);
}

@media (hover: hover) {
  .kb-call-row:not(:disabled):hover {
    background: #ffffff08;
  }

  .kb-call-row:not(:disabled):hover .kb-chevron {
    stroke: var(--text);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .kb-swap-enter-active,
  .kb-swap-leave-active {
    transition:
      opacity 180ms var(--kb-ease),
      filter 180ms var(--kb-ease);
  }

  .kb-swap-enter-from,
  .kb-swap-leave-to {
    opacity: 0;
    filter: blur(4px);
  }

  .kb-step-enter-active,
  .kb-step-leave-active {
    transition:
      opacity 150ms var(--kb-ease),
      filter 150ms var(--kb-ease),
      translate 150ms var(--kb-ease);
  }

  .kb-step-enter-from {
    opacity: 0;
    filter: blur(2px);
    translate: 0 6px;
  }

  .kb-step-leave-to {
    opacity: 0;
    filter: blur(2px);
    translate: 0 -6px;
  }

  .kb-in,
  .kb-call,
  .kb-json {
    animation: kb-rise 320ms var(--kb-ease) backwards;
  }

  .kb-call[data-state="running"] .kb-mark-ring {
    animation: kb-spin 2.4s linear infinite;
  }

  .kb-call[data-state="running"] .kb-tool,
  .kb-running {
    background-image:
      linear-gradient(90deg, transparent calc(50% - var(--spread)), currentColor, transparent calc(50% + var(--spread))),
      linear-gradient(color-mix(in oklab, currentColor 45%, transparent), color-mix(in oklab, currentColor 45%, transparent));
    background-size:
      250% 100%,
      auto;
    background-repeat: no-repeat;
    background-clip: text;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    animation: kb-shimmer 900ms linear infinite;
  }

  .kb-stream .kb-word {
    animation:
      kb-appear 180ms cubic-bezier(0.25, 0.1, 0.25, 1) calc(120ms + var(--w) * 55ms) backwards,
      kb-hue 180ms linear calc(120ms + var(--w) * 55ms) backwards;
  }
}

@keyframes kb-rise {
  from {
    opacity: 0;
    filter: blur(2px);
    transform: translateY(6px);
  }
}

@keyframes kb-appear {
  from {
    opacity: 0;
  }
}

@keyframes kb-spin {
  to {
    rotate: 1turn;
  }
}

@keyframes kb-shimmer {
  from {
    background-position: 100%;
  }

  to {
    background-position: 0%;
  }
}

@keyframes kb-hue {
  0% {
    color: #89b4fa;
  }

  30% {
    color: #cba6f7;
  }

  60% {
    color: #f5c2e7;
  }
}

@media (max-width: 640px) {
  .kb-view {
    height: 360px;
  }

  .kb-bubble {
    max-width: min(88%, 270px);
  }
}
</style>

<style>
#homev2 .tb-c-mcp .mcp {
  align-items: end;
  min-height: 540px;
}

#homev2 .mcp-hands {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  mask-image: linear-gradient(to bottom, transparent, #000 18%, #000 65%, transparent 98%);
  opacity: 0;
  transition: opacity 900ms var(--ease-out);
}

#homev2 .mcp-hands-in {
  opacity: 0.55;
}

#homev2 .mcp-hands iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  color-scheme: dark;
}

#homev2 .tb-c-mcp .mcp-copy {
  position: relative;
  z-index: 2;
}

#homev2 .tb-c-mcp .mcp-box {
  position: relative;
  z-index: 1;
  align-self: end;
  justify-items: end;
}

#homev2 .tb-c-mcp .mcp-copy {
  align-self: end;
}

#homev2 .tb-c-mcp .mcp-box {
  justify-items: end;
}

@media (prefers-reduced-motion: reduce) {
  #homev2 .mcp-hands {
    transition: none;
  }
}

@media (max-width: 760px) {
  #homev2 .tb-c-mcp .mcp {
    min-height: 0;
    padding-top: 230px;
  }

  #homev2 .mcp-hands {
    inset: 0 0 auto;
    height: 300px;
  }
}

#homev2 .mc-prompt {
  gap: 9px;
  padding-inline: 14px 16px;
}

#homev2 .mc-prompt-label {
  display: grid;
  justify-items: start;
}

#homev2 .mc-prompt-label > span {
  grid-area: 1 / 1;
  transition:
    opacity 200ms var(--ease-out),
    scale 200ms var(--ease-out),
    filter 200ms var(--ease-out);
}

#homev2 .mc-pl-done,
#homev2 .mc-prompt.is-copied .mc-pl-idle {
  opacity: 0;
  scale: 0.25;
  filter: blur(4px);
}

#homev2 .mc-pl-done,
#homev2 .mc-prompt.is-copied .mc-pl-idle {
  scale: 0.9;
}

#homev2 .mc-prompt.is-copied .mc-pl-done {
  opacity: 1;
  scale: 1;
  filter: none;
}

</style>
