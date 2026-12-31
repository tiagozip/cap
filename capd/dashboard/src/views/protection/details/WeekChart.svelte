<script>
import BarChart from "../../accounts/BarChart.svelte";
import { byDay } from "../hint.svelte.js";

let { row, height = 130 } = $props();
const DAY = 86_400_000;
const PARTS = [["n", "Matches", "var(--chart-3)"]];
const load = row.week;
const start = Date.now() - 7 * DAY;
let days = $state.raw(null);
let failed = $state(false);

Promise.resolve(load()).then(
  (series) => {
    failed = !series?.length;
    if (!failed)
      days = byDay(series).map((n, i) => ({ b: start + i * DAY, n }));
  },
  () => {
    failed = true;
  },
);
</script>

{#if !failed}
<div style:height="{height + 38}px">
  {#if days}
    <BarChart bins={days} parts={PARTS} bucket={DAY} {height} label="{row.title} by day" />
  {/if}
</div>
{/if}
