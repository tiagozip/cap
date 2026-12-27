<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";

defineProps({ t: { type: Object, required: true } });

const NAMES = ["Headless Chrome", "Claude agent", "Playwright", "Comet"];
const HOMES = [
  [0.12, 0.18],
  [0.8, 0.14],
  [0.76, 0.8],
  [0.14, 0.78],
];

const stage = ref(null);
const box = ref(null);
const botWidget = ref(null);
const youWidget = ref(null);
const showing = ref("you");
const size = reactive({ w: 0, h: 0 });
const bots = reactive(NAMES.map((name) => ({ name, x: 0, y: 0, blocked: false, press: false })));
const you = reactive({ x: 0, y: 0, shown: false, press: false, live: false });

const visible = computed(() => (size.w < 420 ? bots.slice(0, 3) : bots));

let alive = true;
let onScreen = false;
let userBusy = false;
let resume;
let resizeObs;
let viewObs;
let restoreFetch;
const timers = new Set();

const wait = (ms) =>
  new Promise((resolve) => {
    const id = setTimeout(() => {
      timers.delete(id);
      resolve();
    }, ms);
    timers.add(id);
  });

const until = async (fn) => {
  while (alive && !fn()) await wait(200);
};

const free = () => onScreen && !userBusy;

const target = () => {
  const b = box.value;
  if (!b) return { x: size.w / 2, y: size.h / 2 };
  return { x: b.offsetLeft - b.offsetWidth / 2 + 40, y: b.offsetTop + 4 };
};

const home = (n) => ({
  x: Math.min(HOMES[n][0] * size.w, size.w - 130),
  y: Math.min(HOMES[n][1] * size.h, size.h - 40),
});

const tween = (obj, to, ms, { curve = 0, ease = (p) => p } = {}) =>
  new Promise((resolve) => {
    const from = { x: obj.x, y: obj.y };
    const mid = {
      x: (from.x + to.x) / 2 + (to.y - from.y) * curve,
      y: (from.y + to.y) / 2 - (to.x - from.x) * curve,
    };
    const start = performance.now();
    const step = (now) => {
      if (!alive) return resolve();
      const p = Math.min(1, (now - start) / ms);
      const e = ease(p);
      const a = 1 - e;
      obj.x = a * a * from.x + 2 * a * e * mid.x + e * e * to.x;
      obj.y = a * a * from.y + 2 * a * e * mid.y + e * e * to.y;
      if (p < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });

const human = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

const press = async (who) => {
  who.press = true;
  await wait(140);
  who.press = false;
};

const settle = (el, ms) => Promise.race([el?.solve?.().catch(() => {}), wait(ms)]);

const place = () => {
  const r = stage.value?.getBoundingClientRect();
  if (!r) return;
  size.w = r.width;
  size.h = r.height;
  bots.forEach((b, n) => {
    Object.assign(b, home(n));
  });
};

const humanRun = async () => {
  const { x, y } = target();
  showing.value = "you";
  youWidget.value?.reset?.();
  Object.assign(you, { x: size.w * 0.98, y: size.h * 1.05, shown: true });
  await tween(you, { x, y }, 1500, { curve: 0.35, ease: human });
  await press(you);
  await settle(youWidget.value, 4000);
  await wait(1600);
  await tween(you, { x: size.w * 0.7, y: size.h * 1.1 }, 1100, { curve: -0.25, ease: human });
  you.shown = false;
  if (!userBusy) youWidget.value?.reset?.();
  bots.forEach((b) => {
    b.blocked = false;
  });
};

const botRun = async (n) => {
  const bot = bots[n];
  const { x, y } = target();
  await tween(bot, { x, y }, 900);
  if (!userBusy) {
    await press(bot);
    showing.value = "bot";
    botWidget.value?.reset?.();
    const b = box.value;
    await Promise.all([
      settle(botWidget.value, 6000),
      tween(bot, { x: x - 18, y: b ? b.offsetTop + b.offsetHeight / 2 + 12 : y + 60 }, 500, { ease: (p) => 1 - (1 - p) ** 3 }),
    ]);
  }
  if (!userBusy) {
    bot.blocked = true;
    await wait(1100);
  }
  await tween(bot, home(n), 1000);
  if (!userBusy) {
    botWidget.value?.reset?.();
    showing.value = "you";
  }
  await wait(350);
};

const loop = async () => {
  let n = 0;
  while (alive) {
    if (!free()) {
      await new Promise((r) => {
        resume = r;
      });
    }
    const count = visible.value.length;
    if (n > 0 && n % count === 0 && !you.live) await humanRun();
    else await botRun(n % count);
    n++;
  }
};

const move = (e) => {
  if (e.pointerType !== "mouse") return;
  const r = stage.value.getBoundingClientRect();
  you.live = true;
  you.shown = true;
  you.x = e.clientX - r.left;
  you.y = e.clientY - r.top;
};

const leave = () => {
  if (!you.live) return;
  you.live = false;
  you.shown = false;
};

const claim = async () => {
  if (userBusy) return;
  userBusy = true;
  showing.value = "you";
  await until(() => youWidget.value?.tokenValue);
  await wait(2600);
  youWidget.value?.reset?.();
  userBusy = false;
  if (free()) resume?.();
};

const fakeServer = () => {
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  const challenge = () => Array.from({ length: 50 }, () => [hex(16), hex(2)]);
  const blocker = (async () => {
    const script = 'parent.postMessage({ type: "cap:instr", blocked: true, blockReason: "automated_browser" }, "*")';
    const stream = new Blob([script]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  })();
  const prev = window.CAP_CUSTOM_FETCH;
  const wrapped = async (url, options) => {
    if (url === "/api-bot/challenge") {
      return json({ challenge: challenge(), token: "", expires: Date.now() + 600000, instrumentation: await blocker });
    }
    if (url === "/api-bot/redeem") return json({ success: false, reason: "instr_automated_browser" });
    if (url === "/api-pass/challenge") return json({ challenge: challenge(), token: "", expires: Date.now() + 600000 });
    if (url === "/api-pass/redeem") return json({ success: true, token: hex(16), expires: Date.now() + 600000 });
    return (prev ?? window.fetch)(url, options);
  };
  wrapped.homeDemo = true;
  window.CAP_CUSTOM_FETCH = wrapped;
  return () => {
    if (window.CAP_CUSTOM_FETCH === wrapped) window.CAP_CUSTOM_FETCH = prev;
  };
};

onMounted(() => {
  restoreFetch = fakeServer();
  place();
  resizeObs = new ResizeObserver(place);
  resizeObs.observe(stage.value);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    bots.forEach((b) => {
      b.blocked = true;
    });
    return;
  }
  viewObs = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (free()) resume?.();
  });
  viewObs.observe(stage.value);
  loop();
});

onBeforeUnmount(() => {
  alive = false;
  resizeObs?.disconnect();
  viewObs?.disconnect();
  restoreFetch?.();
  for (const id of timers) clearTimeout(id);
});
</script>

<template>
  <div ref="stage" class="bots-stage" @pointermove="move" @pointerleave="leave">
    <div ref="box" class="bots-box" :data-showing="showing">
      <cap-widget
        ref="botWidget"
        class="bots-cap is-bot"
        data-cap-api-endpoint="/api-bot/"
        :data-cap-i18n-error-label="t.botsBlocked"
        aria-hidden="true"
        inert
      ></cap-widget>
      <cap-widget ref="youWidget" class="bots-cap is-you" data-cap-api-endpoint="/api-pass/" @pointerdown="claim"></cap-widget>
    </div>
    <div
      v-for="b in visible"
      :key="b.name"
      class="cursor"
      :class="{ 'is-blocked': b.blocked, 'is-press': b.press }"
      :style="{ transform: `translate3d(${b.x}px, ${b.y}px, 0)` }"
      aria-hidden="true"
    >
      <svg viewBox="0 0 16 20"><path d="M1.5 1.5v15.2l4.1-3.9 2.6 5.7 2.5-1.1-2.6-5.6 5.6-.3Z" /></svg>
      <span class="tag">{{ b.name }}</span>
    </div>
    <div
      v-show="you.shown"
      class="cursor is-you"
      :class="{ 'is-press': you.press, 'is-live': you.live }"
      :style="{ transform: `translate3d(${you.x}px, ${you.y}px, 0)` }"
      aria-hidden="true"
    >
      <svg viewBox="0 0 16 20"><path d="M1.5 1.5v15.2l4.1-3.9 2.6 5.7 2.5-1.1-2.6-5.6 5.6-.3Z" /></svg>
      <span class="tag">{{ t.botsYou }}</span>
    </div>
  </div>
</template>

<style>
#homev2 .bots-stage {
  position: relative;
  width: 100%;
  height: 440px;
  touch-action: pan-y;
}
#homev2 .bots-box {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  display: grid;
}
#homev2 .bots-cap {
  grid-area: 1 / 1;
  display: block;
  width: 260px;
  min-height: 58px;
  zoom: 1.25;
  filter: drop-shadow(0 1px 1px #00000052) drop-shadow(0 5px 8px #0000003d) drop-shadow(0 18px 28px #00000061);
  transition: opacity 160ms ease;
  --cap-background: var(--panel);
  --cap-border-color: var(--edge-strong);
  --cap-border-radius: var(--radius);
  --cap-color: var(--text);
  --cap-checkbox-background: transparent;
  --cap-checkbox-border: 1px solid #585b70;
  --cap-checkbox-border-radius: 6px;
  --cap-spinner-color: var(--accent);
  --cap-spinner-background-color: #313244;
  --cap-focus-ring: var(--accent);
  --cap-troubleshoot-color: var(--accent);
}
#homev2 .bots-box .is-bot {
  pointer-events: none;
}
#homev2 .bots-box[data-showing="you"] .is-bot,
#homev2 .bots-box[data-showing="bot"] .is-you {
  opacity: 0;
}
#homev2 .cursor {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
  pointer-events: none;
  will-change: transform;
  --c: #cdd6f4;
  --tag: #45475a;
  --c-ink: #cdd6f4;
}
#homev2 .cursor svg {
  display: block;
  width: 16px;
  height: 20px;
  fill: var(--c);
  stroke: #11111b;
  stroke-width: 1.2;
  stroke-linejoin: round;
  transition:
    scale 140ms var(--ease-out),
    fill 200ms;
  transform-origin: 2px 2px;
}
#homev2 .cursor.is-press svg {
  scale: 0.82;
}
#homev2 .cursor .tag {
  position: absolute;
  top: 17px;
  left: 12px;
  padding: 3px 7px;
  border-radius: 5px;
  background: var(--tag, var(--c));
  color: var(--c-ink);
  font: 400 0.6875rem/1.2 var(--font-code);
  white-space: nowrap;
  transition:
    background-color 200ms,
    color 200ms;
}
#homev2 .cursor.is-blocked {
  --c: #f38ba8;
  --tag: #f38ba8;
  --c-ink: #11111b;
}
#homev2 .cursor.is-you {
  z-index: 3;
  --c: #a6e3a1;
  --tag: #a6e3a1;
  --c-ink: #11111b;
}
#homev2 .bots-stage:has(.is-live) {
  cursor: none;
}
@media (max-width: 900px) {
  #homev2 .bots-stage {
    height: 340px;
  }
}
@media (max-width: 600px) {
  #homev2 .bots-cap {
    zoom: 1;
  }
}
</style>
