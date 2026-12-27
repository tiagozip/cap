<script>
import Cap from "../../views/login/Cap.svelte";

let { fill = 0, reveal = false } = $props();

let shown = $state(reveal ? 0 : fill);

$effect(() => {
  const next = fill;
  const frame = requestAnimationFrame(() => {
    shown = next;
  });
  return () => cancelAnimationFrame(frame);
});
</script>

<div class="setup-cap relative" aria-hidden="true">
  <Cap />
  <div class="blue absolute inset-0" style:--fill={shown}><Cap /></div>
</div>

<style>
  .setup-cap {
    width: var(--cap);
  }

  .blue {
    --cap-fill: #1a9dfa;
    --cap-soft: rgb(0 50 130 / 0.45);
    clip-path: inset(-10% calc(100% - var(--fill) * 100%) -10% 0);
  }

  @media (prefers-reduced-motion: no-preference) {
    .blue {
      transition: clip-path 450ms var(--ease-out);
    }
  }
</style>
