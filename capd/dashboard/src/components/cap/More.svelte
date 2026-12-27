<script>
import { unroll } from "../../polish/settings-c/motion.js";
import Icon from "../Icon.svelte";

let {
  more = false,
  onmore,
  label = "Show more",
  busy = false,
  roll = true,
  children,
  class: className = "",
  ...rest
} = $props();

let box = $state(null);
const press = () => {
  if (busy) return;
  if (roll) unroll(box, onmore);
  else onmore();
};
</script>

<div class="relative min-w-0 {className}">
  <div bind:this={box} class="min-w-0" class:fading={more}>{@render children()}</div>
  {#if more}
    <button type="button" class="group absolute inset-x-0 bottom-0 z-1 flex cursor-pointer items-end justify-center rounded-md pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden h-8 pointer-coarse:h-11" aria-label={label} title={label} aria-busy={busy} onclick={press} {...rest}>
      <Icon name="down" size={18} class="text-muted-foreground [@media(hover:hover)]:group-hover:text-foreground {busy ? 'opacity-40' : ''}" />
    </button>
  {/if}
</div>

<style>
  .fading {
    padding-bottom: 2rem;
    mask-image: linear-gradient(to top, transparent 1.5rem, #000 min(6rem, 65%));
  }
</style>
