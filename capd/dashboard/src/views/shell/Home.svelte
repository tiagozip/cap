<script>
import { Empty, Icon, PageHeader } from "../../components/cap/index.js";
import { app } from "../../lib/state.svelte.js";
</script>

<PageHeader title="Site keys" />

{#if app.route.error}
  <p role="status" class="flex items-start gap-2 px-4 py-3.5 text-sm text-pretty text-muted-foreground md:px-5">
    <Icon name="info" size={14} class="mt-0.5 shrink-0 text-warning-ink" />
    <span>Couldn't open that key: {app.route.error}</span>
  </p>
{/if}

{#if app.keysError}
  <div class="px-4 md:px-5"><Empty art="offline" title="Couldn't load your site keys">{app.keysError}</Empty></div>
{:else if !app.keys.length}
  {#await import("./EmptyKeys.svelte") then { default: EmptyKeys }}<EmptyKeys />{/await}
{/if}
