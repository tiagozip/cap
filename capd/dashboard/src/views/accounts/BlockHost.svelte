<script>
import { onMount, untrack } from "svelte";
import { toast } from "../../components/ui/toast.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { blocker, openBlock } from "./blocking.svelte.js";
import { lazy } from "./lazy.js";

const loadDialog = lazy(() => import("./BlockDialog.svelte"));

let View = $state(null);

onMount(() => {
  const idle = setTimeout(
    () =>
      loadDialog()
        .then((dialog) => {
          View = dialog;
        })
        .catch(() => {}),
    800,
  );
  return () => clearTimeout(idle);
});

$effect(() => {
  const { request } = blocker;
  if (!request || View) return;
  loadDialog()
    .then((dialog) => {
      View = dialog;
    })
    .catch(() => {
      if (blocker.request !== request) return;
      blocker.request = null;
      toast.error("Couldn't open the block dialog", {
        id: "block-dialog",
        lifetime: 12_000,
        action: { label: "Try again", run: () => openBlock(request) },
      });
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
