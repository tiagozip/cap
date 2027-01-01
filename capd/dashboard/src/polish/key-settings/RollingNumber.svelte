<script>
import { cubicOut } from "svelte/easing";
import { calm } from "../settings-c/motion.js";

let { value } = $props();

const digits = $derived(
  [...String(value)].map((d, i, all) => ({
    place: all.length - i,
    digit: Number(d),
  })),
);

const widen = (node) => {
  const width = node.offsetWidth;
  return {
    duration: calm() ? 0 : 240,
    easing: cubicOut,
    css: (t) => `width:${t * width}px;opacity:${t}`,
  };
};
</script>

<span class="sr-only">{value}</span>
<span class="roll" aria-hidden="true">{#each digits as { place, digit } (place)}<span class="reel" transition:widen><span class="strip" style:translate="0 {digit * -10}%">{#each { length: 10 } as _, n (n)}<span class:off={n !== digit}>{n}</span>{/each}</span></span>{/each}</span>

<style>
  .roll {
    display: inline-flex;
    vertical-align: bottom;
    font-variant-numeric: tabular-nums;
  }

  .reel {
    height: 1lh;
    overflow: clip;
  }

  .strip {
    display: flex;
    flex-direction: column;
  }

  .strip > span {
    height: 1lh;
  }

  .off {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .strip {
      transition: translate 420ms cubic-bezier(0.3, 1.15, 0.4, 1);
    }

    .strip > span {
      transition: opacity 240ms var(--ease-out);
    }
  }
</style>
