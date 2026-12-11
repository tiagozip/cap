<script>
import { ScoreRing } from "../../components/cap/index.js";
import { topScore } from "./profile.js";

let { scores, class: className = "", label = "" } = $props();

const top = $derived(topScore(scores));
const all = $derived(
  [
    ["Takeover", scores?.ato],
    ["Abuse", scores?.abuse],
    ["Bot", scores?.bot],
  ]
    .filter(([, v]) => v != null)
    .map(([l, v]) => `${l} ${v}`)
    .join(", "),
);
</script>

<span class="flex w-24 shrink-0 items-center gap-2 {className}" title={all || "No scores"}>
  {#if top[1] === 0}
    <span class="ms-auto text-xs text-faint-foreground">None</span>
  {:else}
    <ScoreRing value={top[1]} label={top[0]} size="xs" />
    {#if top[1] >= 40}<span class="text-xs text-muted-foreground {label}">{top[0]}</span>{/if}
  {/if}
</span>
