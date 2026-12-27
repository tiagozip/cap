<script>
import Dialog from "../../components/cap/Dialog.svelte";
import Empty from "../../components/cap/Empty.svelte";
import Input from "../../components/cap/Input.svelte";

let { open = $bindable(false), title, rows, header, row } = $props();

let query = $state("");

const filtered = $derived.by(() => {
  const q = query.trim().toLowerCase();
  if (!q) return rows ?? [];
  return (rows ?? []).filter((r) => r.name.toLowerCase().includes(q));
});
</script>

<Dialog bind:open {title} size="md" onclose={() => (query = "")}>
  <Input icon="search" type="search" placeholder="Search {title.toLowerCase()}" aria-label="Search {title.toLowerCase()}" bind:value={query} />
  <div class="-ms-2 -me-3.5 scroll-slim overflow-y-auto {!filtered.length ? 'max-sm:h-auto! max-sm:[&>div:first-child]:hidden' : ''}" style:height={rows.length > 8 ? "min(60dvh, 26rem)" : undefined}>
    {@render header()}
    <ul class="flex flex-col gap-0.5">
      {#each filtered as r (r.value)}{@render row(r)}{/each}
    </ul>
    {#if !filtered.length}
      <Empty art="search" variant="filtered">Nothing matches "{query}".</Empty>
    {/if}
  </div>
</Dialog>
