<script>
import { tick, untrack } from "svelte";
import { startingValues } from "../../../../src/account/panel-tree.js";
import { Button, Dialog } from "../../components/cap/index.js";
import PanelNodes from "./PanelNodes.svelte";

let { view } = $props();
const modal = $derived(view.modal);
const formId = $props.id();

let values = $state(untrack(() => startingValues(view.modal.body)));
let shown = untrack(() => view.modal);
let form = $state();

$effect.pre(() => {
  if (modal === shown) return;
  shown = modal;
  values = startingValues(modal.body);
});

async function submit(e) {
  e.preventDefault();
  if (!modal.submit) return;
  await view.press(modal.submit, $state.snapshot(values));
  await tick();
  form?.querySelector("[aria-invalid=true]")?.focus();
}
</script>

<Dialog bind:open={view.open} guard size="md" title={modal.title} description={modal.text}>
  <form bind:this={form} id={formId} class="flex flex-col gap-4 pb-1" novalidate onsubmit={submit}>
    {#if modal.body?.length}<PanelNodes nodes={modal.body} {view} {values} class="gap-4" />{/if}
    {#if view.problem}<p class="text-sm text-destructive" role="alert">{view.problem}</p>{/if}
  </form>
  {#snippet footer()}
    {#if modal.submit}
      <Button onclick={() => (view.open = false)}>Cancel</Button>
      <Button type="submit" form={formId} variant={modal.submit.style === "danger" ? "danger" : "primary"} loading={view.busy === modal.submit}>{modal.submit.label}</Button>
    {:else}
      <Button onclick={() => (view.open = false)}>Close</Button>
    {/if}
  {/snippet}
</Dialog>
