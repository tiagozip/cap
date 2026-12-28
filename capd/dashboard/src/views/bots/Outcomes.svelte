<script>
import { OUTCOMES } from "../../lib/catalog.svelte.js";

let { n, passed, blocked } = $props();

const parts = $derived(
  [
    ["block", blocked],
    ["fail", n - passed - blocked],
    ["allowed", passed],
  ].filter(([, count]) => count > 0),
);
</script>

<span class="flex h-full flex-col">
  {#each parts as [outcome, count] (outcome)}
    <span class="min-h-0.5" style:flex="{count} 1 0" style:background={OUTCOMES[outcome].color}></span>
  {/each}
</span>
