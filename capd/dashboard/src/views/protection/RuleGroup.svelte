<script>
import { tick } from "svelte";
import { Button, Icon } from "../../components/cap/index.js";
import { unfold } from "../../polish/settings-c/motion.js";
import RuleRow from "./RuleRow.svelte";
import SlimCard from "./SlimCard.svelte";

let {
  group,
  hits = null,
  settings,
  aside,
  footer,
  week = false,
  whole = false,
  eager = true,
  ready = true,
} = $props();
const PAGE = 50;
const FIRST = 8;
let open = $state(false);
let shown = $state(PAGE);
const quiet = $derived(group.rows.filter((r) => r.folded).length);
const folded = $derived(quiet > 3 ? quiet : 0);
const kept = $derived(
  hits?.length && group.rows.length > PAGE * 2
    ? hits
    : whole || open || !folded
      ? group.rows
      : group.rows.filter((r) => !r.folded),
);
const matching = $derived(hits && new Set(hits));
const paged = $derived(kept.length > PAGE * 2);
const rows = $derived(
  paged ? kept.filter((r, i) => i < shown || r.changed) : kept,
);
const soon = $derived(new Set(eager ? (hits ?? rows).slice(0, FIRST) : []));
let turning = false;
const move = (node) => (turning ? unfold(node) : { duration: 0 });
const turn = async () => {
  turning = true;
  open = !open;
  await tick();
  turning = false;
};
</script>

{#snippet heading()}
  {@render aside?.()}
  {#if week}
    <span class="me-[194px] text-[13px] text-muted-foreground max-[52rem]:hidden pointer-coarse:me-[234px]!">Last 7 days</span>
  {/if}
{/snippet}

<div id="sec-{group.id}" hidden={hits?.length === 0} class="scroll-mt-16 max-md:scroll-mt-28">
  <SlimCard id="group-{group.id}" title={group.label} icon={group.icon} aside={heading}>
    <ul class="[&>li:not([hidden])~li:not([hidden])]:before:absolute [&>li]:before:inset-x-2 [&>li]:before:top-0 [&>li]:before:h-px [&>li]:before:bg-border">
      {#if ready}{#each rows as row (row.id)}<RuleRow {row} {move} {settings} eager={soon.has(row)} hidden={!!matching && !matching.has(row)} />{/each}{:else}<li aria-hidden="true" style:height="{rows.length * 51}px"></li>{/if}
    </ul>
    {#if rows.length < kept.length}
      <div class="py-1.5">
        <Button view size="sm" variant="ghost" class="-ms-2.5" onclick={() => (shown += PAGE * 2)}>Show {Math.min(PAGE * 2, kept.length - rows.length)} more<span class="font-normal text-muted-foreground tabular-nums">{rows.length} of {kept.length}</span><Icon name="down" size={14} class="text-muted-foreground" /></Button>
      </div>
    {/if}
    {#if folded && !whole}
      <div class="py-1.5">
        <Button view size="sm" variant="ghost" class="-ms-2" aria-expanded={open} onclick={turn}>{open ? "Show fewer" : `Show ${folded} more`}<Icon name="down" size={14} class="chevron text-muted-foreground {open ? 'rotate-180' : ''}" /></Button>
      </div>
    {/if}
    {@render footer?.()}
  </SlimCard>
</div>
