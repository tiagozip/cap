<script>
import { untrack } from "svelte";
import { LONGEST, splitDuration, UNITS } from "../../lib/duration.js";
import Input from "./Input.svelte";
import Select from "./Select.svelte";

let {
  value = $bindable(),
  units = UNITS,
  min = units[0][1],
  max = LONGEST,
  id,
  size = "md",
  autofocus = false,
  class: className = "",
  onchange,
} = $props();

const first = untrack(() => splitDuration(value, units));
let count = $state(String(first.count));
let unit = $state(first.unit);
let input = $state(null);

const sizeOf = (name) => units.find(([u]) => u === name)[1];
const fit = (n) => Math.min(max, Math.max(min, n));

const update = () => {
  const step = units[0][1];
  const seconds = Math.round((Number(count) * sizeOf(unit)) / step) * step;
  if (!(seconds > 0)) return;
  value = fit(seconds);
  onchange?.(value);
};

const settle = () => {
  ({ count, unit } = splitDuration(value, units));
  count = String(count);
};

$effect(() => {
  if (!autofocus || !input) return;
  input.focus();
  input.select();
});
</script>

<div class="flex items-center gap-2 {className}">
  <Input bind:ref={input} {id} {size} class="w-24" inputmode="decimal" autocomplete="off" aria-label="How many {unit}" bind:value={count} oninput={update} onblur={settle} />
  {#if units.length > 1}
    <Select {size} aria-label="Unit" class="min-w-28" bind:value={unit} options={units.map(([u]) => [u, u.replace(/^./, (c) => c.toUpperCase())])} onchange={update} />
  {:else}
    <span class="text-sm text-muted-foreground">{unit}</span>
  {/if}
</div>
