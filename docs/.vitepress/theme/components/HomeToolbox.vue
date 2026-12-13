<script setup>
import { onBeforeUnmount, onMounted, provide } from "vue";
import HomeMcp from "./HomeMcp.vue";
import ToolboxApi from "./ToolboxApi.vue";
import ToolboxModes from "./ToolboxModes.vue";
import ToolboxPow from "./ToolboxPow.vue";

defineProps({ t: { type: Object, required: true }, lp: { type: String, default: "" } });

provide("tbWall", (depth) =>
  Array.from(
    { length: depth },
    (_, n) => `${n + 1}px ${n + 1}px 0 var(--iso-wall)`,
  ).join(", "),
);

const cleanups = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

onMounted(() => {
  const prev = window.CAP_CUSTOM_FETCH;
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const mine = async (url, options) => {
    if (!url.startsWith("/toolbox/")) return prev ? prev(url, options) : fetch(url, options);
    if (url.endsWith("challenge")) {
      await sleep(350);
      return json({ challenge: Array.from({ length: 50 }, () => [hex(16), hex(2)]), token: "", expires: Date.now() + 600000 });
    }
    await sleep(650);
    return json({ success: true, token: `${hex(5)}:${hex(12)}`, expires: Date.now() + 3600000 });
  };
  window.CAP_CUSTOM_FETCH = mine;
  cleanups.push(() => {
    if (window.CAP_CUSTOM_FETCH === mine) window.CAP_CUSTOM_FETCH = prev;
  });
});

onBeforeUnmount(() => {
  for (const fn of cleanups) fn();
});
</script>

<template>
  <div class="grid">
    <ToolboxModes :t="t" :lp="lp" />
    <ToolboxPow :t="t" :lp="lp" />
    <ToolboxApi :t="t" :lp="lp" />
    <article class="cell tb-c-mcp">
      <div class="mcp">
        <HomeMcp :t="t" :lp="lp" />
      </div>
    </article>
  </div>
  <ul class="tb-facts">
    <li>
      <h3>{{ t.cellRateTitle }}</h3>
      <p>{{ t.cellRateBody }}</p>
    </li>
    <li>
      <h3>{{ t.cellPrivacyTitle }}</h3>
      <p>{{ t.cellPrivacyBody }}</p>
    </li>
    <li>
      <h3>{{ t.cellSizeTitle }}</h3>
      <p>{{ t.cellSizeBody }}</p>
    </li>
  </ul>
</template>

<style>
@property --tb-n {
  syntax: "<integer>";
  inherits: false;
  initial-value: 0;
}
#homev2 .grid {
  --tb-ease: cubic-bezier(0.23, 1, 0.32, 1);
  --tb-move: cubic-bezier(0.77, 0, 0.175, 1);
  --tb-line: #ffffff12;
  margin-top: 56px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-areas:
    "modes modes pow"
    "api api pow"
    "mcp mcp mcp";
  grid-template-rows: 340px 340px auto;
  gap: 12px;
}
#homev2 .tb-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 32px;
  margin: 40px 0 0;
  padding: 0;
  list-style: none;
}
#homev2 .tb-facts li {
  padding-left: 16px;
  box-shadow: inset 1px 0 var(--edge-strong);
}
#homev2 .tb-facts h3 {
  font-size: 1rem;
  font-weight: 400;
  color: var(--text);
}
#homev2 .tb-facts p {
  margin-top: 6px;
  font-size: 0.9375rem;
  line-height: 1.55;
  color: var(--text-secondary);
  text-wrap: pretty;
}
#homev2 .tb-c-modes {
  grid-area: modes;
}
#homev2 .tb-c-pow {
  grid-area: pow;
}
#homev2 .tb-c-api {
  grid-area: api;
}
#homev2 .tb-c-mcp {
  grid-area: mcp;
  padding: 40px;
}
#homev2 .cell {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 16px;
  background: #1a1a29;
  box-shadow: inset 0 0 0 1px #ffffff09;
  overflow: hidden;
}
#homev2 .tb-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 28px 28px;
}
#homev2 .cell h3 {
  font-size: 1.125rem;
  line-height: 1.2;
  letter-spacing: -0.02em;
  text-wrap: balance;
}
#homev2 .cell p {
  font-size: 0.875rem;
  line-height: 1.55;
  color: var(--text-secondary);
  text-wrap: pretty;
  max-width: 42ch;
}
#homev2 .cell .text-link {
  align-self: flex-start;
}
#homev2 .tb-art {
  position: relative;
  flex: 1;
  min-height: 200px;
  overflow: hidden;
  font-family: Inter, var(--font-sans);
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--text-faint);
}
#homev2 .tb-art pre {
  margin: 0;
  background: none;
  overflow: visible;
}
#homev2 .tb-art code {
  font: 0.75rem/1.75 var(--font-code);
  white-space: pre;
  color: var(--text-faint);
  background: none;
  padding: 0;
}

#homev2 .tb-glass {
  --g-tint: #89b4fa;
  --g-r: 14px;
  --g-d: 5px;
  --g-body: var(--g-tint);
  --g-wall: color-mix(in oklab, var(--g-tint) 45%, #11111b);
  position: relative;
  border-radius: var(--g-r);
  background: var(--g-body);
  box-shadow:
    inset 0 0 0 1px #ffffff2e,
    0 var(--g-d) 0 var(--g-wall),
    var(--g-contact, 0 0 0 #0000);
}
#homev2 .tb-iso {
  --iso: 160px;
  --iso-tint: #89b4fa;
  --iso-r: 21%;
  position: absolute;
  width: var(--iso);
  height: var(--iso);
  transform: scaleY(0.58) rotate(45deg);
}
#homev2 .tb-iso-slab {
  --iso-body: var(--iso-tint);
  --iso-wall: color-mix(in oklab, var(--iso-body) 45%, #11111b);
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: var(--iso-r);
  background: var(--iso-body);
  box-shadow:
    inset 0 0 0 1px #ffffff2e,
    var(--iso-walls),
    var(--iso-contact, 0 0 0 #0000);
}
#homev2 .tb-iso-slab svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

#homev2 .j-k {
  color: #cba6f7;
}
#homev2 .j-f,
#homev2 .j-m {
  color: var(--accent);
}
#homev2 .j-p {
  color: #89dceb;
}
#homev2 .j-s {
  color: var(--success);
}
#homev2 .j-t {
  color: #fab387;
}

@media (max-width: 960px) {
  #homev2 .grid {
    grid-template-rows: none;
    grid-auto-rows: minmax(340px, auto);
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas:
      "modes modes"
      "pow pow"
      "api api"
      "mcp mcp";
  }
  #homev2 .tb-facts {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
}
@media (max-width: 600px) {
  #homev2 .grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "modes" "pow" "api" "mcp";
  }
}
</style>
