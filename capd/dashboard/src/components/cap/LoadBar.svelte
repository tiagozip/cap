<script>
import { tick, untrack } from "svelte";

let { on = false, class: className = "" } = $props();

const SLOW = 600;
const PACE = "cubic-bezier(.2,.7,.3,1)";
let line = $state(null);
let shown = $state(false);
let slow = $state(false);
let run = null;

$effect(() => {
  if (!on) return;
  const timer = setTimeout(() => {
    slow = true;
  }, SLOW);
  return () => {
    clearTimeout(timer);
    slow = false;
  };
});

$effect(() => {
  if (!slow) {
    if (untrack(() => shown)) finish();
    return;
  }
  shown = !matchMedia("(prefers-reduced-motion: reduce)").matches;
});

$effect(() => {
  if (!line) return;
  run = line.animate(
    [
      { transform: "translateX(-100%)", easing: PACE },
      { transform: "translateX(-52%)", offset: 0.05, easing: PACE },
      { transform: "translateX(-24%)", offset: 0.35, easing: PACE },
      { transform: "translateX(-7%)" },
    ],
    { duration: 9000, fill: "forwards" },
  );
  return () => run?.cancel();
});

const finish = async () => {
  if (line && run) {
    const last = { duration: 100, fill: "forwards" };
    line.animate([{ transform: "translateX(0)" }], {
      ...last,
      easing: "cubic-bezier(.23,1,.32,1)",
    });
    await line.parentElement
      .animate([{ opacity: 1 }, { opacity: 0 }], {
        ...last,
        easing: "ease-out",
      })
      .finished.catch(() => {});
  }
  shown = false;
  if (!slow) return;
  await tick();
  shown = true;
};
</script>

{#if shown}
  <span class="load-bar {className}" aria-hidden="true"><span bind:this={line}></span></span>
{/if}
<span class="sr-only" role="status">{slow ? "Loading" : ""}</span>

<style>
  .load-bar {
    position: absolute;
    inset-inline: 6px;
    bottom: 0;
    height: 8px;
    pointer-events: none;
    mask-image: linear-gradient(
      90deg,
      transparent,
      #000 64px,
      #000 calc(100% - 64px),
      transparent
    );
  }

  .load-bar > span {
    position: absolute;
    inset: auto 0 0;
    height: 1px;
    transform: translateX(-100%);
    border-radius: 1px;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--foreground) 18%, transparent) calc(100% - 420px),
      color-mix(in srgb, var(--foreground) 44%, transparent)
    );
  }

  .load-bar > span::before {
    content: "";
    position: absolute;
    inset-inline: 0;
    bottom: 100%;
    height: 7px;
    background: linear-gradient(
      to top,
      color-mix(in srgb, var(--foreground) 13%, transparent),
      color-mix(in srgb, var(--foreground) 4%, transparent) 50%,
      transparent
    );
    mask-image: linear-gradient(
      90deg,
      transparent calc(100% - 240px),
      rgb(0 0 0 / 0.4) calc(100% - 90px),
      #000
    );
  }

  @media (forced-colors: active) {
    .load-bar > span {
      background: Highlight;
      forced-color-adjust: none;
    }
  }
</style>
