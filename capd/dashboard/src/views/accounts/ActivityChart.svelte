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

const bins = $derived(
  fillBins(
    series,
    range,
    PARTS.map(([k]) => k),
  ),
);
</script>

<BarChart {bins} bucket={range.bucket} parts={PARTS} stacked={false} {height} {label} {onpick} />
