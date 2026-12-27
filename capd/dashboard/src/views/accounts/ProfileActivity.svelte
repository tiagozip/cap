<script>
import { OUTCOMES } from "../../lib/catalog.svelte.js";
import { ANSWERS } from "../explore/fields.js";
import BarChart from "./BarChart.svelte";

let { series, name, onpick } = $props();

const parts = $derived(
  Object.keys(ANSWERS)
    .filter((id) => series.keys.includes(id))
    .map((id) => [id, ANSWERS[id][0], OUTCOMES[id].color]),
);
const bins = $derived(
  series.points.map((p) => ({
    b: p.b,
    ...Object.fromEntries(parts.map(([id]) => [id, p.parts[id] ?? 0])),
  })),
);
</script>

<BarChart {bins} bucket={series.bucket} {parts} height={112} label="Events by outcome for {name}" {onpick} />
