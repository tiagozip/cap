<script>
import { tick } from "svelte";
import People from "./People.svelte";

let {
  admin,
  adminForm,
  error = $bindable(),
  busy = $bindable(),
  typed = $bindable(),
  ...props
} = $props();

let frame;
let resize;
let last;
const motion = matchMedia("(prefers-reduced-motion: no-preference)");
const duration = 420;
const ease = "cubic-bezier(0.32, 0.72, 0, 1)";
const hold = () => ({ duration: motion.matches ? duration : 0 });

$effect.pre(() => {
  const switching = last !== undefined && last !== admin;
  last = admin;
  if (!switching) return;
  const height = frame.getBoundingClientRect().height;
  resize?.cancel();
  tick().then(() => {
    const active = frame.querySelector(".track > div:not([inert])");
    const target =
      active?.querySelector("input:not([readonly])") ??
      active?.querySelector("h1");
    target?.focus({ preventScroll: true });
    if (!motion.matches) return;
    resize = frame.animate(
      { height: [`${height}px`, `${frame.offsetHeight}px`] },
      { duration, easing: ease },
    );
  });
});
</script>

<div class="methods" bind:this={frame} style:--duration={`${duration}ms`} style:--ease={ease}>
  <div class="track" class:admin>
    {#if admin}
      <div class="key" out:hold>
        {@render adminForm()}
      </div>
    {:else}
      <div out:hold>
        <People {...props} bind:error bind:busy bind:typed />
      </div>
    {/if}
  </div>
</div>

<style>
  .methods {
    margin: -20px;
    padding: 20px;
    overflow: clip;
    --fade: transparent, #0002 4px, #0008 10px, #000d 16px, #000f 24px;
  }

  .methods:has(.track.admin > :global([inert])) {
    mask-image: linear-gradient(to right, var(--fade));
  }

  .methods:has(.key:global([inert])) {
    mask-image: linear-gradient(to left, var(--fade));
  }

  .track {
    position: relative;
    --step: calc(100% + 40px);
  }

  .track.admin {
    transform: translateX(calc(-1 * var(--step)));
  }

  .track > div {
    position: relative;
  }

  .track > .key {
    left: var(--step);
  }

  .track > div:global([inert]) {
    position: absolute;
    top: 0;
    width: 100%;
  }

  @media (prefers-reduced-motion: no-preference) {
    .track {
      transition: transform var(--duration) var(--ease);
    }
  }
</style>
