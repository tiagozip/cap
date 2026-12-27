<script>
import {
  groupRows,
  niceScale,
  Plot,
  spanLabel,
  strideFor,
  sumRows,
  TipBody,
  timeTicks,
} from "../../components/ui/chart/plot.js";
import { OUTCOMES } from "../../lib/catalog.svelte.js";
import { locale } from "../../lib/locale.js";
import { allowedOf, rejectedOf } from "./tally.js";

let {
  series,
  bucket,
  onpick,
  active = null,
  picked = null,
  pickedTo = null,
  height = 180,
} = $props();

const SETS = [
  { id: "pass", value: allowedOf },
  { id: "flagged", value: (b) => b.flagged },
  { id: "block", value: (b) => b.blocked },
  { id: "fail", value: rejectedOf },
  { id: "limit", value: (b) => b.limited },
  { id: "challenge", value: (b) => b.challenged ?? 0 },
].map((s) => ({
  ...s,
  label: OUTCOMES[s.id === "pass" ? "allowed" : s.id].label,
  color: OUTCOMES[s.id].color,
}));

let hover = $state(null);
let brush = $state(null);
let width = $state(0);

const stride = $derived(strideFor(series.length, bucket, width));
const span = $derived(bucket * stride);
const view = $derived(groupRows(series, bucket, stride, sumRows));
const kept = $derived(
  SETS.filter(
    (s) =>
      (!active || active === s.id) &&
      (s.id !== "challenge" || active || series.some((b) => b.challenged)),
  ),
);
const bars = $derived(
  view.map((b, i) => {
    const parts = kept.map((s) => s.value(b));
    return {
      b: b.b,
      end: b.end,
      from: view[0].b + i * span,
      to: view[0].b + (i + 1) * span,
      parts,
      total: parts.reduce((a, v) => a + v, 0),
      live: b.end > Date.now(),
    };
  }),
);
const scale = $derived(
  niceScale(Math.max(0, ...bars.map((r) => r.total)), height > 150 ? 5 : 4),
);
const ticks = $derived(timeTicks(view, bucket, width));

const selected = $derived.by(() => {
  if (picked == null) return null;
  const from = bars.findIndex((r) => picked >= r.b && picked < r.end);
  if (from < 0) return null;
  const to = bars.findLastIndex((r) => r.b < (pickedTo ?? r.b + 1));
  return [from, Math.max(from, pickedTo == null ? from : to)];
});

const labelOf = (from, to = from) =>
  spanLabel(bars[from].b, bars[to].end, bucket);
const readout = $derived.by(() => {
  if (brush) {
    const from = Math.min(brush.from, brush.to);
    const to = Math.max(brush.from, brush.to);
    if (!bars[to]) return "";
    const sum = bars.slice(from, to + 1).reduce((a, r) => a + r.total, 0);
    return `Selected ${labelOf(from, to)}, ${sum.toLocaleString(locale)} events`;
  }
  if (!bars[hover ?? -1]) return "Use arrow keys to read each interval";
  return `${labelOf(hover)}, ${bars[hover].total.toLocaleString(locale)} events${selected && hover >= selected[0] && hover <= selected[1] ? ", selected" : ""}`;
});
</script>

{#snippet range(from, to)}
  {#if bars[from] && bars[to]}
    {@const list = bars.slice(from, to + 1)}
    {@const sums = kept.map((_, j) => list.reduce((a, r) => a + r.parts[j], 0))}
    {@const total = sums.reduce((a, v) => a + v, 0)}
    <TipBody
      title={labelOf(from, to)}
      rows={kept.map((s, j) => ({ ...s, n: sums[j], value: sums[j].toLocaleString(locale) })).filter((s) => s.n || active)}
      total={active ? null : { label: "Total", value: total.toLocaleString(locale) }}
    />
  {/if}
{/snippet}

{#snippet tip(i)}{@render range(i, i)}{/snippet}

<figure>
  <Plot
    rows={bars}
    series={kept}
    {scale}
    xTicks={ticks}
    {height}
    label="Events over time. Pick a bar to see its events, or drag across bars to pick a range. Hold Shift with the arrow keys to pick a range."
    {readout}
    brushable
    tapPicks
    {selected}
    bind:hover
    bind:brush
    bind:width
    onpick={(i) => bars[i]?.total && onpick(bars[i].b, bars[i].end)}
    onrange={(from, to) => onpick(bars[from].b, bars[to].end)}
    {tip}
    rangeTip={range}
  />
</figure>
