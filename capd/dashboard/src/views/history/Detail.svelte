<script>
import { fieldName, valueText } from "./history.js";

let { detail, class: className = "" } = $props();
</script>

<dl class="grid grid-cols-[minmax(0,6rem)_minmax(0,1fr)] sm:grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs [overflow-wrap:anywhere] {className}">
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
  {#if detail.revision}
    <dt class="text-muted-foreground">Revision</dt>
    <dd class="tabular-nums">{detail.revision}</dd>
  {/if}
  {#each detail.sample ?? [] as s, i (i)}
    <dt class="text-muted-foreground">{i ? "" : "Entries"}</dt>
    <dd class="[overflow-wrap:anywhere]">{typeof s === "string" ? s : `${s.kind} ${s.value}`}</dd>
  {/each}
  {#if detail.note}
    <dt class="text-muted-foreground">Note</dt>
    <dd>{detail.note}</dd>
  {/if}
</dl>
