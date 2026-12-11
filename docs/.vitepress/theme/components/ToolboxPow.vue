<script setup>
import { inject, onBeforeUnmount, onMounted, ref } from "vue";

defineProps({ t: { type: Object, required: true }, lp: { type: String, default: "" } });

const wall = inject("tbWall");
const hex = "0123456789abcdef";
const size = 7;
const at = (n) => 14 + n * 12;

const make = (start) => {
  let x = start >>> 0 || 1;
  const rnd = (n) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x % n;
  };
  const seed = Array.from({ length: 8 }, () => rnd(16));
  const reg = () => `r${rnd(8)}`;
  const lines = Array.from({ length: 7 }, (_, i) => {
    if (i === 6) return ["br", "start, 1/2"];
    const k = rnd(10);
    if (k < 3) return [["mulor", "mulxor", "muladd"][k], `${reg()}, [${reg()}], ${[1, 9, 33][rnd(3)]}`];
    if (k < 7) return [["add", "sub", "xor", "or"][k - 3], `${reg()}, ${reg()}`];
    return [k === 9 ? "shl" : "ror", `${reg()}, ${1 + rnd(63)}`];
  });

  const walk = () => {
    const pts = [[0, 1 + rnd(size - 2)]];
    const used = new Set([pts[0].join()]);
    for (let s = 0; s < 8; s++) {
      const [cx, cy] = pts.at(-1);
      const horiz = s % 2 === 0;
      const options = [];
      for (let d = -size + 1; d < size; d++) {
        if (Math.abs(d) < 2) continue;
        const nx = horiz ? cx + d : cx;
        const ny = horiz ? cy : cy + d;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const cells = Array.from({ length: Math.abs(d) }, (_, k) => {
          const step = Math.sign(d) * (k + 1);
          return horiz ? `${cx + step},${cy}` : `${cx},${cy + step}`;
        });
        if (cells.some((c) => used.has(c))) continue;
        options.push([nx, ny, cells]);
      }
      if (!options.length) return null;
      const [nx, ny, cells] = options[rnd(options.length)];
      for (const c of cells) used.add(c);
      pts.push([nx, ny]);
    }
    return pts;
  };

  const fits = (pts) => {
    if (!pts) return false;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [ex, ey] = pts.at(-1);
    if (Math.max(...xs) - Math.min(...xs) < 5 || Math.max(...ys) - Math.min(...ys) < 4 || ex < 4) return false;
    return pts.slice(0, -1).every(([px, py], i) => {
      const [qx, qy] = pts[i + 1];
      return !((py === ey && Math.max(px, qx) > ex) || (qy === ey && qx > ex) || (px === qx && px > ex && Math.min(py, qy) <= ey && Math.max(py, qy) >= ey));
    });
  };
  let pts = walk();
  while (!fits(pts)) pts = walk();
  const segs = pts.slice(1).map(([bx, by], i) => `M${at(pts[i][0])} ${at(pts[i][1])}H${at(bx)}V${at(by)}`);
  const [sx, sy] = pts[0];
  const [ex, ey] = pts.at(-1);
  return {
    seed,
    lines,
    segs,
    nodes: pts.slice(1, -1).map(([a, b]) => [at(a), at(b)]),
    lead: `M0 ${at(sy)}H${at(sx)}`,
    tail: `M${at(ex)} ${at(ey)}H${at(size - 1) + 14}`,
    start: [at(sx), at(sy)],
    end: [at(ex), at(ey)],
  };
};

const dots = Array.from({ length: size * size }, (_, n) => [at(n % size), at(Math.floor(n / size))]);

const gen = ref(0);
const prog = ref(make(0x2545f491));
const spin = ref(0);
const art = ref(null);
const die = ref(null);
let lastRoll = 0;
let timer = 0;
let io;

const roll = () => {
  const now = performance.now();
  if (now - lastRoll < 650) return;
  lastRoll = now;
  prog.value = make(crypto.getRandomValues(new Uint32Array(1))[0]);
  gen.value += 1;
  spin.value += 1;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  die.value?.animate?.([{ transform: "translateY(0)" }, { transform: "translateY(9px)", offset: 0.28 }, { transform: "translateY(0)" }], {
    duration: 620,
    easing: "cubic-bezier(0.23, 1, 0.32, 1)",
  });
};

const stopHover = () => {
  clearInterval(timer);
  timer = 0;
};

const enter = (e) => {
  if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  roll();
  stopHover();
  timer = setInterval(roll, 2400);
};

onMounted(() => {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (art.value.getBoundingClientRect().top < innerHeight * 0.6) return;
  io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      gen.value += 1;
    },
    { threshold: 0.55 },
  );
  io.observe(art.value);
});

onBeforeUnmount(() => {
  stopHover();
  io?.disconnect();
});
</script>

<template>
  <article class="cell tb-c-pow">
    <div ref="art" class="tb-art pw-art" @pointerenter="enter" @pointerleave="stopHover">
      <div class="pw-stage" aria-hidden="true">
        <div class="tb-iso pw-base">
          <div class="tb-iso-slab" :style="{ '--iso-walls': wall(9) }">
            <svg viewBox="0 0 100 100" class="pw-etch">
              <path v-for="n in 9" :key="n" :d="`M${n * 10} 0V100M0 ${n * 10}H100`" />
            </svg>
          </div>
        </div>
        <div ref="die" class="pw-lift">
          <div class="tb-iso pw-die">
            <div class="tb-iso-slab" :style="{ '--iso-walls': wall(13) }">
              <svg viewBox="0 0 100 100" class="pw-svg">
                <circle v-for="([cx, cy], n) in dots" :key="n" class="pw-dot" :cx="cx" :cy="cy" r="1.2" />
                <Transition name="pw-run" :duration="{ enter: 1500, leave: 220 }">
                  <g :key="gen" class="pw-prog">
                    <path class="pw-lead" :d="prog.lead" pathLength="1" />
                    <path v-for="(d, j) in prog.segs" :key="j" class="pw-seg" :d="d" pathLength="1" :style="{ '--j': j }" />
                    <path class="pw-tail" :d="prog.tail" pathLength="1" />
                    <circle class="pw-pad" :cx="prog.start[0]" :cy="prog.start[1]" r="2.8" />
                    <circle v-for="([cx, cy], j) in prog.nodes" :key="`n${j}`" class="pw-node" :cx="cx" :cy="cy" r="2" :style="{ '--j': j }" />
                    <circle class="pw-pad pw-out" :cx="prog.end[0]" :cy="prog.end[1]" r="2.8" />
                  </g>
                </Transition>
              </svg>
            </div>
          </div>
        </div>
      </div>
      <div class="pw-slip">
        <button type="button" class="pw-head" :aria-label="`hashwx_make(0x${prog.seed.map((d) => hex[d]).join('')})`" @click="roll">
          <code aria-hidden="true"
            >hashwx_make(0x<span class="pw-seed"
              ><span v-for="(d, i) in prog.seed" :key="i" class="pw-digit" :style="{ '--v': d, '--i': i }"
                ><span class="pw-strip"><span v-for="g in hex" :key="g">{{ g }}</span></span></span
              ></span
            >)</code
          >
          <svg class="pw-reroll" :style="{ '--turn': spin }" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M13.5 8a5.5 5.5 0 1 1-1.61-3.89" />
            <path d="M12.5 1.75v2.75h-2.75" />
          </svg>
        </button>
        <div class="pw-lines" aria-hidden="true">
          <div v-for="(l, j) in prog.lines" :key="j" class="pw-line" :style="{ '--j': j }">
            <Transition name="pw-ln">
              <code :key="gen" :class="{ br: l[0] === 'br' }"
                ><i>{{ j + 1 }}</i><b>{{ l[0].padEnd(7, " ") }}</b>{{ l[1] }}</code
              >
            </Transition>
          </div>
        </div>
      </div>
    </div>
    <div class="tb-copy">
      <h3>{{ t.cellPowTitle }}</h3>
      <p>{{ t.cellPowBody }}</p>
      <a class="text-link small" :href="`${lp}/guide/hashwx.html`">HashWX</a>
    </div>
  </article>
</template>

<style>
#homev2 .cell.tb-c-pow .pw-art {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 0 26px;
}
#homev2 .cell.tb-c-pow .pw-stage {
  --pw: min(228px, 66cqw);
  --pw-y: calc(var(--pw) * -0.1 - 4px);
  position: relative;
  flex: none;
  height: calc(var(--pw) * 0.72 + 76px);
  margin: auto 0;
}
#homev2 .cell.tb-c-pow .pw-base {
  --iso: var(--pw);
  --iso-tint: #7f849c;
  left: calc(50% - var(--pw) / 2);
  top: calc(var(--pw-y) + var(--pw) * 0.41 + 68px - var(--pw) / 2);
}
#homev2 .cell.tb-c-pow .pw-base .tb-iso-slab {
  --iso-body: #313244;
}
#homev2 .cell.tb-c-pow .pw-etch {
  fill: none;
  stroke: #fff;
  stroke-width: 0.4;
  opacity: 0.12;
}
#homev2 .cell.tb-c-pow .pw-lift {
  position: absolute;
  inset: 0;
}
#homev2 .cell.tb-c-pow .pw-die {
  --iso: calc(var(--pw) * 0.76);
  --iso-tint: #89b4fa;
  left: calc(50% - var(--iso) / 2);
  top: calc(var(--pw-y) + var(--pw) * 0.41 + 28px - var(--iso) / 2);
}
#homev2 .cell.tb-c-pow .pw-svg {
  overflow: visible;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}
#homev2 .cell.tb-c-pow .pw-dot {
  fill: #11111b40;
}
#homev2 .cell.tb-c-pow .pw-seg,
#homev2 .cell.tb-c-pow .pw-lead,
#homev2 .cell.tb-c-pow .pw-tail {
  stroke: #11111b;
  stroke-width: 2.4;
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
}
#homev2 .cell.tb-c-pow .pw-lead,
#homev2 .cell.tb-c-pow .pw-tail {
  stroke: #11111b8c;
}
#homev2 .cell.tb-c-pow .pw-node {
  fill: #89b4fa;
  stroke: #11111b;
  stroke-width: 1.5;
}
#homev2 .cell.tb-c-pow .pw-pad {
  fill: #11111b;
}
#homev2 .cell.tb-c-pow .pw-slip {
  position: relative;
  padding: 0 28px;
}
#homev2 .cell.tb-c-pow .pw-head {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 44px;
  box-shadow: 0 1px 0 var(--tb-line);
  cursor: pointer;
}
#homev2 .cell.tb-c-pow .pw-head:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
}
#homev2 .cell.tb-c-pow .pw-head code {
  color: var(--text);
  line-height: 18px;
}
#homev2 .cell.tb-c-pow .pw-seed {
  display: inline-flex;
  vertical-align: top;
  color: #89b4fa;
}
#homev2 .cell.tb-c-pow .pw-digit {
  display: inline-block;
  height: 18px;
  overflow: hidden;
}
#homev2 .cell.tb-c-pow .pw-strip {
  display: flex;
  flex-direction: column;
  transform: translateY(calc(var(--v) * -18px));
}
#homev2 .cell.tb-c-pow .pw-reroll {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-secondary);
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  transform: rotate(calc(var(--turn) * 360deg));
}
#homev2 .cell.tb-c-pow .pw-lines {
  display: grid;
  padding-top: 14px;
}
#homev2 .cell.tb-c-pow .pw-line {
  display: grid;
}
#homev2 .cell.tb-c-pow .pw-line code {
  grid-area: 1 / 1;
  display: block;
  line-height: 1.85;
  color: var(--text-secondary);
}
#homev2 .cell.tb-c-pow .pw-line i {
  display: inline-block;
  width: 2.5ch;
  font-style: normal;
  color: var(--text-faint);
}
#homev2 .cell.tb-c-pow .pw-line b {
  font-weight: 400;
  color: var(--text);
}
#homev2 .cell.tb-c-pow .pw-line code.br b {
  color: #89b4fa;
}
@media (prefers-reduced-motion: no-preference) {
  #homev2 .cell.tb-c-pow .pw-run-enter-active .pw-seg {
    transition: stroke-dashoffset 150ms linear calc(var(--j) * 150ms + 150ms);
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-active .pw-lead {
    transition: stroke-dashoffset 150ms linear;
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-active .pw-tail {
    transition: stroke-dashoffset 150ms linear 1350ms;
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-active .pw-node {
    transition: opacity 120ms ease-out calc(var(--j) * 150ms + 300ms);
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-active .pw-out {
    transition: opacity 160ms ease-out 1300ms;
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-from :is(.pw-seg, .pw-lead, .pw-tail) {
    stroke-dashoffset: 1;
  }
  #homev2 .cell.tb-c-pow .pw-run-enter-from :is(.pw-node, .pw-out) {
    opacity: 0;
  }
  #homev2 .cell.tb-c-pow .pw-run-leave-active {
    transition: opacity 200ms ease-in;
  }
  #homev2 .cell.tb-c-pow .pw-run-leave-to {
    opacity: 0;
  }
  #homev2 .cell.tb-c-pow .pw-strip {
    transition: transform 900ms var(--tb-move) calc(var(--i) * 40ms);
  }
  #homev2 .cell.tb-c-pow .pw-reroll {
    transition: transform 700ms var(--tb-ease);
  }
  #homev2 .cell.tb-c-pow .pw-ln-enter-active {
    transition:
      opacity 240ms ease-out calc(var(--j) * 150ms + 150ms),
      filter 240ms ease-out calc(var(--j) * 150ms + 150ms),
      transform 320ms var(--tb-ease) calc(var(--j) * 150ms + 150ms);
  }
  #homev2 .cell.tb-c-pow .pw-ln-leave-active {
    transition:
      opacity 160ms ease-in,
      filter 160ms ease-in,
      transform 160ms ease-in;
  }
  #homev2 .cell.tb-c-pow .pw-ln-enter-from {
    opacity: 0;
    filter: blur(4px);
    transform: translateX(-6px);
  }
  #homev2 .cell.tb-c-pow .pw-ln-leave-to {
    opacity: 0;
    filter: blur(4px);
  }
}
@media (hover: hover) {
  #homev2 .cell.tb-c-pow .pw-head:hover .pw-reroll {
    stroke: var(--text);
  }
}
</style>
