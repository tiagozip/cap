<script>
import { entryName, fieldName, valueText } from "./history.js";

let { detail } = $props();
</script>

<dl class="grid sm:grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 sm:gap-y-1.5 max-sm:[&>dd]:mb-1.5 text-xs [overflow-wrap:anywhere]">
  {#each detail.changes ?? [] as c (c.field)}
    <dt class="text-muted-foreground">{fieldName(c.field)}</dt>
    <dd class="[overflow-wrap:anywhere] tabular-nums">{valueText(c.from)} to {valueText(c.to)}</dd>
  {/each}
  {#each detail.added ?? [] as name (name)}
    <dt class="text-muted-foreground">Added</dt>
    <dd>{name}</dd>
  {/each}
  {#each detail.removed ?? [] as name (name)}
    <dt class="text-muted-foreground">Removed</dt>
    <dd>{name}</dd>
  {/each}
  {#each detail.changed ?? [] as r (r.name)}
    <dt class="text-muted-foreground">Changed</dt>
    <dd>{r.name}{#if r.fields?.length}<span class="text-muted-foreground">, {r.fields.join(", ")}</span>{/if}</dd>
  {/each}
  {#each detail.sample ?? [] as s, i (i)}
    <dt class="text-muted-foreground">{i ? "" : "Entries"}</dt>
    <dd class="[overflow-wrap:anywhere]">{entryName(s)}</dd>
  {/each}
  {#if detail.note}
    <dt class="text-muted-foreground">Note</dt>
    <dd>{detail.note}</dd>
  {/if}
</dl>
