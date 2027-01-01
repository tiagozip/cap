<script>
import { Dialog, Input, LoadError } from "../../components/cap/index.js";
import { loadTools } from "./tools.js";

let { open = $bindable(false) } = $props();

let data = $state.raw(null);
let query = $state("");

const load = async () => {
  data = await loadTools();
};

$effect(() => {
  if (!open) return;
  query = "";
  load();
});

const gist = (text) => text.split(/(?<=\.) /)[0];

const words = (text) => text.toLowerCase().split(/[^a-z0-9]+/);
const hit = $derived.by(() => {
  const q = words(query).filter(Boolean);
  if (!q.length) return () => true;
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
</script>

<Dialog bind:open title="MCP tools" size="lg">
  {#snippet header()}
    <p class="text-lg font-semibold" aria-hidden="true">MCP tools</p>
    <div class="find mt-3"><Input type="search" icon="search" placeholder="Search tools" aria-label="Search tools" bind:value={query} /></div>
  {/snippet}
  <div class="tools" aria-busy={!data}>
    {#if data && !data.tools.length}
      <LoadError what="the tools" onretry={load} />
    {:else if data}
      <div class="flex flex-col gap-8">
    {#if !tools.length && !groups.length}
      <p class="text-sm text-muted-foreground">Nothing matches.</p>
    {/if}
    {#if tools.length}
      <section class="flex flex-col gap-3" aria-labelledby="mcp-tools-curated">
        <h3 id="mcp-tools-curated" class="text-xs font-medium text-muted-foreground">Tools</h3>
        <ul class="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {#each tools as t (t.name)}
            <li class="flex min-w-0 flex-col gap-0.5">
              <span class="truncate text-sm font-medium" title={t.name}>{t.title}</span>
              <span class="text-xs text-pretty text-muted-foreground">{gist(t.description)}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {#if groups.length}
      <div class="grid gap-x-8 gap-y-8 sm:grid-cols-2">
        {#each groups as g (g.area)}
          <section class="flex min-w-0 flex-col gap-3" aria-labelledby="mcp-ops-{g.area}">
            <h3 id="mcp-ops-{g.area}" class="text-xs font-medium text-muted-foreground">{g.area} operations</h3>
            <ul class="flex flex-col gap-4">
              {#each g.operations as o (o.name)}
                <li class="flex min-w-0 flex-col gap-0.5">
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="truncate text-sm font-medium" title={o.name}>{o.title}</span>
                    {#if o.destructive}<span class="shrink-0 text-xs text-destructive">Needs confirm</span>{/if}
                  </span>
                  <span class="text-xs text-pretty text-muted-foreground">{gist(o.description)}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {/if}
      </div>
    {/if}
  </div>
</Dialog>

<style>
  .find {
    margin-inline-end: -2rem;
  }

  .tools {
    height: min(36rem, 100dvh - 14rem);
    overflow-y: auto;
    border-block-end: 1px solid var(--color-border);
  }
</style>
