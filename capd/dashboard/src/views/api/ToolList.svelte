<script>
import { Button, Icon, Input } from "../../components/cap/index.js";
import { Collapsible, CollapsibleContent } from "../../components/ui/index.js";
import { loadTools } from "./tools.js";

let data = $state(null);
let open = $state(false);
let query = $state("");

loadTools().then((t) => {
  data = t;
});

const words = (text) => text.toLowerCase().split(/[^a-z0-9]+/);
const hit = $derived.by(() => {
  const q = words(query).filter(Boolean);
  return (t) => {
    const hay = words(`${t.title} ${t.name} ${t.description}`);
    return q.every((w) => hay.some((h) => h.startsWith(w)));
  };
});
const tools = $derived((data?.tools ?? []).filter(hit));
const groups = $derived(
  (data?.areas ?? [])
    .map((a) => ({ ...a, operations: a.operations.filter(hit) }))
    .filter((a) => a.operations.length),
);
const ops = $derived(data?.areas.flatMap((a) => a.operations) ?? []);
const reads = $derived(ops.filter((o) => !o.write).length);
</script>

{#if data?.tools.length}
  <div class="flex flex-col gap-3 py-5">
    <div class="flex items-center justify-between gap-4">
      <div class="flex min-w-0 flex-col gap-0.5">
        <p class="text-sm font-medium">Tools</p>
        <p class="text-sm text-pretty text-muted-foreground tabular-nums">
          {data.tools.length} tools for common work. Agents reach the other {ops.length} operations with Search operations and Run operation, and read-only apps can run the {reads} that only read.
        </p>
      </div>
      <Button size="sm" class="shrink-0" aria-expanded={open} aria-controls="mcp-tools" onclick={() => (open = !open)}>
        <Icon name="down" size={14} class="tools-chevron {open ? 'rotate-180' : ''}" />
        {open ? "Hide" : "Show"}
      </Button>
    </div>
    <Collapsible {open}>
      <CollapsibleContent id="mcp-tools">
      <div class="flex flex-col gap-6">
        <Input size="sm" type="search" icon="search" class="sm:max-w-xs" placeholder="Filter tools and operations" aria-label="Filter tools and operations" bind:value={query} />
        {#if !tools.length && !groups.length}
          <p class="text-sm text-muted-foreground">Nothing matches.</p>
        {/if}
        {#if tools.length}
          <section class="flex flex-col gap-2" aria-labelledby="mcp-tools-curated">
            <h3 id="mcp-tools-curated" class="text-xs font-medium text-muted-foreground">Tools</h3>
            <ul class="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
              {#each tools as t (t.name)}
                <li class="flex min-w-0 flex-col gap-0.5">
                  <span class="truncate text-sm font-medium" title={t.name}>{t.title}</span>
                  <span class="text-xs text-pretty text-muted-foreground">{t.description}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
        {#if groups.length}
          <div class="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {#each groups as g (g.area)}
              <section class="flex min-w-0 flex-col gap-2" aria-labelledby="mcp-ops-{g.area}">
                <h3 id="mcp-ops-{g.area}" class="text-xs font-medium text-muted-foreground">{g.area} operations</h3>
                <ul class="flex flex-col gap-2.5">
                  {#each g.operations as o (o.name)}
                    <li class="flex min-w-0 flex-col gap-0.5">
                      <span class="flex min-w-0 items-center gap-2">
                        <span class="truncate text-sm font-medium" title={o.name}>{o.title}</span>
                        {#if o.destructive}<span class="shrink-0 text-xs text-destructive">Needs confirm</span>{/if}
                      </span>
                      <span class="text-xs text-pretty text-muted-foreground">{o.description}</span>
                    </li>
                  {/each}
                </ul>
              </section>
            {/each}
          </div>
        {/if}
      </div>
      </CollapsibleContent>
    </Collapsible>
  </div>
{/if}

<style>
  :global(.tools-chevron) {
    transition-property: transform;
    transition-duration: 200ms;
    transition-timing-function: var(--ease-out);
  }

</style>
