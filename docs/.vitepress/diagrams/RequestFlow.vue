<script setup>
const LANES = ["Browser", "Cap", "Your server"];
const STEPS = [
  [0, 1, "Asks for a challenge"],
  [1, 0, "Signed challenge with a new script"],
  [0, 0, "Runs the script and does the computation"],
  [0, 1, "Both answers"],
  [1, 0, "A token that works once"],
  [0, 2, "Your form, with the token inside"],
  [2, 1, "Is this token good?"],
  [1, 2, "Yes, and now it's used up"],
];
const line = (lane) => lane * 2 + 2;
const place = ([from, to]) =>
  from === to ? { gridColumn: "1 / 4" } : { gridColumn: `${line(Math.min(from, to))} / ${line(Math.max(from, to))}` };
</script>

<template>
  <figure class="rflow" aria-label="How a submission travels between the browser, Cap and your server">
    <div class="rflow-lanes" aria-hidden="true">
      <span v-for="lane in LANES" :key="lane">{{ lane }}</span>
    </div>
    <ol class="rflow-steps">
      <li v-for="(step, i) in STEPS" :key="i">
        <div :class="step[0] === step[1] ? 'rflow-own' : ['rflow-send', { back: step[1] < step[0] }]" :style="place(step)">
          <span class="rflow-who">{{ step[0] === step[1] ? LANES[step[0]] : `${LANES[step[0]]} to ${LANES[step[1]]}` }}: </span>
          <span class="rflow-text">{{ step[2] }}</span>
        </div>
      </li>
    </ol>
  </figure>
</template>

<style scoped>
.rflow {
  margin: 24px 0;
  padding: 16px;
  border-radius: 16px;
  background: var(--vp-c-bg-soft);
}

.rflow-lanes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  justify-items: center;
}

.rflow-lanes span {
  padding: 5px 12px;
  border-radius: 8px;
  background: var(--vp-c-bg);
  box-shadow: 0 0 0 1px var(--vp-c-divider);
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
}

.rflow-steps {
  display: grid;
  gap: 14px;
  margin: 0;
  padding: 16px 0 8px;
  list-style: none;
  background:
    linear-gradient(var(--vp-c-gutter), var(--vp-c-gutter)) calc(100% / 6) 0 / 1px 100% no-repeat,
    linear-gradient(var(--vp-c-gutter), var(--vp-c-gutter)) 50% 0 / 1px 100% no-repeat,
    linear-gradient(var(--vp-c-gutter), var(--vp-c-gutter)) calc(500% / 6) 0 / 1px 100% no-repeat;
}

.rflow-steps > li {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  margin: 0;
}

.rflow-who {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.rflow-text {
  color: var(--vp-c-text-1);
  font-size: 13px;
  line-height: 18px;
  text-align: center;
  text-wrap: balance;
}

.rflow-send,
.rflow-own {
  position: relative;
  display: flex;
  justify-content: center;
}

.rflow-send {
  align-items: flex-end;
  padding: 0 10px 8px;
  border-bottom: 1.5px solid var(--vp-c-text-3);
}

.rflow-send .rflow-text {
  padding: 0 4px;
  background: var(--vp-c-bg-soft);
}

.rflow-send::after {
  content: "";
  position: absolute;
  right: 1px;
  bottom: -4.75px;
  width: 7px;
  height: 7px;
  border: solid var(--vp-c-text-3);
  border-width: 1.5px 1.5px 0 0;
  rotate: 45deg;
}

.rflow-send.back::after {
  right: auto;
  left: 1px;
  rotate: -135deg;
}

.rflow-own {
  justify-self: start;
  width: 66.67%;
  padding: 8px;
  border-radius: 10px;
  background: var(--vp-c-bg);
  box-shadow: 0 0 0 1px var(--vp-c-divider);
}

@media (max-width: 640px) {
  .rflow {
    padding: 12px 8px;
  }

  .rflow-lanes span {
    padding: 4px 8px;
    font-size: 12px;
  }

  .rflow-text {
    font-size: 12px;
    line-height: 16px;
  }

  .rflow-send {
    padding: 0 4px 7px;
  }
}
</style>
