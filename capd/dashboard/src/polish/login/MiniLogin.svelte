<script>
import Outline from "../../views/login/Outline.svelte";
import { fieldLines as lines } from "./field.js";

let { vw, vh, ink = null, solid = false, card = false } = $props();

const width = $derived(Math.min(360, vw - 40));
const top = $derived(Math.max(32, (vh - 320) * 0.5));
const inkClass = $derived(
  ink === "light"
    ? "bg-white/85"
    : ink === "dark"
      ? "bg-black/75"
      : "bg-muted-foreground/50",
);
const px = (n) => `calc(var(--px) * ${n})`;
</script>

<div class="mini pointer-events-none absolute inset-0" class:plain={!card} style:--px="calc(100cqw / {vw})" aria-hidden="true">
  {#if !card}
    <svg class="lines absolute inset-0 size-full" viewBox="0 0 1600 960" preserveAspectRatio="xMidYMid slice">
      {#each lines as d, i}<path class:strong={i % 5 === 2} {d} />{/each}
    </svg>
  {/if}
  <div class="form absolute left-1/2 flex -translate-x-1/2 flex-col" class:card style:--cap={px(48)} style:top={px(top)} style:width={px(width)} style:padding="{px(card ? 24 : 42)} {px(24)} {px(24)}">
    {#if card}
      <img src="./public/logo-small.webp" alt="" class="logo self-center" />
    {:else}
      <Outline across={width} />
    {/if}
    <span class="bar title self-center bg-foreground/80"></span>
    <span class="bar bg-foreground/60" style:width={px(64)}></span>
    <span class="field border border-input bg-background"></span>
    <span class="field bg-brand"></span>
    <div class="links absolute inset-x-0 top-full flex flex-col" class:solid>
      <span class="nav flex justify-between">
        <span class="bar {inkClass}" style:width={px(28)}></span>
        <span class="bar {inkClass}" style:width={px(88)}></span>
      </span>
    </div>
  </div>
</div>

<style>
  .plain {
    background: var(--sidebar);
  }

  .lines {
    mask-image: radial-gradient(ellipse 75% 70% at 50% 50%, #000 25%, transparent 100%);
  }

  .lines path {
    fill: none;
    stroke: color-mix(in oklab, var(--foreground) 7%, transparent);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .lines .strong {
    stroke: color-mix(in oklab, var(--foreground) 12%, transparent);
  }

  .form {
    border-radius: calc(var(--px) * 34);
    corner-shape: round;
  }

  .form.card {
    background: var(--background);
  }

  .logo {
    width: calc(var(--px) * 36);
    margin-bottom: calc(var(--px) * 12);
  }

  .bar {
    height: calc(var(--px) * 7);
    border-radius: calc(var(--px) * 3);
  }

  .title {
    width: calc(var(--px) * 120);
    height: calc(var(--px) * 12);
    margin-block: calc(var(--px) * 8) calc(var(--px) * 24);
  }

  .field {
    height: calc(var(--px) * 40);
    margin-top: calc(var(--px) * 12);
    border-radius: calc(var(--px) * 10);
    corner-shape: round;
  }

  .links {
    gap: calc(var(--px) * 16);
    padding: calc(var(--px) * 20) calc(var(--px) * 24);
  }

  .card .links {
    padding-inline: 0;
  }

  .nav {
    padding-inline: calc(var(--px) * 12);
  }

  .solid .nav {
    padding-block: calc(var(--px) * 16);
    border-radius: calc(var(--px) * 12);
    background: var(--background);
  }
</style>
