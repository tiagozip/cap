<script>
import { durationText, unitsFrom } from "../../lib/duration.js";
import { unfold } from "../../polish/settings-c/motion.js";
import DurationField from "./DurationField.svelte";
import Segmented from "./Segmented.svelte";
import Select from "./Select.svelte";

let {
  value = $bindable(),
  options,
  as = "select",
  scale = 1,
  units = unitsFrom(Math.max(60, scale)),
  min,
  max,
  start = 43_200,
  label,
  name = (text) => text,
  size = "md",
  id,
  class: className = "",
  onchange,
  ...rest
} = $props();

const CUSTOM = "custom";
let typed = $state(null);

const known = $derived(options.some(([v]) => String(v) === String(value)));
const custom = $derived(
  typed === null ? !known : String(typed) === String(value),
);
const listed = $derived([
  ...options,
  [
    CUSTOM,
    custom && as === "select"
      ? name(durationText(Number(value) * scale))
      : "Custom",
  ],
]);

const set = (next) => {
  value = next;
  onchange?.(next);
};

const pick = (next) => {
  if (next !== CUSTOM) {
    typed = null;
    return set(next);
  }
  if (custom) return;
  const from = Number(value) > 0 ? Number(value) : Math.max(1, start / scale);
  typed = typeof options[0][0] === "string" ? String(from) : from;
  set(typed);
};

const type = (seconds) => {
  const next = seconds / scale;
  typed = typeof options[0][0] === "string" ? String(next) : next;
  set(typed);
};
</script>

<div class="flex min-w-0 flex-col">
  {#if as === "segmented"}
    <Segmented {label} {size} class={className} options={listed} bind:value={() => (custom ? CUSTOM : value), pick} />
  {:else}
    <Select {id} {size} class={className} options={listed} aria-label={label} bind:value={() => (custom ? CUSTOM : value), pick} {...rest} />
  {/if}
  {#if custom}
    <div class="grid" transition:unfold>
      <div class="min-h-0"><DurationField class="pt-2" {size} {units} {min} {max} bind:value={() => Number(value) * scale, type} /></div>
    </div>
  {/if}
</div>
