<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import HomeLayers from "./HomeLayers.vue";

const props = defineProps({
  t: { type: Object, default: () => ({}) },
  lp: { type: String, default: "" },
});

const LAYERS = [
  ["HashWX", "A form of GPU-resistant proof of work that runs in the browser to prevent bots from scaling up."],
  ["Instrumentation", "Complex JavaScript programs that evaluate the browser and its environment."],
  ["Behavior", "Scores complex pointer and mouse movements in a privacy-preserving way."],
];

const t = computed(() => ({
  layersBody:
    "Cap evaluates every browser based on hundreds of rules, in milliseconds, and prevents them from scaling up with GPU-resistant proof of work.",
  layerList: LAYERS,
  agentsTitle: "Catches the browsers bots drive",
  agentsBody:
    "Most abuse now comes from automated browsers, not curl. Cap tests for Playwright, Puppeteer, Camoufox and stealth plugins, scores pointer movement and more.",
  agentsResultLabel: "What your server gets back from a bot",
  agentsVerdictBlocked: "Blocked",
  agentsVerdictFlagged: "Let in with flags",
  agentsVerdictPassed: "Let in",
  agentsVerdictChecks: "{n} of {total} checks detected it",
  agentsMoreChecks: "{n} more checks",
  agentsSettingsLabel: "Defaults",
  agentsSignedLabel: "Let in agents that sign their requests",
  agentsMoreAgents: "and {n} more",
  agentsSingleChecks: "Single checks",
  agentsCheckColumn: "Check",
  agentsActionColumn: "Action",
  agentsGroupLabel: "AI agents",
  agentsAutomationHelp: "Headless and remote-controlled browsers, like Puppeteer, Playwright or Selenium.",
  agentsAutomationNote: "This also stops your own test scripts.",
  agentsScriptedHelp: "Clicks and key presses that a script sent instead of a person.",
  agentsBehaviorHelp: "Mouse paths and typing rhythm that don't look like a person.",
  agentsAgentsHelp: "Browsers that ChatGPT, Claude, Comet and similar tools drive for someone.",
  checkBlocked: "Blocked",
  checkDetected: "Detected",
  checkNotDetected: "Not detected",
  checkVerified: "Verified",
  ...props.t,
}));

const checkList = [
  { id: "webdriver_true", name: "WebDriver flag is set", icon: ["M12 8V4H8", "M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z", "M2 14h2", "M20 14h2", "M15 13v2", "M9 13v2"], hl: ['"webdriver_true"'] },
  { id: "headless_token", name: "Headless Chrome", icon: ["M9 10h.01", "M15 10h.01", "M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"], hl: ['"headless_token"'] },
  { id: "interaction_synthetic_clicks", name: "Clicks sent by a script", icon: ["M14 4.1 12 6", "m5.1 8-2.9-.8", "m6 12-1.9 2", "M7.2 2.2 8 5.1", "M9.037 9.69a.498.498 0 0 1 .653-.653l11 4.5a.5.5 0 0 1-.074.949l-4.349 1.041a1 1 0 0 0-.74.739l-1.04 4.35a.5.5 0 0 1-.95.074z"], hl: ['"interaction_synthetic_clicks"', '"instr_automated_interaction"'] },
  { id: "behavior", name: "Robotic mouse and typing", icon: ["M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"], hl: ['"automated"', '"behavior_automated"', '"bh_straight_path"'] },
  { id: "agent", name: "AI agent", icon: ["M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z", "M20 3v4", "M22 5h-4", "M4 17v2", "M5 18H3"], hl: ['"agent:claude-in-chrome"', '"agent:chatgpt-agent"', '"claude-in-chrome"', '"chatgpt-agent"', '"behavior_agent"'] },
  { id: "signed", name: "Web Bot Auth signature", icon: ["M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z", "m9 12 2 2 4-4"], hl: ['"verified"'] },
  { id: "webdriver_stripped", name: "WebDriver flag was deleted", icon: ["m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21", "M22 21H7", "m5 11 9 9"] },
  { id: "chrome_object_missing", name: "window.chrome is missing", icon: ["M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"] },
  { id: "geometry_quantized", name: "Text measures in whole pixels", icon: ["M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z", "m14.5 12.5 2-2", "m11.5 9.5 2-2", "m8.5 6.5 2-2", "m17.5 15.5 2-2"] },
  { id: "juggler_package", name: "Playwright's Firefox build", icon: ["M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z", "M12 22V12", "m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7", "m7.5 4.27 9 5.15"] },
  { id: "gecko_contradiction", name: "Firefox with Chrome-only APIs", icon: ["M16 3h5v5", "M8 3H3v5", "M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3", "m15 9 6-6"] },
  { id: "window_exceeds_screen", name: "Window taller than the screen", icon: ["M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z", "M10 4v4", "M2 8h20", "M6 4v4"] },
  { id: "viewport_override", name: "Viewport matches the screen", icon: ["M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z", "M12 18h.01"] },
  { id: "worker_mismatch", name: "Worker sees a different browser", icon: ["M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z", "M10 9h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z", "M15 2v2", "M15 20v2", "M2 15h2", "M2 9h2", "M20 15h2", "M20 9h2", "M9 2v2", "M9 20v2"] },
];

const sigCheck = "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm2.97 4.47a.75.75 0 0 1 0 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-1.5-1.5a.75.75 0 1 1 1.06-1.06l.97.97 2.97-2.97a.75.75 0 0 1 1.06 0Z";
const sigIcons = {
  passed: sigCheck,
  verified: sigCheck,
  flagged: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 3a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0v-3A.75.75 0 0 1 8 4.5Zm0 7.25a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z",
  blocked: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM5.97 5.97a.75.75 0 0 1 1.06 0L8 6.94l.97-.97a.75.75 0 1 1 1.06 1.06L9.06 8l.97.97a.75.75 0 1 1-1.06 1.06L8 9.06l-.97.97a.75.75 0 0 1-1.06-1.06L6.94 8l-.97-.97a.75.75 0 0 1 0-1.06Z",
};


const protRows = computed(() => [
  { id: "automation", label: "Automation tools", help: t.value.agentsAutomationHelp, note: t.value.agentsAutomationNote, options: [["report", "Flag"], ["block", "Block"]] },
  { id: "scripted", label: "Scripted clicks", help: t.value.agentsScriptedHelp, options: [["off", "Allow"], ["report", "Flag"], ["block", "Block"]] },
  { id: "behavior", label: "Robotic movement", help: t.value.agentsBehaviorHelp, options: [["off", "Allow"], ["report", "Flag"], ["block", "Block"]] },
  { id: "agents", label: "AI agents", help: t.value.agentsAgentsHelp, options: [["off", "Flag"], ["identified", "Block known"], ["all", "Block all"]] },
]);
const dangerValues = ["block", "identified", "all"];
const prot = ref({ automation: "block", scripted: "report", behavior: "off", agents: "identified", signed: false });

const sideAgents = [
  { id: "claude-in-chrome", name: "Claude (Claude in Chrome)", icon: "/agents/claude.svg" },
  { id: "claude-agent", name: "Claude (hosted browser)", icon: "/agents/claude.svg" },
  { id: "claude-desktop", name: "Claude (desktop app browser)" },
  { id: "chatgpt-agent", name: "ChatGPT (agent)", icon: "/agents/openai.svg", mono: true, signed: true },
  { id: "codex", name: "ChatGPT (Codex)", icon: "/agents/codex.svg", mono: true },
  { id: "chatgpt-user", name: "ChatGPT (browser fetch)", icon: "/agents/openai.svg", mono: true },
  { id: "perplexity-comet", name: "Perplexity (Comet)", icon: "/agents/perplexity.svg" },
  { id: "gemini-in-chrome", name: "Google (Gemini in Chrome)", icon: "/agents/gemini.svg" },
  { id: "manus", name: "Manus (agent)", icon: "/agents/manus.svg", mono: true, signed: true },
];
const sideEvents = [
  ["18:10:08", "Allowed", "Solved and verified", "United States", "AT&T Internet"],
  ["18:10:08", "Blocked", "Matched a rule", "Japan", "Amazon.com"],
  ["18:10:08", "Blocked", "Matched a rule", "United States", "Amazon.com"],
  ["18:10:08", "Allowed", "Solved", "United States", "Verizon Business"],
  ["18:10:08", "Allowed", "Solved and verified", "Germany", "Vodafone GmbH"],
  ["18:10:08", "Allowed", "Solved and verified", "United Kingdom", "British Telecommunications"],
  ["18:10:07", "Allowed", "Solved and verified", "Germany", "Vodafone GmbH"],
  ["18:10:07", "Allowed", "Solved and verified", "Australia", "TPG Telecom"],
];
const sideNetworks = [
  ["203.0.113.0/24", "IP range", "In 24d"],
  ["198.51.100.7", "IP address", "Never"],
  ["192.0.2.144", "IP address", "Never"],
  ["North Korea", "Country", "Never"],
];
const sideRules = [
  ["Block HeadlessChrome", "Before the puzzle", "Block", "danger"],
  ["Harder puzzles for datacenter networks", "Before the puzzle", "Harder puzzle \u00d73", "info"],
  ["Flag risky interaction scores", "After the solve", "Flag", "warn"],
  ["Allow the office network", "Before the puzzle", "Allow", "ok"],
];
const agentActionOptions = [["default", "Default"], ["allow", "Allow"], ["report", "Flag"], ["block", "Block"]];

const bots = [
  { id: "headless", name: "Headless Chrome" },
  { id: "claude-in-chrome", name: "Claude in Chrome" },
  { id: "chatgpt-agent", name: "ChatGPT agent" },
];
const botIndex = ref(0);

const agentResult = computed(() => {
  const o = prot.value;
  const bot = bots[botIndex.value].id;
  const states = {};
  const done = (json) => ({ json, states });
  if (bot === "headless") {
    const riskFlags = [];
    states.webdriver_true = "flagged";
    states.headless_token = "flagged";
    if (o.automation === "block") {
      states.webdriver_true = "blocked";
      states.headless_token = "blocked";
      return done({ success: false, reason: "instr_automated_browser", blockedBy: ["webdriver_true", "headless_token"] });
    }
    riskFlags.push("webdriver_true", "headless_token");
    if (o.scripted !== "off") states.interaction_synthetic_clicks = "flagged";
    if (o.scripted === "block") {
      states.interaction_synthetic_clicks = "blocked";
      return done({ success: false, reason: "instr_automated_interaction", blockedBy: ["interaction_synthetic_clicks"] });
    }
    if (o.scripted === "report") riskFlags.push("interaction_synthetic_clicks");
    if (o.behavior !== "off") states.behavior = "flagged";
    if (o.behavior === "block") {
      states.behavior = "blocked";
      return done({ success: false, reason: "behavior_automated", behavior: { score: 0.96, verdict: "automated" } });
    }
    if (o.behavior === "report") riskFlags.push("bh_straight_path");
    return done({ success: true, riskFlags });
  }
  const verified = bot === "chatgpt-agent";
  if (verified) states.signed = "verified";
  states.agent = "flagged";
  const action = o.agents === "off" ? "report" : "block";
  if (action === "block" && !(o.signed && verified)) {
    states.agent = "blocked";
    return done({ success: false, reason: "behavior_agent", behavior: { verdict: "agent", agent: { name: bot, confidence: "high", verified } } });
  }
  return done({ success: true, riskFlags: [`agent:${bot}`] });
});

const checkState = (id) => agentResult.value.states[id] ?? "passed";
const stateLabels = computed(() => ({
  blocked: t.value.checkBlocked,
  flagged: t.value.checkDetected,
  passed: t.value.checkNotDetected,
  verified: t.value.checkVerified,
}));

const TRACED = 6;
const CATALOG = 53;
const sigIndex = ref(-1);
const pickBot = (i) => {
  botIndex.value = i;
  sigIndex.value = -1;
};

const SCAN_NONE = TRACED + 1;
const scan = ref(SCAN_NONE);
const run = ref(0);
const shownResult = shallowRef(agentResult.value);
let scanFrame = 0;
let scannedBot = 0;
watch(
  () => JSON.stringify([botIndex.value, agentResult.value]),
  () => {
    cancelAnimationFrame(scanFrame);
    const pace = scannedBot === botIndex.value ? 40 : 70;
    scannedBot = botIndex.value;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scan.value = SCAN_NONE;
      shownResult.value = agentResult.value;
      return;
    }
    const started = performance.now();
    scan.value = 0;
    const step = (now) => {
      scan.value = Math.min(SCAN_NONE, Math.floor((now - started) / pace));
      if (scan.value < SCAN_NONE) {
        scanFrame = requestAnimationFrame(step);
        return;
      }
      run.value += 1;
      shownResult.value = agentResult.value;
    };
    scanFrame = requestAnimationFrame(step);
  },
);
const consoleEl = ref(null);
const stageEl = ref(null);
const armed = ref(false);
const shown = ref(false);
let stageObserver;
const pills = ref({});
let pillObserver;
const measurePills = () => {
  const next = {};
  for (const seg of consoleEl.value?.querySelectorAll(".ag-seg") ?? []) {
    const on = seg.querySelector('[aria-checked="true"], [aria-selected="true"]');
    if (on) next[seg.dataset.seg] = { "--x": `${on.offsetLeft}px`, "--w": `${on.offsetWidth}px` };
  }
  pills.value = next;
};
watch([prot, botIndex], () => nextTick(measurePills), { deep: true });
onMounted(() => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    armed.value = true;
    stageObserver = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        shown.value = true;
        stageObserver.disconnect();
      },
      { threshold: 0.3 },
    );
    stageObserver.observe(stageEl.value);
  }
  measurePills();
  pillObserver = new ResizeObserver(measurePills);
  pillObserver.observe(consoleEl.value);
  document.fonts?.ready.then(measurePills);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(scanFrame);
  pillObserver?.disconnect();
  stageObserver?.disconnect();
});
const tileState = (id, i) => (i < scan.value ? checkState(id) : "passed");

const resultLines = computed(() => {
  const hl = new Set(checkList[sigIndex.value]?.hl ?? []);
  const tok = (t, c) => ({ t, c, sel: hl.has(t) });
  const out = [];
  const push = (path, toks) => out.push({ key: `${run.value}|${path}`, toks });
  const walk = (value, depth, head, last, path) => {
    const pad = tok(" ".repeat(depth * 2), "j-p");
    const tail = last ? [] : [tok(",", "j-p")];
    if (value && typeof value === "object") {
      const list = Array.isArray(value);
      const entries = list ? value.map((v) => [null, v]) : Object.entries(value);
      const [open, close] = list ? ["[", "]"] : ["{", "}"];
      if (!list && depth > 1 && entries.every(([, v]) => v === null || typeof v !== "object")) {
        push(path, [
          pad,
          ...head,
          tok("{ ", "j-p"),
          ...entries.flatMap(([k, v], i) => [
            tok(`"${k}"`, "j-k"),
            tok(": ", "j-p"),
            tok(typeof v === "string" ? `"${v}"` : String(v), typeof v === "string" ? "j-s" : typeof v === "number" ? "j-n" : v ? "j-true" : "j-b"),
            tok(i === entries.length - 1 ? " }" : ", ", "j-p"),
          ]),
          ...tail,
        ]);
        return;
      }
      if (!entries.length) {
        push(path, [pad, ...head, tok(`${open}${close}`, "j-p"), ...tail]);
        return;
      }
      push(path, [pad, ...head, tok(open, "j-p")]);
      entries.forEach(([k, v], i) =>
        walk(v, depth + 1, k === null ? [] : [tok(`"${k}"`, "j-k"), tok(": ", "j-p")], i === entries.length - 1, `${path}/${k ?? i}`),
      );
      push(`${path}/end`, [pad, tok(close, "j-p"), ...tail]);
      return;
    }
    const c = typeof value === "string" ? "j-s" : typeof value === "number" ? "j-n" : value ? "j-true" : "j-b";
    push(path, [pad, ...head, tok(typeof value === "string" ? `"${value}"` : String(value), c), ...tail]);
  };
  walk(shownResult.value.json, 0, [], true, "");
  return out;
});

const verdict = computed(() => {
  const { json, states } = shownResult.value;
  const tone = !json.success ? "blocked" : json.riskFlags.length ? "flagged" : "passed";
  const s = t.value;
  return {
    tone,
    title: { blocked: s.agentsVerdictBlocked, flagged: s.agentsVerdictFlagged, passed: s.agentsVerdictPassed }[tone],
    detail: s.agentsVerdictChecks
      .replace("{n}", Object.values(states).filter((v) => v === "flagged" || v === "blocked").length)
      .replace("{total}", checkList.length),
  };
});
</script>

<template>
<section id="agents" class="band notched">
  <div class="wrap">
    <div class="frame section">
      <div class="ag-head">
        <p class="gpur-header">{{ t.layersBody }}</p>
      </div>
      <HomeLayers :items="t.layerList" />

      <div ref="stageEl" class="ag-stage">
      <div
        ref="consoleEl"
        class="ag-console"
        :class="{ steep: armed && !shown }"
      >
        <div class="ag-col ag-col-side ag-col-left" inert aria-hidden="true">
          <div class="ag-card">
            <p class="ag-card-head">Events</p>
            <div class="ag-card-body">
              <div class="ag-th ag-ev"><span>Time</span><span>Decision</span><span>Location</span></div>
              <div v-for="(e, i) in sideEvents" :key="i" class="ag-ev ag-ev-row">
                <span class="ag-ev-time">{{ e[0] }}</span>
                <span class="ag-two"><span :class="{ danger: e[1] === 'Blocked' }">{{ e[1] }}</span><span>{{ e[2] }}</span></span>
                <span class="ag-two"><span>{{ e[3] }}</span><span>{{ e[4] }}</span></span>
              </div>
            </div>
          </div>
        </div>

        <div class="ag-col ag-col-main ag-col-settings">
          <div class="ag-card" role="group" aria-labelledby="ag-defaults">
            <p id="ag-defaults" class="ag-card-head">{{ t.agentsSettingsLabel }}</p>
            <div class="ag-card-body ag-sets">
              <div v-for="row in protRows" :key="row.id" class="ag-set">
                <div class="ag-set-text">
                  <p :id="`prot-${row.id}`" class="ag-set-label">{{ row.label }}</p>
                  <p class="ag-set-help">{{ row.help }}</p>
                </div>
                <div class="ag-set-ctl">
                  <div
                    class="ag-seg"
                    role="radiogroup"
                    :aria-labelledby="`prot-${row.id}`"
                    :data-seg="row.id"
                  >
                    <span v-if="pills[row.id]" class="ag-seg-pill" :style="pills[row.id]" aria-hidden="true"></span>
                    <button
                      v-for="[v, l] in row.options"
                      :key="v"
                      type="button"
                      role="radio"
                      class="ag-seg-opt"
                      :class="{ danger: prot[row.id] === v && dangerValues.includes(v) }"
                      :aria-checked="prot[row.id] === v"
                      @click="prot[row.id] = v"
                    >{{ l }}</button>
                  </div>
                </div>
                <p v-if="row.note" class="ag-set-below ag-set-note" :class="{ on: prot[row.id] === 'block' }" :aria-hidden="prot[row.id] !== 'block'">{{ row.note }}</p>
                <label v-if="row.id === 'agents'" class="ag-set-below ag-signed">
                  <input v-model="prot.signed" type="checkbox" />
                  <span class="ag-check-box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m4 8.5 2.5 2.5L12 5.5" /></svg></span>
                  {{ t.agentsSignedLabel }}
                </label>
              </div>
            </div>
          </div>

          <div class="ag-card" inert aria-hidden="true">
            <p class="ag-card-head">Rules</p>
            <div class="ag-card-body">
              <div v-for="r in sideRules" :key="r[0]" class="ag-rule">
                <span class="ag-two"><span>{{ r[0] }}</span><span>{{ r[1] }}</span></span>
                <span class="ag-tag" :class="r[3]">{{ r[2] }}</span>
                <span class="ag-switch"></span>
              </div>
            </div>
          </div>
        </div>

        <div class="ag-col ag-col-main">
          <div class="ag-card ag-out" role="group" aria-labelledby="ag-result">
          <p id="ag-result" class="ag-card-head">{{ t.agentsResultLabel }}</p>
          <div class="ag-card-body">
          <div class="ag-tabs">
            <div class="ag-seg" role="tablist" data-seg="bots" :style="{ '--n': bots.length }">
              <span v-if="pills.bots" class="ag-seg-pill" :style="pills.bots" aria-hidden="true"></span>
              <button
                v-for="(b, i) in bots"
                :key="b.id"
                type="button"
                role="tab"
                class="ag-seg-opt"
                :aria-selected="i === botIndex"
                @click="pickBot(i)"
              >{{ b.name }}</button>
            </div>
          </div>
          <ol class="ag-trace" @pointerleave="sigIndex = -1">
            <li
              v-for="(c, i) in checkList.slice(0, TRACED)"
              :key="c.id"
              class="ag-line ag-row"
              :class="[tileState(c.id, i), { probe: i === scan, pending: i >= scan }]"
              @pointerenter="sigIndex = i"
            >
              <svg class="ag-row-icon" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in c.icon" :key="d" :d="d" /></svg>
              <span class="ag-line-name">{{ c.name }}</span>
              <span :key="tileState(c.id, i)" class="ag-row-state">
                {{ stateLabels[tileState(c.id, i)] }}
                <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="sigIcons[tileState(c.id, i)]" /></svg>
              </span>
            </li>
            <li class="ag-line ag-row passed" :class="{ probe: scan === TRACED, pending: scan <= TRACED }">
              <svg class="ag-row-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
              <span class="ag-line-name">{{ t.agentsMoreChecks.replace("{n}", checkList.length - TRACED) }}</span>
              <span class="ag-row-state">
                {{ stateLabels.passed }}
                <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="sigIcons.passed" /></svg>
              </span>
            </li>
          </ol>
          <div class="ag-screen" :class="{ resolved: run > 0, scanning: scan < SCAN_NONE }">
            <div :key="run" class="ag-verdict" :class="verdict.tone" role="status">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="sigIcons[verdict.tone]" /></svg>
              <span class="ag-verdict-title">{{ verdict.title }}</span>
              <span class="ag-verdict-detail">{{ verdict.detail }}</span>
            </div>
            <pre class="ag-json" aria-live="polite"><code><span v-for="(line, li) in resultLines" :key="line.key" class="ag-j-line" :style="{ '--i': li }"><span v-for="(tk, ti) in line.toks" :key="ti" :class="[tk.c, { 'ag-j-sel': tk.sel }]">{{ tk.t }}</span></span></code></pre>
          </div>
          </div>
          </div>
        </div>
        <div class="ag-col ag-col-side ag-col-right" inert aria-hidden="true">
          <div class="ag-card">
            <p class="ag-card-head">{{ t.agentsSingleChecks }}</p>
            <div class="ag-card-body">
              <div class="ag-th"><span>{{ t.agentsCheckColumn }}</span><span>{{ t.agentsActionColumn }}</span></div>
              <div class="ag-group">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
                {{ t.agentsGroupLabel }}
                <span>{{ CATALOG }}</span>
              </div>
              <div v-for="a in sideAgents" :key="a.id" class="ag-agent-row">
                <img v-if="a.icon" :src="a.icon" alt="" width="16" height="16" :class="{ mono: a.mono }" loading="lazy" />
                <svg v-else class="ag-agent-bot" viewBox="0 0 24 24" aria-hidden="true"><path v-for="d in checkList[0].icon" :key="d" :d="d" /></svg>
                <span class="ag-agent-name">{{ a.name }}</span>
                <svg v-if="a.signed" class="ag-agent-signed" viewBox="0 0 24 24" role="img" aria-label="Signs requests"><path class="b" d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" /><path class="c" d="m9 12 2 2 4-4" /></svg>
                <span class="ag-agent-select">
                  <select tabindex="-1">
                    <option v-for="[v, l] in agentActionOptions" :key="v" :value="v">{{ l }}</option>
                  </select>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
                </span>
              </div>
              <p class="ag-more">{{ t.agentsMoreAgents.replace("{n}", CATALOG - sideAgents.length) }}</p>
            </div>
          </div>
          <div class="ag-card">
            <p class="ag-card-head">Blocked networks</p>
            <div class="ag-card-body">
              <div class="ag-th ag-net"><span>Blocked</span><span>Type</span><span>Expires</span></div>
              <div v-for="n in sideNetworks" :key="n[0]" class="ag-net ag-net-row">
                <span :class="{ 'ag-mono': n[1] !== 'Country' }">{{ n[0] }}</span>
                <span><span class="ag-tag">{{ n[1] }}</span></span>
                <span>{{ n[2] }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="ag-blur" aria-hidden="true"><i v-for="n in 4" :key="n" /></div>
      </div>
    </div>
  </div>
</section>
</template>

<style>
#homev2 .ag-head {
  display: grid;
  justify-items: start;
}
#homev2 .ag-head h2 {
  font-size: clamp(1.75rem, 1.2rem + 1.4vw, 2.375rem);
  line-height: 1.02;
  letter-spacing: -0.035em;
}
#homev2 .ag-head p {
  max-width: 33em;
  margin-top: 20px;
  font-size: 1.1875rem;
  line-height: 1.5;
  color: var(--text-secondary);
}
#homev2 .ag-head p.gpur-header {
  text-align: center;
  margin: 0px auto;
  margin-top: -40px;
  margin-bottom: -20px;
  max-width: 37em;
  font-size: 24px;
  font-weight: 400;
  color: var(--text);
  line-height: 1.3;
  text-wrap: balance;
}
#homev2 .ag-link {
  position: relative;
  z-index: 1;
  display: inline-block;
  margin-top: 28px;
}
#homev2 #agents {
  overflow-x: clip;
}
#homev2 #agents .section {
  padding-bottom: 0;
}
#homev2 .ag-head {
  position: relative;
  z-index: 1;
}
#homev2 .ag-stage {
  --lift: 300px;
  --side: 340px;
  height: calc(620px + var(--lift));
  margin: calc(var(--lift) * -1 - 40px) calc(50% - 50vw) 0;
  padding: var(--lift) calc(50vw - 50%) 0;
  position: relative;
  overflow: hidden;
  perspective: 1900px;
  perspective-origin: 50% calc(var(--lift) + 180px);
  mask-image: linear-gradient(#000 calc(100% - 120px), transparent);
  pointer-events: none;
}
#homev2 .ag-blur {
  position: absolute;
  inset: auto 0 0;
  height: 200px;
}
#homev2 .ag-blur i {
  position: absolute;
  inset: 0;
}
#homev2 .ag-blur i:nth-child(1) {
  backdrop-filter: blur(1px);
  mask-image: linear-gradient(transparent, #000 25%, #000 50%, transparent 75%);
}
#homev2 .ag-blur i:nth-child(2) {
  backdrop-filter: blur(2px);
  mask-image: linear-gradient(transparent 25%, #000 50%, #000 75%, transparent);
}
#homev2 .ag-blur i:nth-child(3) {
  backdrop-filter: blur(4px);
  mask-image: linear-gradient(transparent 50%, #000 75%);
}
#homev2 .ag-blur i:nth-child(4) {
  backdrop-filter: blur(8px);
  mask-image: linear-gradient(transparent 75%, #000);
}
#homev2 .ag-console {
  --row: 44px;
  --pad: 20px;
  --tilt: 24deg;
  transform-origin: 50% 560px;
  transform: rotateX(var(--tilt)) rotateZ(-1deg);
  transition: transform 900ms var(--ease-out);
  display: grid;
  grid-template-columns: var(--side) minmax(0, 11fr) minmax(0, 9fr) var(--side);
  gap: 24px;
  margin-inline: calc((var(--side) + 24px) * -1);
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  font-weight: 400;
  font-size: 0.8125rem;
  line-height: 18px;
  color: var(--text);
}
#homev2 .ag-console.steep {
  --tilt: 29deg;
}
#homev2 .ag-col-main {
  pointer-events: auto;
}
#homev2 .ag-col-left {
  margin-top: 56px;
}
#homev2 .ag-col-right {
  margin-top: 40px;
}
#homev2 .ag-two {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
#homev2 .ag-two span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#homev2 .ag-two span + span {
  font-size: 0.75rem;
  color: var(--text-secondary);
}
#homev2 .ag-two .danger {
  color: var(--danger);
}
#homev2 .ag-ev,
#homev2 .ag-net {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  gap: 12px;
}
#homev2 .ag-net {
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 52px;
}
#homev2 .ag-ev-row,
#homev2 .ag-net-row,
#homev2 .ag-rule {
  height: 56px;
  padding-inline: var(--pad);
  box-shadow: inset 0 1px 0 var(--edge);
}
#homev2 .ag-ev-time,
#homev2 .ag-net-row span:last-child {
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
#homev2 .ag-mono {
  font-family: var(--font-code);
  font-size: 0.75rem;
}
#homev2 .ag-rule {
  display: flex;
  align-items: center;
  gap: 12px;
}
#homev2 .ag-rule .ag-two {
  flex: 1;
}
#homev2 .ag-tag {
  --tone: var(--text-secondary);
  flex: none;
  padding: 1px 6px;
  border-radius: 6px;
  background: color-mix(in oklab, var(--tone) 14%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tone) 28%, transparent);
  font-size: 0.75rem;
  color: var(--tone);
  white-space: nowrap;
}
#homev2 .ag-tag.danger {
  --tone: var(--danger);
}
#homev2 .ag-tag.warn {
  --tone: #fab387;
}
#homev2 .ag-tag.ok {
  --tone: var(--success);
}
#homev2 .ag-tag.info {
  --tone: var(--accent);
}
#homev2 .ag-switch {
  position: relative;
  flex: none;
  width: 28px;
  height: 16px;
  border-radius: 8px;
  background: var(--text);
}
#homev2 .ag-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  right: 2px;
  width: 12px;
  height: 12px;
  border-radius: 6px;
  background: var(--ground);
}
#homev2 .ag-col {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
}
#homev2 .ag-card {
  display: flex;
  flex-direction: column;
  padding: 4px;
  border-radius: 14px;
  background: var(--panel);
  box-shadow: 0 0 0 1px var(--edge);
}
#homev2 .ag-out {
  flex: 1;
}
#homev2 .ag-card-head {
  padding: 10px 16px 12px;
  font-weight: 600;
}
#homev2 .ag-card-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
  border-radius: 10px;
  background: var(--ground);
}
#homev2 .ag-sets {
  padding-inline: var(--pad);
}
#homev2 .ag-set {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 24px;
  padding-block: 20px;
}
#homev2 .ag-set + .ag-set {
  box-shadow: 0 -1px 0 var(--edge);
}
#homev2 .ag-set-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 20rem;
}
#homev2 .ag-set-below {
  grid-column: 1 / -1;
  justify-self: end;
}
#homev2 .ag-set-label {
  font-weight: 500;
}
#homev2 .ag-set-help {
  color: var(--text-secondary);
}
#homev2 .ag-set-ctl {
  display: flex;
  justify-content: flex-end;
  min-width: 0;
}
#homev2 .ag-set-note {
  color: #fab387;
  opacity: 0;
  transition: opacity 160ms var(--ease-out);
}
#homev2 .ag-set-note.on {
  opacity: 1;
}
#homev2 .ag-seg {
  position: relative;
  display: inline-flex;
  flex: none;
  padding: 2px;
  border-radius: 10px;
  background: #cdd6f40f;
}
#homev2 .ag-seg-pill {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  width: var(--w);
  border-radius: 8px;
  background: #cdd6f41f;
  box-shadow: inset 0 0 0 1px #ffffff12;
  translate: var(--x) 0;
  transition:
    translate 150ms ease-out,
    width 150ms ease-out;
}
#homev2 .ag-seg-opt {
  position: relative;
  height: 22px;
  padding-inline: 10px;
  border-radius: 8px;
  font-size: 0.8125rem;
  line-height: 18px;
  color: var(--text-secondary);
  white-space: nowrap;
  transition:
    color 150ms ease-out,
    scale 150ms ease-out;
}
#homev2 .ag-seg-opt[aria-checked="true"],
#homev2 .ag-seg-opt[aria-selected="true"] {
  color: var(--text);
}
#homev2 .ag-seg-opt.danger {
  color: var(--danger);
}
#homev2 .ag-seg-opt:active {
  scale: 0.985;
}
#homev2 .ag-seg-opt:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
#homev2 .ag-signed {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--text-secondary);
  cursor: pointer;
}
#homev2 .ag-signed input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
#homev2 .ag-check-box {
  display: grid;
  flex: none;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: #ffffff0a;
  box-shadow: inset 0 0 0 1px var(--edge-strong);
  transition: background-color 150ms ease-out;
}
#homev2 .ag-check-box svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: var(--ground);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0;
  scale: 0.5;
  transition:
    opacity 150ms ease-out,
    scale 150ms ease-out;
}
#homev2 .ag-signed input:checked + .ag-check-box {
  background: var(--text);
  box-shadow: none;
}
#homev2 .ag-signed input:checked + .ag-check-box svg {
  opacity: 1;
  scale: 1;
}
#homev2 .ag-signed input:focus-visible + .ag-check-box {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
#homev2 .ag-th {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  padding-inline: var(--pad);
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--text-secondary);
}
#homev2 .ag-th span:last-child {
  width: 112px;
}
#homev2 .ag-group {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 37px;
  padding-inline: var(--pad);
  background: #cdd6f408;
  box-shadow:
    inset 0 1px 0 var(--edge),
    inset 0 -1px 0 var(--edge);
  font-size: 0.75rem;
  color: var(--text-secondary);
}
#homev2 .ag-group svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .ag-group span {
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}
#homev2 .ag-agent-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 52px;
  padding-inline: var(--pad);
  box-shadow: inset 0 -1px 0 var(--edge);
}
#homev2 .ag-agent-row img,
#homev2 .ag-agent-bot {
  flex: none;
  width: 16px;
  height: 16px;
}
#homev2 .ag-agent-row img.mono {
  filter: invert(1) brightness(0.9);
}
#homev2 .ag-agent-bot {
  fill: none;
  stroke: var(--text-secondary);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .ag-agent-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#homev2 .ag-agent-signed {
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: -4px;
}
#homev2 .ag-agent-signed .b {
  fill: var(--accent);
}
#homev2 .ag-agent-signed .c {
  fill: none;
  stroke: #fff;
  stroke-width: 2.25;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .ag-agent-select {
  position: relative;
  flex: none;
  margin-left: auto;
}
#homev2 .ag-agent-select select {
  appearance: none;
  width: 112px;
  height: 28px;
  padding: 0 32px 0 10px;
  border: 1px solid var(--edge-strong);
  border-radius: 8px;
  background: #ffffff08;
  font: inherit;
  color: var(--text);
  cursor: pointer;
  transition: background-color 150ms ease-out;
}
#homev2 .ag-agent-select select:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
#homev2 .ag-agent-select option {
  background: var(--raised);
  color: var(--text);
}
#homev2 .ag-agent-select svg {
  position: absolute;
  top: 50%;
  right: 10px;
  width: 14px;
  height: 14px;
  translate: 0 -50%;
  fill: none;
  stroke: var(--text-secondary);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
#homev2 .ag-more {
  display: flex;
  align-items: center;
  height: 40px;
  padding-inline: var(--pad);
  font-size: 0.75rem;
  color: var(--text-faint);
}
#homev2 .ag-tabs {
  padding: 12px var(--pad);
}
#homev2 .ag-tabs .ag-seg {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
}
#homev2 .ag-tabs .ag-seg-opt {
  height: 24px;
  padding-inline: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
}
#homev2 .ag-trace {
  margin: 0;
  padding: 0;
  list-style: none;
}
#homev2 .ag-line {
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--row);
  padding-inline: var(--pad);
  box-shadow: inset 0 1px 0 var(--edge);
}
#homev2 .ag-line-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#homev2 .ag-row {
  --state: var(--text-faint);
  color: var(--text-secondary);
  transition:
    color 200ms var(--ease-out),
    background-color 200ms var(--ease-out);
}
#homev2 .ag-row.blocked {
  --state: var(--danger);
}
#homev2 .ag-row.flagged {
  --state: var(--caution);
}
#homev2 .ag-row.verified {
  --state: var(--success);
}
#homev2 .ag-row:not(.passed) {
  color: var(--text);
}
#homev2 .ag-row.probe {
  background: #ffffff0a;
  transition-duration: 0ms;
}
#homev2 .ag-row-icon {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .ag-row-state,
#homev2 .ag-verdict {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
}
#homev2 .ag-row-state {
  flex-direction: row-reverse;
  color: var(--state);
  transition: opacity 120ms var(--ease-out);
}
#homev2 .ag-row-state svg,
#homev2 .ag-verdict svg {
  flex: none;
  width: 14px;
  height: 14px;
  fill: currentColor;
  fill-rule: evenodd;
}
#homev2 .ag-row.pending .ag-row-state {
  opacity: 0;
}
#homev2 .ag-screen {
  display: flex;
  flex: 1;
  flex-direction: column;
}
#homev2 .ag-verdict {
  display: flex;
  height: 37px;
  padding-inline: var(--pad);
  background: #cdd6f408;
  box-shadow:
    inset 0 1px 0 var(--edge),
    inset 0 -1px 0 var(--edge);
  color: var(--text-secondary);
}
#homev2 .ag-verdict.blocked svg {
  color: var(--danger);
}
#homev2 .ag-verdict.flagged svg {
  color: var(--caution);
}
#homev2 .ag-verdict.passed svg {
  color: var(--success);
}
#homev2 .ag-verdict-title {
  color: var(--text);
}
#homev2 .ag-verdict-detail {
  margin-left: auto;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
#homev2 .ag-verdict,
#homev2 .ag-json {
  transition: opacity 120ms var(--ease-out);
}
#homev2 .ag-screen.scanning :is(.ag-verdict > *, .ag-json) {
  opacity: 0;
}
#homev2 .ag-json {
  flex: 1;
  min-height: calc(12 * 18px + 28px);
  padding: 14px 16px 14px 0;
  font: 13px/18px "Departure Mono", var(--font-code);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: none;
  counter-reset: ln;
  -webkit-font-smoothing: none;
}
#homev2 .ag-j-line {
  position: relative;
  display: block;
  padding-left: calc(2ch + 44px);
  counter-increment: ln;
}
#homev2 .ag-j-line::before {
  content: counter(ln);
  position: absolute;
  left: var(--pad);
  width: 2ch;
  text-align: right;
  color: #ffffff2e;
}
#homev2 .ag-json .j-k {
  color: var(--accent);
}
#homev2 .ag-json .j-s,
#homev2 .ag-json .j-true {
  color: var(--success);
}
#homev2 .ag-json .j-b {
  color: var(--danger);
}
#homev2 .ag-json .j-n {
  color: #fab387;
}
#homev2 .ag-json .j-p {
  color: var(--text-faint);
}
#homev2 .ag-j-line span {
  border-radius: 3px;
  transition: background-color 160ms var(--ease-out);
}
#homev2 .ag-j-line .ag-j-sel {
  background: color-mix(in oklab, currentColor 18%, transparent);
}
@media (hover: hover) {
  #homev2 .ag-seg-opt:not([aria-checked="true"]):not([aria-selected="true"]):hover {
    color: var(--text);
  }
  #homev2 .ag-agent-select select:hover {
    background: #ffffff12;
  }
  #homev2 .ag-agent-row:hover {
    background: #cdd6f408;
  }
}
@media (prefers-reduced-motion: no-preference) {
  #homev2 .ag-screen.resolved .ag-verdict > *,
  #homev2 .ag-col:has(.ag-screen.resolved) .ag-row:not(.passed) .ag-row-state {
    animation: ag-rise 220ms var(--ease-out);
  }
  #homev2 .ag-screen.resolved .ag-j-line {
    animation: ag-rise 320ms var(--ease-out) calc(min(var(--i), 10) * 26ms) backwards;
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .ag-seg-pill,
  #homev2 .ag-row,
  #homev2 .ag-set-note {
    transition: none;
  }
  #homev2 .ag-stage .ag-console {
    transform: none;
    transition: none;
  }
}
@media (max-width: 1100px) {
  #homev2 .ag-tabs .ag-seg-opt {
    padding-inline: 2px;
    font-size: 0.75rem;
  }
}
@media (max-width: 960px) {
  #homev2 .ag-stage {
    --lift: 0px;
    height: 600px;
    margin-top: 32px;
  }
  #homev2 .ag-blur {
    height: 120px;
  }
  #homev2 .ag-console {
    --tilt: 10deg;
    grid-template-columns: minmax(0, 1fr);
    margin-inline: 0;
    transform: rotateX(var(--tilt));
  }
  #homev2 .ag-console.steep {
    --tilt: 14deg;
  }
  #homev2 .ag-col-settings,
  #homev2 .ag-col-side {
    display: none;
  }
}
@media (max-width: 560px) {
  #homev2 .ag-console {
    --pad: 16px;
  }
  #homev2 .ag-set {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  #homev2 .ag-set-ctl {
    justify-content: flex-start;
  }
  #homev2 .ag-set-below {
    justify-self: start;
  }
  #homev2 .ag-th span:last-child,
  #homev2 .ag-agent-select select {
    width: 96px;
  }
  #homev2 .ag-tabs {
    padding-inline: 10px;
  }
  #homev2 .ag-tabs .ag-seg-opt {
    padding-inline: 2px;
    font-size: 0.71875rem;
    letter-spacing: -0.01em;
    text-overflow: clip;
  }
  #homev2 .ag-verdict-detail {
    display: none;
  }
  #homev2 .ag-json {
    min-height: calc(10 * 18px + 28px);
    padding-right: 12px;
    font-size: 0.75rem;
  }
  #homev2 .ag-j-line {
    padding-left: calc(2ch + 32px);
  }
}
@keyframes ag-rise {
  from {
    opacity: 0;
    filter: blur(4px);
    translate: 0 4px;
  }
}
</style>
