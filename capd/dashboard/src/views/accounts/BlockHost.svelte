<script>
import { untrack } from "svelte";
import { app } from "../../lib/state.svelte.js";
import { blocker } from "./blocking.svelte.js";

let View = $state(null);

$effect(() => {
  if (!blocker.request || View) return;
  import("./BlockDialog.svelte").then((m) => {
    View = m.default;
  });
});

$effect(() => {
  app.route.tab;
  app.route.id;
  app.key?.siteKey;
  untrack(() => {
    blocker.request = null;
  });
});
</script>

{#if View && blocker.request}
  {#key blocker.request}
    <View request={blocker.request} onclose={() => (blocker.request = null)} />
  {/key}
{/if}
