<script>
import { unfold } from "./motion.js";

let { open, id, class: className = "", children } = $props();
</script>

{#if open}
  <div {id} class="grid w-full min-w-0" transition:unfold>
    <div class="min-h-0 min-w-0">
      <div class={className}>{@render children()}</div>
    </div>
  </div>
{/if}
