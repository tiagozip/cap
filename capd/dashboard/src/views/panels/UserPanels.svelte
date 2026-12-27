<script>
import { listPanels, panelsAt } from "./panels.svelte.js";

let { siteKey, account, place } = $props();

$effect(() => {
  listPanels(siteKey);
});

const panels = $derived(panelsAt(siteKey, place));
</script>

{#if panels.length}
  {#await import("./UserPanel.svelte") then { default: UserPanel }}
    {#each panels as panel (`${panel.id}/${account}`)}
      <UserPanel {siteKey} {panel} {account} {place} />
    {/each}
  {/await}
{/if}
