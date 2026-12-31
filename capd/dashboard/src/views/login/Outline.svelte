<script>
import { prefersReducedMotion, Tween } from "svelte/motion";
import Cap from "./Cap.svelte";

let { across = null, sewn = 0, mood = null, parade = false } = $props();

const ROUND = 34;
const GAP = 12;

let box = $state();
let hat = $state();

const thread = new Tween(0, {
  duration: 200,
  easing: (t) => 1 - (1 - t) ** 3,
});

$effect(() => {
  thread.set(sewn, prefersReducedMotion.current ? { duration: 0 } : undefined);
});

const outline = $derived.by(() => {
  if (!box?.width || !hat?.width) return null;
  const { width: w, height: h } = box;
  const unit = across ? w / across : 1;
  const thick = Math.max(0.6, unit);
  const edge = thick / 2;
  const r = ROUND * unit - edge;
  const gap = hat.width / 2 + GAP * unit;
  const run = (sweep) => {
    const x = (n) => (sweep ? n : w - n);
    const turn = `A${r} ${r} 0 0 ${sweep}`;
    return `M${x(w / 2 + gap)} ${edge}H${x(w - edge - r)}${turn} ${x(w - edge)} ${edge + r}V${h - edge - r}${turn} ${x(w - edge - r)} ${h - edge}H${w / 2}`;
  };
  return { sides: [run(1), run(0)], thick };
});
</script>

<div class="contents">
  <div class="pointer-events-none absolute inset-0" bind:contentRect={box}>
    {#if outline}
      <svg class="size-full overflow-visible" aria-hidden="true" data-mood={mood} style:stroke-width={outline.thick}>
        {#each outline.sides as d}
          <path {d} />
          {#if thread.current}<path class="thread" {d} pathLength="1" stroke-dasharray={mood === "busy" ? null : `${thread.current} 2`} />{/if}
        {/each}
      </svg>
    {/if}
  </div>
  <div class="perch" bind:contentRect={hat}>
    {#if parade}
      <a class="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring" href="https://trycap.dev" target="_blank" rel="noopener" referrerpolicy="origin" aria-label="Cap website">
        <Cap {parade} wrong={mood === "wrong"} />
      </a>
    {:else}
      <Cap wrong={mood === "wrong"} />
    {/if}
  </div>
</div>

<style>
  path {
    fill: none;
    stroke: var(--input);
    stroke-linecap: round;
  }

  :global(.dark) path:not(.thread) {
    stroke: var(--border);
  }

  .thread {
    stroke: #1a9dfa;
  }

  [data-mood="wrong"] .thread {
    stroke: var(--destructive);
  }

  .perch {
    --cap-fill: #1a9dfa;
    --cap-soft: rgb(0 50 130 / 0.45);
    position: absolute;
    top: calc(var(--cap) * -0.29);
    left: 50%;
    width: var(--cap);
    margin-left: calc(var(--cap) * -0.47);
  }

  @media (prefers-reduced-motion: no-preference) {
    .thread {
      transition: stroke 160ms ease-out;
    }

    [data-mood="busy"] .thread {
      stroke-dasharray: 0.25 0.75;
      animation: run 1s linear infinite;
    }
  }

  @keyframes run {
    to {
      stroke-dashoffset: -1;
    }
  }
</style>
