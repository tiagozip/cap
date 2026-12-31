<script>
import { ui } from "../lib/ui.svelte.js";
import { Button, Dialog } from "./cap/index.js";
import { Toaster } from "./ui/index.js";

let held = $state(null);
let asked = $state(null);

$effect(() => {
  if (ui.confirm) held = ui.confirm;
  if (ui.ask) asked = ui.ask;
});

const answer = (c, value) => {
  if (ui.confirm === c) c.resolve(value);
};
</script>

<Toaster position="bottom-end" />

{#if asked}
  {#await import("./AskDuration.svelte") then { default: AskDuration }}
    {#key asked}<AskDuration ask={asked} />{/key}
  {/await}
{/if}

{#if held}
  {@const c = held}
  {#key c}
    <Dialog open={ui.confirm === c} title={c.title} description={c.message} onclose={() => answer(c, false)}>
      {#snippet footer()}
        <Button onclick={() => answer(c, false)}>Cancel</Button>
        <Button variant={c.danger ? "danger" : "primary"} onclick={() => answer(c, true)}>{c.confirmText}</Button>
      {/snippet}
    </Dialog>
  {/key}
{/if}
