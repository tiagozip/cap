<script>
import { prefersReducedMotion } from "svelte/motion";

let { complete = false } = $props();

const easings = [
  "cubic-bezier(0.37, 0, 0.63, 1)",
  "cubic-bezier(0.45, 0, 0.55, 1)",
  "cubic-bezier(0.65, 0, 0.35, 1)",
];

const wander = (circle) => {
  if (prefersReducedMotion.current) return;
  let rotation = 0;
  let length = 75;
  let motion;
  const step = () => {
    const nextLength = 18 + Math.random() * 54;
    const nextRotation = rotation + 45 + Math.random() * 135;
    motion = circle.animate(
      {
        rotate: [
          `${rotation - length * 1.8}deg`,
          `${nextRotation - nextLength * 1.8}deg`,
        ],
        strokeDasharray: [`${length} 100`, `${nextLength} 100`],
      },
      {
        duration: 600 + Math.random() * 600,
        easing: easings[Math.floor(Math.random() * easings.length)],
        fill: "forwards",
      },
    );
    motion.onfinish = step;
    rotation = nextRotation % 360;
    length = nextLength;
  };
  step();
  return () => {
    motion.onfinish = null;
    motion.cancel();
  };
};
</script>

{#if complete}
  <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5L10 17.5L19 7" pathLength="1" /></svg>
{:else}
  <svg data-slot="spinner" class="size-4 motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle {@attach wander} cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="75 100" class="origin-center -rotate-135 transform-fill" />
  </svg>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    path {
      stroke-dasharray: 1;
      animation: draw 180ms var(--ease-out) both;
    }
  }

  @keyframes draw {
    from { stroke-dashoffset: 1; }
  }
</style>
