<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const SITES = [
  {
    name: "bunny.net",
    image: "/assets/gate-bg/bunny.webp",
    domain: "dash.bunny.net",
    logo: "/logos/bunny-mark.svg",
    bg: "#0f1729",
    lang: "en",
    verifying: "Verifying…",
    done: "Redirecting…",
    byline: ["We’re quickly verifying your browser.", "No action is required on your end."],
  },
  {
    name: "AdGuard",
    image: "/assets/gate-bg/adguard.webp",
    domain: "adguard.com",
    logo: "/logos/adguard-mark.svg",
    bg: "#f3f5f4",
    lang: "en",
    verifying: "Verifying…",
    done: "Redirecting…",
    byline: ["We’re quickly verifying your browser.", "No action is required on your end."],
  },
  {
    name: "tiago.zip",
    domain: "tiago.zip",
    logo: "/logos/tiago-mark.png",
    bg: "#0f1010",
    lang: "en",
    verifying: "Verifying…",
    done: "Redirecting…",
    byline: ["We’re quickly verifying your browser.", "No action is required on your end."],
  },
  {
    name: "noyb",
    domain: "noyb.eu",
    logo: "/logos/noyb-mark.svg",
    bg: "#ffffff",
    lang: "de",
    verifying: "Wird überprüft…",
    done: "Weiterleitung…",
    byline: ["Wir überprüfen kurz Ihren Browser.", "Sie müssen nichts tun."],
  },
  {
    name: "Cap",
    image: "/assets/gate-bg/cap.webp",
    domain: "trycap.dev",
    logo: "/logo.png",
    bg: "#11111b",
    lang: "zh",
    verifying: "正在验证…",
    done: "正在跳转…",
    byline: ["正在快速验证您的浏览器。", "您无需进行任何操作。"],
  },
  {
    name: "CERT Polska",
    domain: "cert.pl",
    logo: "/logos/cert-mark.svg",
    bg: "#fcfdfd",
    lang: "en",
    verifying: "Verifying…",
    done: "Redirecting…",
    byline: ["We’re quickly verifying your browser.", "No action is required on your end."],
  },
  {
    name: "twitter.cat",
    image: "/assets/gate-bg/twittercat.webp",
    domain: "twitter.cat",
    logo: "/logos/twittercat-mark.svg",
    bg: "#0f1113",
    lang: "en",
    verifying: "Verifying…",
    done: "Redirecting…",
    byline: ["We’re quickly verifying your browser.", "No action is required on your end."],
  },
];

const luma = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
};

const SLIDES = [...SITES.slice(-2), ...SITES, ...SITES.slice(0, 2)];
const START = 2;

const tone = (site) => {
  const dark = luma(site.bg) < 128;
  return {
    "--g-bg": site.bg,
    "--g-fg": dark ? "#fff" : "#18181b",
    "--g-ring-bg": dark ? "#2a2a2e" : "#eee",
    "--g-ring": dark ? "#ddd" : "#000",
    ...(site.image && { "--g-image": `url(${site.image})` }),
  };
};

const root = ref(null);
const pos = ref(START);
const phase = ref("verifying");
const still = ref(false);
let timers = [];
let observer;

const state = (i) => {
  if (i === pos.value) return phase.value;
  return i < pos.value ? "done" : "idle";
};

const clear = () => {
  for (const id of timers) clearTimeout(id);
  timers = [];
};

const rewind = () => {
  still.value = true;
  pos.value = START;
  requestAnimationFrame(() => requestAnimationFrame(() => (still.value = false)));
};

const play = (wait = 300) => {
  clear();
  phase.value = "idle";
  timers.push(
    setTimeout(() => (phase.value = "verifying"), wait),
    setTimeout(() => (phase.value = "done"), wait + 480),
    setTimeout(() => {
      pos.value += 1;
      play(760);
      if (pos.value === START + SITES.length) timers.push(setTimeout(rewind, 720));
    }, wait + 3500),
  );
};

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

onMounted(() => {
  if (reduced()) {
    phase.value = "done";
    return;
  }
  observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return clear();
      if (pos.value === START + SITES.length) rewind();
      play();
    },
    { threshold: 0.4 },
  );
  observer.observe(root.value);
});

onBeforeUnmount(() => {
  clear();
  observer?.disconnect();
});
</script>

<template>
  <div ref="root" class="gt" :class="{ still }" :style="{ '--pos': pos }" aria-hidden="true">
    <div class="gt-track">
      <div v-for="(item, i) in SLIDES" :key="i" class="gt-slide" :class="{ on: i === pos, pic: item.image }" :style="tone(item)">
        <div class="gt-gate" :class="state(i)" :lang="item.lang">
          <div class="gt-ring">
            <div class="gt-card">
              <div class="gt-brand">
                <img class="gt-logo" :src="item.logo" alt="" loading="lazy" />
                <span class="gt-name"><b>{{ item.name }}</b><span>{{ item.domain }}</span></span>
              </div>
              <div class="gt-widget">
                <span class="gt-box">
                  <svg class="gt-progress" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" /><circle class="gt-fill" cx="16" cy="16" r="14" /></svg>
                  <svg class="gt-tick" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7" pathLength="1" /></svg>
                </span>
                <span class="gt-label">
                  <span class="gt-l1">{{ item.verifying }}</span>
                  <span class="gt-l2">{{ item.done }}</span>
                </span>
                <span class="gt-credit">Cap</span>
              </div>
            </div>
          </div>
          <p class="gt-byline">{{ item.byline[0] }}<br />{{ item.byline[1] }}</p>
        </div>
      </div>
    </div>
    <div v-for="side in ['l', 'r']" :key="side" class="gt-edge" :class="side"><i v-for="n in 4" :key="n" /></div>
  </div>
</template>

<style>
@property --g-ring-bg {
  syntax: "<color>";
  inherits: true;
  initial-value: #2a2a2e;
}
#homev2 .gt {
  --gap: 20px;
  --w: 64%;
  position: relative;
  margin-inline: calc(-1 * var(--frame-pad));
  overflow-x: clip;
}
#homev2 .gt-edge {
  position: absolute;
  inset-block: 0;
  z-index: 1;
  width: 14%;
  pointer-events: none;
}
#homev2 .gt-edge::after {
  content: "";
  position: absolute;
  inset-block: 0;
  z-index: 1;
  width: 1px;
  background: var(--edge);
}
#homev2 .gt-edge.l::after {
  left: 0;
}
#homev2 .gt-edge.r::after {
  right: 0;
}
#homev2 .gt-edge.l {
  left: 0;
  background: linear-gradient(to right, var(--ground), transparent);
}
#homev2 .gt-edge.r {
  right: 0;
  background: linear-gradient(to left, var(--ground), transparent);
}
#homev2 .gt-edge i {
  position: absolute;
  inset: 0;
}
#homev2 .gt-edge.r i {
  scale: -1 1;
}
#homev2 .gt-edge i:nth-child(1) {
  backdrop-filter: blur(1px);
  mask-image: linear-gradient(to left, transparent, #000 25%, #000 50%, transparent 75%);
}
#homev2 .gt-edge i:nth-child(2) {
  backdrop-filter: blur(2px);
  mask-image: linear-gradient(to left, transparent 25%, #000 50%, #000 75%, transparent);
}
#homev2 .gt-edge i:nth-child(3) {
  backdrop-filter: blur(4px);
  mask-image: linear-gradient(to left, transparent 50%, #000 75%);
}
#homev2 .gt-edge i:nth-child(4) {
  backdrop-filter: blur(8px);
  mask-image: linear-gradient(to left, transparent 75%, #000);
}
#homev2 .gt-track {
  display: flex;
  gap: var(--gap);
  translate: calc(50% - var(--w) / 2 - var(--pos) * (var(--w) + var(--gap))) 0;
  transition: translate 700ms cubic-bezier(0.65, 0, 0.35, 1);
}
#homev2 .gt-slide {
  --g-line: color-mix(in srgb, var(--g-fg) 12%, var(--g-bg));
  flex: 0 0 var(--w);
  min-width: 0;
  display: grid;
  place-items: center;
  height: 460px;
  border-radius: 16px;
  background: var(--g-bg);
  color: var(--g-fg);
  box-shadow: inset 0 0 0 1px var(--edge);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: normal;
  -webkit-font-smoothing: antialiased;
  opacity: 0.55;
  scale: 0.92;
  transition:
    opacity 700ms cubic-bezier(0.65, 0, 0.35, 1),
    scale 700ms cubic-bezier(0.65, 0, 0.35, 1);
}
#homev2 .gt-slide.pic {
  background: var(--g-bg) var(--g-image) center / cover;
}
#homev2 .gt-slide.pic .gt-ring {
  background: var(--g-bg);
}
#homev2 .gt-slide.pic .gt-byline {
  background: var(--g-bg);
  padding: 7px 12px;
  border-radius: 11px;
  color: color-mix(in srgb, var(--g-fg) 62%, var(--g-bg));
}
#homev2 .gt-slide.on {
  opacity: 1;
  scale: 1;
}
#homev2 .gt.still .gt-track,
#homev2 .gt.still .gt-slide,
#homev2 .gt.still .gt-slide * {
  transition: none;
  animation: none;
}
#homev2 #gate {
  overflow-x: clip;
}
#homev2 .gt-gate {
  display: grid;
  justify-items: center;
  gap: 22px;
}
#homev2 .gt-ring {
  width: 310px;
  padding: 11px;
  border-radius: 26px;
  border: 1px solid color-mix(in srgb, var(--g-fg) 6%, transparent);
}
#homev2 .gt-card {
  border-radius: 15px;
  border: 1px solid var(--g-line);
  background: color-mix(in srgb, var(--g-fg) 3%, transparent);
  overflow: hidden;
}
#homev2 .gt-brand {
  display: flex;
  align-items: center;
  gap: 15px;
  padding: 14px 14px 13px;
}
#homev2 .gt-logo {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  object-fit: contain;
}
#homev2 .gt-name {
  display: grid;
  min-width: 0;
}
#homev2 .gt-name b {
  font-size: 14px;
  font-weight: 500;
}
#homev2 .gt-name span {
  font-size: 13px;
  color: color-mix(in srgb, var(--g-fg) 56%, transparent);
}
#homev2 .gt-widget {
  position: relative;
  display: flex;
  align-items: center;
  gap: 15px;
  height: 58px;
  margin: 0 -1px -1px;
  padding: 0 14px;
  border-radius: 15px;
  border: 1px solid var(--g-line);
  background: var(--g-bg);
}
#homev2 .gt-box {
  position: relative;
  flex: none;
  width: 25px;
  height: 25px;
}
#homev2 .gt-box svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
}
#homev2 .gt-progress {
  rotate: -90deg;
  scale: 1.1;
}
#homev2 .gt-progress circle {
  stroke: var(--g-ring-bg);
  stroke-width: 3;
}
#homev2 .gt-progress .gt-fill {
  stroke: var(--g-ring);
  stroke-linecap: round;
  stroke-dasharray: 87.96;
  stroke-dashoffset: 87.96;
}
#homev2 .gt-gate.verifying .gt-fill {
  animation: gt-fill 440ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
}
@keyframes gt-fill {
  to {
    stroke-dashoffset: 0;
  }
}
#homev2 .gt-tick {
  opacity: 0;
}
#homev2 .gt-tick path {
  stroke: #00a67d;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1 2;
  stroke-dashoffset: 1;
}
#homev2 .gt-gate.done .gt-progress {
  opacity: 0;
}
#homev2 .gt-gate.done .gt-tick {
  opacity: 1;
}
#homev2 .gt-gate.done .gt-tick path {
  stroke-dashoffset: 0;
  transition: stroke-dashoffset 500ms ease;
}
#homev2 .gt-label {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 0;
  height: 2em;
  overflow: hidden;
  font-size: 15px;
  font-weight: 500;
  mask-image: linear-gradient(transparent, #000 0.6em, #000 calc(100% - 0.6em), transparent);
}
#homev2 .gt-label > span {
  position: absolute;
  white-space: nowrap;
  transition:
    transform 0.5s cubic-bezier(0.25, 1, 0.5, 1),
    opacity 0.5s ease,
    filter 0.5s ease;
}
#homev2 .gt-gate:is(.verifying, .idle) .gt-l2 {
  opacity: 0;
  transform: translateY(100%);
  filter: blur(2px);
}
#homev2 .gt-gate.done .gt-l1 {
  opacity: 0;
  transform: translateY(-100%);
  filter: blur(2px);
}
#homev2 .gt-credit {
  position: absolute;
  right: 6px;
  bottom: 6.5px;
  font-size: 12px;
  line-height: 1;
  opacity: 0.8;
  text-decoration: underline;
  text-underline-offset: 0.18em;
}
#homev2 .gt-byline {
  max-width: 34ch;
  font-size: 13px;
  line-height: 1.45;
  text-align: center;
  text-wrap: balance;
  color: color-mix(in srgb, var(--g-fg) 50%, transparent);
}
@media (min-width: 900px) {
  #homev2 .gt-gate {
    zoom: 1.15;
  }
}
@media (max-width: 600px) {
  #homev2 .gt {
    --gap: 10px;
    --w: 80%;
  }
  #homev2 .gt-slide {
    height: 400px;
  }
  #homev2 .gt-ring {
    width: min(310px, calc(84vw - 72px));
  }
}
@media (prefers-reduced-motion: reduce) {
  #homev2 .gt-track,
  #homev2 .gt-slide,
  #homev2 .gt-gate,
  #homev2 .gt-widget,
  #homev2 .gt-tick path,
  #homev2 .gt-label > span {
    animation: none;
    transition: none;
  }
}
</style>
