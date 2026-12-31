<script>
import { askDuration } from "../../lib/ui.svelte.js";
import MenuItem from "./MenuItem.svelte";

let { options, title, verb, min, units, danger = false, onpick } = $props();

const ask = async () => {
  const seconds = await askDuration({ title, verb, min, units, danger });
  if (seconds) onpick(String(seconds));
};
</script>

{#each options as [value, text] (value)}
  <MenuItem onselect={() => onpick(value)}>{text}</MenuItem>
{/each}
<MenuItem onselect={ask}>Custom...</MenuItem>
