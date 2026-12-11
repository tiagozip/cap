<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import claude from "../../../../capd/dashboard/src/assets/agents/claude.svg?raw";
import codex from "../../../../capd/dashboard/src/assets/agents/codex.svg?raw";
import cursor from "../../../../capd/dashboard/src/assets/agents/cursor.svg?raw";
import CopyCheck from "./CopyCheck.vue";

const props = defineProps({
  t: { type: Object, required: true },
  lp: { type: String, default: "" },
});

const URL = "https://cap.example.com/mcp";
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
    code: [
      [["c-tag", "claude"], ["", " mcp add "], ["c-attr", "--transport"], ["", " http capd \\"]],
      [["", "  "], ["c-str", URL]],
    ],
  },
  {
    name: "Cursor",
    icon: cursor,
    file: "~/.cursor/mcp.json",
    past: ["get_rules", "get_geo_stats"],
    tools: [
      { name: "get_site_key", ms: 22, args: { siteKey: "5d2b8e04c6" }, chips: {} },
      { name: "update_site_key", ms: 31, args: { siteKey: "5d2b8e04c6", corsOrigins: ["https://example.com", "https://shop.example.com"] }, chips: {} },
      { name: "get_site_key", ms: 19, args: { siteKey: "5d2b8e04c6" }, chips: {} },
    ],
    code: [
      [["", "{"]],
      [["", "  "], ["c-attr", '"mcpServers"'], ["", ": {"]],
      [["", "    "], ["c-attr", '"capd"'], ["", ": {"]],
      [["", "      "], ["c-attr", '"url"'], ["", ": "], ["c-str", `"${URL}"`]],
      [["", "    }"]],
      [["", "  }"]],
      [["", "}"]],
    ],
  },
  {
    name: "Codex",
    icon: codex,
    past: ["get_insights", "list_blocked_ips"],
    tools: [
      { name: "get_analytics", ms: 143, args: { siteKey: "5d2b8e04c6", range: "7d" }, chips: { range: "7d" } },
      { name: "get_top", ms: 88, args: { siteKey: "5d2b8e04c6", range: "7d", dims: "reason" }, chips: { top: "reason" } },
      { name: "what_changed", ms: 171, args: { siteKey: "5d2b8e04c6", range: "7d" }, chips: { range: "7d" } },
    ],
    code: [
      [["c-tag", "codex"], ["", " mcp add capd \\"]],
      [["", "  "], ["c-attr", "--url"], ["", " "], ["c-str", URL]],
    ],
  },
];

const LAST = 5;

const box = ref(null);
const thread = ref(null);
const at = ref(0);
const stage = ref(0);
const open = ref(-1);
const copied = ref(false);
const promptCopied = ref(false);
const snippets = ref([]);
const snipHeight = ref(null);
const tabs = ref([]);
const pill = ref({ x: 0, w: 0 });
let sizes = null;

const chat = computed(() => props.t.mcpChats[at.value]);
const reply = computed(() => {
  let n = 0;
  return chat.value.reply.split("`").flatMap((part, i) =>
    i % 2 ? [{ text: part, code: true, n: n++ }] : part.split(" ").filter(Boolean).map((text) => ({ text, code: false, n: n++ })),
  );
});

const place = () => {
  const tab = tabs.value[at.value];
  if (tab) pill.value = { x: tab.offsetLeft, w: tab.offsetWidth };
};

const fit = async () => {
  await nextTick();
  snipHeight.value = snippets.value[at.value]?.offsetHeight ?? null;
};
watch(at, fit);

const snippet = computed(() =>
  AGENTS[at.value].code.map((line) => line.map(([, text]) => text).join("")).join("\n"),
);

let copyTimer = 0;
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
  const pace = [500, ...AGENTS[at.value].tools.map((tool) => 620 + tool.ms * 3), reply.value.length * 55 + 420];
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

const pick = (i) => {
  if (i === at.value) return;
  at.value = i;
  open.value = -1;
  if (still) return;
  stage.value = 0;
  if (live) play();
};

const toggle = (i) =>
  grow(() => {
    open.value = open.value === i ? -1 : i;
  });

const copy = async () => {
  try {
    await navigator.clipboard.writeText(snippet.value);
  } catch {
    return;
  }
  copied.value = true;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 2200);
};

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

watch(at, place, { flush: "post" });

onMounted(() => {
  place();
  sizes = new ResizeObserver(place);
  sizes.observe(tabs.value[0].parentElement);
  fit();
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
  gen++;
  clearTimeout(timer);
  clearTimeout(copyTimer);
  clearTimeout(promptTimer);
  seen?.disconnect();
  sizes?.disconnect();
});
</script>

<template>
  <div class="mcp-copy">
    <h2>{{ props.t.mcpTitle }}</h2>
    <p>{{ props.t.mcpBody }}</p>
    <div class="code-win mc-win">
      <div class="code-head">
        <div class="seg" role="tablist" :aria-label="props.t.mcpClientLabel" :style="{ '--pill-x': `${pill.x}px`, '--pill-w': `${pill.w}px` }">
          <span class="seg-pill" aria-hidden="true"></span>
          <button v-for="(a, i) in AGENTS" :key="a.name" type="button" role="tab" ref="tabs" class="seg-opt mc-tab" :aria-selected="i === at" :aria-label="a.name" @click="pick(i)">
            <span class="mc-tab-icon" aria-hidden="true" v-html="a.icon"></span>
            <span class="mc-tab-name">{{ a.name }}</span>
          </button>
        </div>
        <button type="button" class="code-copy mc-copy" :class="{ 'is-copied': copied }" :aria-label="props.t.startCopy" :title="props.t.startCopy" @click="copy">
          <CopyCheck :copied="copied" :size="15" :stroke-width="1.6" />
          <span class="sr-only" role="status">{{ copied ? props.t.heroCtaCopied : "" }}</span>
        </button>
      </div>
      <div class="mc-snippets" :style="{ height: snipHeight ? `${snipHeight}px` : undefined }">
        <div v-for="(a, i) in AGENTS" :key="a.name" ref="snippets" class="mc-snippet" :class="{ 'mc-shown': i === at }" :aria-hidden="i !== at">
          <span v-if="a.file" class="mc-file">{{ a.file }}</span>
          <pre class="code"><code><span v-for="(line, li) in a.code" :key="li" class="mc-code-line"><span v-for="([c, text], ti) in line" :key="ti" :class="c || undefined">{{ text }}</span></span></code></pre>
        </div>
      </div>
    </div>
    <button type="button" class="btn btn-primary mc-prompt" :class="{ 'is-copied': promptCopied }" data-cta="mcp_prompt" data-cta-location="home" @click="copyPrompt">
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
              <template v-for="(turn, n) in chat.past" :key="n">
                <div class="kb-turn kb-end kb-old" :data-gone="stage >= 4 || undefined">
                  <span class="kb-bubble">{{ turn[0] }}</span>
                </div>
                <div class="kb-turn kb-old" :data-gone="stage >= 4 || undefined">
                  <span class="kb-who"><span class="kb-who-icon" aria-hidden="true" v-html="AGENTS[at].icon"></span>{{ AGENTS[at].name }}</span>
                  <span class="kb-ran">
                    <svg class="kb-mark" data-state="done" viewBox="0 0 16 16" aria-hidden="true"><circle class="kb-mark-fill" cx="8" cy="8" r="7" /><path class="kb-mark-check" d="M5 8.4l2 2 4-4.6" /></svg>
                    <span class="kb-tool">{{ AGENTS[at].past[n] }}</span>
                  </span>
                  <p class="kb-reply">{{ turn[1] }}</p>
                </div>
              </template>
              <div class="kb-turn kb-end">
                <span class="kb-bubble kb-sent">{{ chat.ask }}</span>
              </div>
              <div v-if="stage >= 1" class="kb-turn">
                <span class="kb-who kb-in"><span class="kb-who-icon" aria-hidden="true" v-html="AGENTS[at].icon"></span>{{ AGENTS[at].name }}</span>
                <div class="kb-calls">
                  <template v-for="(tool, i) in AGENTS[at].tools" :key="i">
                    <div v-if="stage >= i + 1" class="kb-call" :data-state="stage > i + 1 ? 'done' : 'running'" :data-open="open === i || undefined">
                      <button type="button" class="kb-call-row" :aria-expanded="open === i" :disabled="stage <= i + 1" @click="toggle(i)">
                        <svg class="kb-mark" :data-state="stage > i + 1 ? 'done' : 'running'" viewBox="0 0 16 16" aria-hidden="true">
                          <circle class="kb-mark-ring" cx="8" cy="8" r="6.25" />
                          <circle class="kb-mark-fill" cx="8" cy="8" r="7" />
                          <path class="kb-mark-check" d="M5 8.4l2 2 4-4.6" />
                        </svg>
                        <span class="kb-call-main">
                          <span class="kb-tool" :style="{ '--spread': `${tool.name.length * 2}px` }">{{ tool.name }}</span>
                          <span v-for="(value, label) in tool.chips" :key="label" class="kb-chip"><span class="kb-chip-key">{{ label }}</span>{{ value }}</span>
                        </span>
                        <span class="kb-ms">{{ stage > i + 1 ? `${tool.ms} ms` : "" }}</span>
                        <svg class="kb-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.25 8 9.75l3.5-3.5" /></svg>
                        <span class="kb-status">
                          <Transition name="kb-step" type="transition" mode="out-in">
                            <span v-if="stage > i + 1" key="done">{{ chat.results[i] }}</span>
                            <span v-else key="running" class="kb-running" :style="{ '--spread': `${props.t.mcpRunning.length * 2}px` }">{{ props.t.mcpRunning }}</span>
                          </Transition>
                        </span>
                      </button>
                      <div v-if="open === i" class="kb-json"><div class="kb-json-body"><span class="kb-json-line">{</span><span v-for="(value, key, n) in tool.args" :key="key" class="kb-json-line kb-json-arg"><span class="kb-json-key">"{{ key }}"</span>: <span :class="typeof value === 'number' ? 'kb-json-num' : 'kb-json-str'">{{ JSON.stringify(value) }}</span>{{ n < Object.keys(tool.args).length - 1 ? "," : "" }}</span><span class="kb-json-line">}</span></div></div>
                    </div>
                  </template>
                </div>
                <p v-if="stage >= 4" class="kb-reply kb-stream">
                  <template v-for="part in reply" :key="part.n"><code v-if="part.code" class="kb-word kb-code" :style="{ '--w': part.n }">{{ part.text }}</code><span v-else class="kb-word" :style="{ '--w': part.n }">{{ part.text }}</span>{{ " " }}</template>
                </p>
                <div v-if="stage >= 5" class="kb-outcome">
                  <svg class="kb-outcome-icon" viewBox="0 0 16 16" aria-hidden="true"><path v-if="chat.undo" d="M8 1.75 2.75 3.9v3.6c0 3.2 2.2 5.6 5.25 6.75 3.05-1.15 5.25-3.55 5.25-6.75V3.9L8 1.75Z" /><path v-if="chat.undo" d="m5.9 8.1 1.5 1.5 2.8-3.1" /><path v-if="!chat.undo" d="M1.75 8S4 3.5 8 3.5 14.25 8 14.25 8 12 12.5 8 12.5 1.75 8 1.75 8Z" /><circle v-if="!chat.undo" cx="8" cy="8" r="1.75" /></svg>
                  <span class="kb-outcome-text">{{ chat.outcome }}</span>
                  <span v-if="chat.undo" class="kb-undo" aria-hidden="true">{{ props.t.mcpUndo }}</span>
                </div>
              </div>
            </div>
          </Transition>
        </div>
      </div>
      <div class="kb-composer" aria-hidden="true">
        <span class="kb-field">{{ props.t.mcpAsk.replace("{agent}", AGENTS[at].name) }}</span>
        <span class="kb-server"><b>capd</b>{{ chat.scope }}</span>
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
  width: min(100%, 476px);
  border-radius: 24px;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--kb-line);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 400;
  line-height: 1.25rem;
}

.kb-view {
  position: relative;
  height: 452px;
  overflow: hidden;
  border-radius: 24px 24px 0 0;
  mask-image: linear-gradient(to bottom, transparent 6px, #000 40px);
}

.kb-thread {
  position: absolute;
  inset: auto 0 0;
  padding: 20px;
  will-change: transform;
}

.kb-old {
  transition: opacity 320ms var(--ease-out);
}

.kb-old[data-gone] {
  opacity: 0;
}

.kb-turns {
  display: grid;
  gap: 18px;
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

.kb-ran {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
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
  justify-self: stretch;
  border-radius: 12px;
  box-shadow: inset 0 0 0 1px var(--kb-line);
}

.kb-call + .kb-call {
  box-shadow: inset 0 1px 0 var(--edge);
}

.kb-call-row {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto 14px;
  align-items: center;
  gap: 2px 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: 12px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.kb-call-row:disabled {
  cursor: default;
}

.kb-call-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.kb-call-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.kb-tool {
  flex: none;
  font-weight: 500;
  color: var(--text);
}

.kb-chip {
  display: inline-flex;
  flex: none;
  gap: 5px;
  padding: 1px 6px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px var(--edge);
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--text-secondary);
  white-space: nowrap;
}

.kb-chip-key {
  color: var(--text-faint);
}

.kb-ms {
  min-width: 46px;
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--text-faint);
  text-align: end;
  white-space: nowrap;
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
  display: grid;
  grid-column: 2 / -1;
  min-width: 0;
  font-size: 0.8125rem;
  line-height: 1.125rem;
  color: var(--text-secondary);
}

.kb-status > span {
  justify-self: start;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-json {
  box-shadow: inset 0 1px 0 var(--edge);
  overflow: hidden;
}

.kb-json-body {
  display: block;
  padding: 10px 12px 12px 36px;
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

.kb-outcome {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  justify-self: stretch;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 12px;
  box-shadow: inset 0 0 0 1px var(--kb-line);
  color: var(--text-secondary);
}

.kb-outcome-icon {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.kb-outcome-text {
  color: var(--text);
}

.kb-undo {
  padding: 2px 8px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px var(--edge-strong);
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text);
}

.kb-composer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 32px;
  align-items: center;
  gap: 10px 12px;
  padding: 14px 12px 12px 20px;
  box-shadow: inset 0 1px 0 var(--kb-line);
}

.kb-field {
  grid-column: 1 / -1;
  font-size: 0.9375rem;
  line-height: 1.375rem;
  color: var(--text-faint);
}

.kb-server {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 0.8125rem;
  color: var(--text-faint);
  white-space: nowrap;
}

.kb-server b {
  padding: 1px 7px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px var(--edge);
  font-weight: 500;
  color: var(--text-secondary);
}

.kb-send {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 12px;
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
  .kb-outcome,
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

.mcp-copy .mc-win {
  width: 100%;
}

.mc-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
}

.mc-tab-icon {
  display: grid;
  opacity: 0.5;
  transition: opacity 200ms var(--ease-out);
}

.mc-tab[aria-selected="true"] .mc-tab-icon {
  opacity: 1;
}

.mc-tab-icon :deep(svg) {
  width: 14px;
  height: 14px;
}

.mc-snippets {
  display: grid;
  align-items: start;
  overflow: hidden;
  transition: height 320ms var(--ease-out);
}

.mc-snippet {
  grid-area: 1 / 1;
  min-width: 0;
  opacity: 0;
  visibility: hidden;
  filter: blur(4px);
  transition:
    opacity 220ms var(--ease-out),
    filter 220ms var(--ease-out),
    visibility 0s 220ms;
}

.mc-snippet.mc-shown {
  opacity: 1;
  visibility: visible;
  filter: none;
  transition:
    opacity 220ms var(--ease-out),
    filter 220ms var(--ease-out);
}

.mc-file {
  display: block;
  padding: 14px 22px 0;
  font-size: 0.75rem;
  color: var(--text-faint);
}

.mc-file + .code {
  padding-top: 6px;
}

.mc-code-line {
  display: block;
}

@media (min-width: 761px) and (max-width: 1140px) {
  .mc-tab-name {
    display: none;
  }
}

@media (max-width: 640px) {
  .kb-view {
    height: 492px;
  }

  .kb-thread {
    padding: 16px;
  }

  .kb-chip {
    display: none;
  }

  .kb-composer {
    padding-inline: 16px 12px;
  }

  .kb-bubble {
    max-width: min(88%, 270px);
  }

  .mc-tab-name {
    display: none;
  }
}
</style>

<style>
#homev2 .mc-win .code-head {
  gap: 8px;
  height: 44px;
  padding-inline: 7px;
}

#homev2 .mc-win .seg {
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  gap: 2px;
  padding: 0;
  border-radius: 7px;
  background: none;
}

#homev2 .mc-win .seg-pill {
  top: 0;
  bottom: 0;
  left: 0;
  width: var(--pill-w);
  border-radius: 7px;
  translate: var(--pill-x) 0;
  transition:
    translate 260ms var(--ease-out),
    width 260ms var(--ease-out);
}

#homev2 .mc-win .seg-opt {
  height: 30px;
  border-radius: 7px;
  padding-inline: 10px 12px;
}

#homev2 .mc-win .mc-copy {
  justify-content: center;
  width: 30px;
  padding: 0;
  border-radius: 7px;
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

@media (prefers-reduced-motion: reduce) {
  #homev2 .mc-win .seg-pill {
    transition: none;
  }
}

@media (max-width: 640px), (min-width: 761px) and (max-width: 1140px) {
  #homev2 .mc-win .seg-opt {
    padding-inline: 8px;
  }
}
</style>
