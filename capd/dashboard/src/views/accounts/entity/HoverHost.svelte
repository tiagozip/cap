<script>
import { card } from "./hover.svelte.js";
</script>

{#if card.used}
  {#await import("./HoverCards.svelte") then { default: Cards }}<Cards />{:catch}{/await}
{/if}
