<script>
import { tick, untrack } from "svelte";
import { startingValues } from "../../../../src/account/panel-tree.js";
import { Button } from "../../components/cap/index.js";
import PanelNodes from "./PanelNodes.svelte";

let { node, view } = $props();

let values = $state(untrack(() => startingValues(node.items)));
let form = $state();
const errors = $derived(view.source === node.submit ? view.errors : {});

async function submit(e) {
  e.preventDefault();
  await view.press(node.submit, $state.snapshot(values));
  await tick();
  form?.querySelector("[aria-invalid=true]")?.focus();
}
</script>

<form bind:this={form} class={node.inline ? "flex min-w-0 flex-wrap items-end gap-2" : "flex min-w-0 max-w-lg flex-col gap-4"} novalidate onsubmit={submit}>
  <PanelNodes nodes={node.items} {view} {values} {errors} class={node.inline ? "min-w-40 flex-1 gap-2" : "gap-4"} />
  <Button type="submit" size={node.inline ? undefined : "sm"} class="self-start {node.inline ? 'self-end' : ''}" variant={node.submit.style} loading={view.busy === node.submit} disabled={!!view.busy && view.busy !== node.submit}>{node.submit.label}</Button>
</form>
