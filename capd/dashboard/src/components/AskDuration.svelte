<script>
import { ui } from "../lib/ui.svelte.js";
import { Button, Dialog, DurationField } from "./cap/index.js";

let { ask } = $props();

let seconds = $state(ask.value ?? Math.max(43_200, ask.units?.[0][1] ?? 0));

const answer = (value) => {
  if (ui.ask === ask) ask.resolve(value);
};
</script>

<Dialog open={ui.ask === ask} title={ask.title} onclose={() => answer(null)}>
  <form id="askDuration" onsubmit={(e) => { e.preventDefault(); answer(seconds); }}>
    <DurationField autofocus units={ask.units} min={ask.min} max={ask.max} bind:value={seconds} />
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => answer(null)}>Cancel</Button>
    <Button type="submit" form="askDuration" variant={ask.danger ? "danger" : "primary"}>{ask.verb}</Button>
  {/snippet}
</Dialog>
