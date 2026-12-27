<script>
import BarChart from "./BarChart.svelte";
import { fillBins } from "./profile.js";

let { series, range, height = 132, onpick } = $props();

const OUTCOMES = [
  ["allowed", "Allowed", "var(--chart-3)"],
  ["challenged", "Asked for a code", "var(--warning)"],
  ["denied", "Blocked", "var(--destructive)"],
];
const parts = $derived.by(() => {
  const active = OUTCOMES.filter(([key]) => series.some((p) => p[key]));
  return active.length === 2 ? active : OUTCOMES;
});

const bins = $derived(
  fillBins(
    series,
    range,
    parts.map(([k]) => k),
  ),
);
</script>

<BarChart {bins} bucket={range.bucket} {parts} {height} label="{parts.map(([, n]) => n).join(', ')} account events over time" {onpick} />
