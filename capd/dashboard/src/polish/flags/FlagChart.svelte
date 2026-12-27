<script>
import { flagAccent, flagImage, flagSide } from "../../../../src/flags.js";
import { niceScale, Plot } from "../../components/ui/chart/plot.js";
import { FLAG_VARS } from "../../lib/ui.svelte.js";

let { id } = $props();

const look = $derived(
  id
    ? {
        image: flagImage(id, 5),
        side: flagSide(id),
        ...flagAccent(id),
      }
    : {},
);
const style = $derived(
  Object.entries(id ? FLAG_VARS : {})
    .map(([key, name]) => `${name}:${look[key]}`)
    .join(";"),
);

const series = [
  { id: "allowed", color: "var(--chart-3)" },
  { id: "flagged", color: "var(--warning)" },
  { id: "blocked", color: "var(--destructive)" },
];
const rows = Array.from({ length: 48 }, (_, i) => ({
  from: i,
  to: i + 1,
  parts: [
    Math.round(620 + 250 * Math.sin(i / 5 - 1) + 50 * Math.sin(i * 2.3)),
    Math.round(24 + 14 * Math.sin(i * 1.7)),
    Math.round(42 + 24 * Math.sin(i * 1.1)),
  ],
}));
const scale = niceScale(
  Math.max(...rows.map((r) => r.parts.reduce((a, v) => a + v, 0))),
);
</script>

<div data-flag={id} {style}>
  <Plot {rows} {series} {scale} flag={id} height={132} interactive={false} label="Example chart" />
</div>
