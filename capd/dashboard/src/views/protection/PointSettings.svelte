<script>
import { Slider } from "../../components/cap/index.js";

let { weights, defaults, onchange } = $props();

const SCORES = [
  ["takeover", "Takeover score"],
  ["abuse", "Abuse score"],
  ["bot", "Bot score"],
];
const shown = $derived(
  SCORES.filter(([id]) => id !== "bot" || defaults.bot > 0),
);
</script>

{#each shown as [id, label] (id)}
  <div class="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
    <span>{label}</span>
    <span class="flex w-full items-center gap-3 sm:w-72">
      <button type="button" class="shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {weights[id] === defaults[id] ? 'invisible' : ''}" onclick={() => onchange(id, defaults[id])}>Reset to {defaults[id]}</button>
      <Slider value={weights[id]} onValueChange={(v) => onchange(id, v)} min={0} max={100} step={5} size="sm" thumbLabel="Points it adds to the {label.toLowerCase()}" />
      <output class="w-9 shrink-0 text-end tabular-nums">+{weights[id]}</output>
    </span>
  </div>
{/each}
