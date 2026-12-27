<script>
import { Icon } from "../../components/cap/index.js";
import { nf } from "../../lib/locale.js";
import { DECISIONS } from "./agent.js";

let { run } = $props();
const found = $derived(Object.entries(DECISIONS).filter(([id]) => run[id] > 0));
</script>

<span class="flex shrink-0 items-center gap-3 tabular-nums">
  {#each found as [id, { icon, name }] (id)}
    <span class="flex items-center gap-1.5" title={name}>
      <Icon name={icon} size={14} class={id === "block" ? "text-destructive" : "text-muted-foreground"} />
      <span class="sr-only">{name}:</span>{nf.format(run[id])}
    </span>
  {/each}
</span>
