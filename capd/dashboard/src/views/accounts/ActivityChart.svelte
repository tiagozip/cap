<script>
import BarChart from "./BarChart.svelte";
import { fillBins } from "./profile.js";

let {
  series,
  range,
  label = "Account activity",
  height = 112,
  onpick,
} = $props();

const PARTS = [
  ["attempts", "Attempts", "var(--chart-3)"],
  ["failed", "Failed", "var(--destructive)"],
  ["stepups", "Codes passed", "var(--success)"],
];

const parts = $derived(
  series.some((p) => p.stepups) ? PARTS : PARTS.slice(0, 2),
);
const bins = $derived(
  fillBins(
    series,
    range,
    parts.map(([k]) => k),
  ),
);
</script>

<BarChart {bins} bucket={range.bucket} {parts} stacked={false} {height} {label} {onpick} />
