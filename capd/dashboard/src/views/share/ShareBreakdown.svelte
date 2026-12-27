<script>
import More from "../../components/cap/More.svelte";
import Card from "../../components/ui/card/Card.svelte";
import Ready from "../../polish/settings-c/Ready.svelte";
import { percent } from "./percent.js";

let { rows, total: known, icon, figure, onhover } = $props();

const ROW =
  "relative flex h-8 items-center gap-2 rounded-md px-2 text-sm max-sm:h-auto max-sm:min-h-8 max-sm:py-1";
const VISIBLE = 8;
const SAMPLE = Array.from({ length: VISIBLE }, (_, i) => ({
  value: `${i}`,
  name: "Country",
  n: VISIBLE - i,
}));
const fits = (list) => (list.length <= VISIBLE + 3 ? list.length : VISIBLE);

let details = $state(false);
let opened = $state(false);

const peak = $derived(Math.max(1, ...(rows ?? SAMPLE).map((r) => r.n)));
const total = $derived(
  Math.max(1, known ?? (rows ?? SAMPLE).reduce((sum, r) => sum + r.n, 0)),
);
</script>

{#snippet header()}
  <div class="flex items-center gap-2 px-2 pb-1.5 text-xs font-medium text-muted-foreground">
    <span class="me-auto">Country</span>
    <span class="w-12 text-right">Share</span>
  </div>
{/snippet}

{#snippet cells(r)}
    <span
      class="absolute inset-y-0 start-0 rounded-md bg-foreground/[0.06]"
      style:width="{Math.max(1.5, (r.n / peak) * 100)}%"
      aria-hidden="true"
    ></span>
    <span class="relative flex min-w-0 flex-1 items-center gap-2">
      {@render icon(r)}
      <span class="truncate max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]" title={r.name}>{r.name}</span>
    </span>
    <span class="relative w-12 text-right font-medium max-sm:shrink-0 tabular-nums">{percent(r.n, total)}</span>
{/snippet}

<Card variant="layered" class="min-w-0 print:break-inside-avoid" role="region" aria-label="Countries" onpointerenter={() => import("./ShareAll.svelte")}>
  <div class="flex min-h-10 items-center">
    <h2 class="px-3 pb-1 text-sm font-medium sm:px-5">Countries</h2>
  </div>

  <div class="flex flex-1 flex-col gap-4 rounded-lg bg-background p-3 lg:grid lg:min-h-72 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:items-center lg:gap-8 lg:p-5">
    {@render figure(rows)}
    <Ready data={rows} sample={SAMPLE}>
      {#snippet children(list)}
        {@render header()}
        <More more={list.length > fits(list)} label="Show all {list.length}" roll={false} onmore={() => {
          opened = true;
          details = true;
        }}>
        <ul class="flex flex-col gap-0.5">
          {#each list.slice(0, fits(list)) as r (r.value)}
            <li class={ROW} onpointerenter={() => onhover?.(r.value)} onpointerleave={() => onhover?.(null)}>{@render cells(r)}</li>
          {/each}
        </ul>
        </More>
      {/snippet}
    </Ready>
  </div>
</Card>

{#if opened}
  {#await import("./ShareAll.svelte") then { default: ShareAll }}
    {#snippet row(r)}<li class={ROW}>{@render cells(r)}</li>{/snippet}
    <ShareAll bind:open={details} title="Countries" {rows} {header} {row} />
  {/await}
{/if}
