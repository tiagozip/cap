<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";

const props = defineProps({ t: { type: Object, required: true } });

const CODE = "482913";

const root = ref(null);
const state = reactive({ step: 0, view: "login", dots: 0, press: false, wrong: false, digits: 0, shake: 0, result: "" });
const status = computed(() => props.t.accountsEvents[state.step][1]);

let onScreen = false;
let resume;
let timer = 0;
const wait = async (ms) => {
  await new Promise((r) => {
    timer = setTimeout(r, ms);
  });
  if (onScreen) return;
  await new Promise((r) => {
    resume = r;
  });
};

const signIn = async (good) => {
  state.wrong = false;
  for (let i = 1; i <= 10; i++) {
    state.dots = i;
    await wait(55);
  }
  await wait(250);
  state.press = true;
  await wait(160);
  state.press = false;
  await wait(400);
  if (good) return;
  state.wrong = true;
  state.shake++;
  await wait(900);
  state.dots = 0;
};

const loop = async () => {
  while (true) {
    Object.assign(state, { step: 0, view: "login", dots: 0, digits: 0, wrong: false, result: "" });
    await wait(600);
    await signIn(false);
    await signIn(false);
    await signIn(true);
    state.step = 1;
    state.view = "code";
    await wait(2600);
    state.step = 2;
    state.result = "deny";
    await wait(2200);
    Object.assign(state, { view: "login", result: "", dots: 0, wrong: false, step: 3 });
    await wait(700);
    await signIn(true);
    state.view = "code";
    await wait(800);
    for (let i = 1; i <= CODE.length; i++) {
      state.digits = i;
      await wait(160);
    }
    state.step = 4;
    state.result = "ok";
    await wait(3000);
  }
};

let viewObs;
onMounted(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    Object.assign(state, { step: 4, view: "code", digits: CODE.length, result: "ok" });
    return;
  }
  viewObs = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) resume?.();
  });
  viewObs.observe(root.value);
  loop();
});

onBeforeUnmount(() => {
  clearTimeout(timer);
  viewObs?.disconnect();
});
</script>

<template>
  <div ref="root" class="acct" aria-hidden="true">
    <div class="acct-card" :class="[`is-${state.view}`, state.result && `res-${state.result}`]">
      <div class="acct-brand">
        <span class="acct-logo">N</span>
        <span>Northwind</span>
      </div>

      <div class="acct-views">
        <div :key="state.shake" class="acct-login" :class="{ shake: state.shake && state.wrong }">
          <span class="acct-field">maria@northwind.dev</span>
          <span class="acct-field acct-pass" :class="{ wrong: state.wrong }">{{ "•".repeat(state.dots) }}</span>
          <span class="acct-btn" :class="{ press: state.press }">{{ t.accountsSignIn }}</span>
        </div>
        <div class="acct-code">
          <span class="acct-code-label">{{ t.accountsCode }}</span>
          <span class="acct-digits">
            <span v-for="n in CODE.length" :key="n" class="acct-digit" :class="{ caret: n === state.digits + 1 && !state.result }">{{ n <= state.digits ? CODE[n - 1] : "" }}</span>
          </span>
        </div>
      </div>

      <div class="acct-result">
        <svg v-if="state.result === 'ok'" viewBox="0 0 24 24"><path d="m6.5 12.5 3.5 3.5 7.5-8" /></svg>
        <svg v-else viewBox="0 0 24 24"><path d="m7.5 7.5 9 9m0-9-9 9" /></svg>
        <span>{{ status }}</span>
      </div>
    </div>
  </div>
</template>

<style>
#homev2 .acct {
  position: relative;
  align-self: stretch;
  justify-self: stretch;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 22px;
  overflow: hidden;
  --tone-deny: #f38ba8;
  --tone-ok: #a6e3a1;
}
#homev2 .acct-card {
  position: relative;
  display: grid;
  gap: 16px;
  width: 300px;
  padding: 18px;
  border-radius: 16px;
  background: #1e1e2e;
  box-shadow:
    inset 0 0 0 1px #ffffff12,
    0 1px 2px #0000004d,
    0 16px 40px -16px #000000a6;
}
#homev2 .acct-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text);
  font-size: 0.875rem;
}
#homev2 .acct-logo {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: #89b4fa;
  color: #11111b;
  font-size: 0.75rem;
  font-weight: 600;
}
#homev2 .acct-views {
  display: grid;
}
#homev2 .acct-login,
#homev2 .acct-code {
  grid-area: 1 / 1;
  display: grid;
  gap: 8px;
  transition:
    opacity 300ms ease-out,
    translate 300ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 300ms ease-out;
}
#homev2 .acct-code {
  align-content: start;
  gap: 12px;
  opacity: 0;
  translate: 12px 0;
  filter: blur(4px);
}
#homev2 .acct-card.is-code .acct-login {
  opacity: 0;
  translate: -12px 0;
  filter: blur(4px);
}
#homev2 .acct-card.is-code .acct-code {
  opacity: 1;
  translate: 0 0;
  filter: none;
}
#homev2 .acct-login.shake {
  animation: acct-shake 320ms ease-out;
}
@keyframes acct-shake {
  25% {
    translate: -4px 0;
  }
  50% {
    translate: 3px 0;
  }
  75% {
    translate: -2px 0;
  }
}
#homev2 .acct-field {
  padding: 8px 10px;
  border-radius: 8px;
  background: #181825;
  box-shadow: inset 0 0 0 1px #ffffff0f;
  color: var(--text-secondary);
  font-size: 0.8125rem;
}
#homev2 .acct-pass {
  min-height: 2.6em;
  letter-spacing: 0.12em;
  transition: box-shadow 150ms ease-out;
}
#homev2 .acct-pass.wrong {
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tone-deny) 60%, transparent);
}
#homev2 .acct-btn {
  margin-top: 4px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--text);
  color: #11111b;
  font-size: 0.8125rem;
  font-weight: 500;
  text-align: center;
  transition: scale 160ms ease-out;
}
#homev2 .acct-btn.press {
  scale: 0.97;
}
#homev2 .acct-code-label {
  color: var(--text-secondary);
  font-size: 0.8125rem;
  line-height: 1.35;
}
#homev2 .acct-digits {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}
#homev2 .acct-digit {
  display: grid;
  place-items: center;
  height: 38px;
  border-radius: 8px;
  background: #181825;
  box-shadow: inset 0 0 0 1px #ffffff0f;
  color: var(--text);
  font: 500 1rem/1 var(--font-code);
}
#homev2 .acct-digit.caret {
  box-shadow: inset 0 0 0 1px var(--accent);
}
#homev2 .acct-result {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  border-radius: inherit;
  background: #1e1e2ef2;
  color: var(--text);
  font-size: 0.9375rem;
  opacity: 0;
  scale: 0.98;
  pointer-events: none;
  transition:
    opacity 300ms ease-out,
    scale 300ms cubic-bezier(0.23, 1, 0.32, 1);
}
#homev2 .acct-card.res-ok .acct-result,
#homev2 .acct-card.res-deny .acct-result {
  opacity: 1;
  scale: 1;
}
#homev2 .acct-result svg {
  width: 36px;
  height: 36px;
  padding: 8px;
  border-radius: 50%;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .acct-card.res-ok .acct-result svg {
  background: color-mix(in oklab, var(--tone-ok) 16%, transparent);
  stroke: var(--tone-ok);
}
#homev2 .acct-card.res-deny .acct-result svg {
  background: color-mix(in oklab, var(--tone-deny) 16%, transparent);
  stroke: var(--tone-deny);
}
</style>
