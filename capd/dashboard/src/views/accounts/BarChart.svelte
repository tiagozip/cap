<script>
import { untrack } from "svelte";
import {
  DAY,
  groupRows,
  niceScale,
  Plot,
  SeriesLegend,
  spanLabel,
  strideFor,
  sumRows,
  TipBody,
  timeTicks,
  ZoomReset,
} from "../../components/ui/chart/plot.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import PeakLabels from "../../polish/overview/PeakLabels.svelte";
import { ceilingOf } from "../../polish/overview/spikes.js";

let {
  bins: source,
  parts,
  bucket,
  height = 200,
  stacked = true,
  clip = false,
  label,
  onpick,
  footer,
} = $props();

let hover = $state(null);
let brush = $state(null);
let zoom = $state(null);
let width = $state(0);
let hidden = $state([]);
let focus = $state(null);

const series = $derived(
  parts.map(([id, name, color]) => ({ id, label: name, color })),
);
const off = $derived.by(() => {
  const list = hidden.filter((id) => series.some((s) => s.id === id));
  return list.length < series.length ? list : [];
});
const kept = $derived(series.filter((s) => !off.includes(s.id)));

let lastBucket = untrack(() => bucket);
$effect.pre(() => {
  if (bucket === lastBucket) return;
  lastBucket = bucket;
  zoom = null;
});

const inside = $derived(
  zoom ? source.filter((b) => b.b >= zoom[0] && b.b < zoom[1]) : source,
);
const zoomed = $derived(!!zoom && inside.length > 0);
const raw = $derived(zoomed ? inside : source);
const stride = $derived.by(() => {
  const busy = raw.filter((b) => parts.some(([k]) => b[k])).length;
  const daily =
    bucket < DAY && busy <= 12 && raw.length * bucket >= 3 * DAY
      ? Math.round(DAY / bucket)
      : 1;
  return Math.max(
    daily,
    strideFor(
      raw.length,
      bucket,
      width,
      stacked ? undefined : Math.max(9, parts.length * 6),
    ),
  );
});
const span = $derived(bucket * stride);
const bins = $derived(groupRows(raw, bucket, stride, sumRows));
const sums = $derived(
  bins.map((b) =>
    stacked
      ? kept.reduce((sum, s) => sum + (b[s.id] ?? 0), 0)
      : Math.max(0, ...kept.map((s) => b[s.id] ?? 0)),
  ),
);
const peak = $derived(Math.max(1, ...sums));
const cut = $derived(clip ? ceilingOf(sums) : null);
const scale = $derived(niceScale(cut ?? peak, height > 150 ? 5 : 4));
const rows = $derived(
  bins.map((b, i) => ({
    from: bins[0].b + i * span,
    to: bins[0].b + (i + 1) * span,
    parts: kept.map((s) => b[s.id] ?? 0),
    live: b.end > Date.now(),
    cut: !!cut && sums[i] > scale.max,
  })),
);
const ticks = $derived(timeTicks(bins, bucket, width));
const sumOf = (list) =>
  parts.map(([k]) => list.reduce((sum, b) => sum + (b[k] ?? 0), 0));
const totals = $derived(sumOf(bins));
const unzoom = () => {
  zoom = null;
  hover = null;
};
const readout = $derived.by(() => {
  if (brush) {
    const [from, to] = [brush.from, brush.to].toSorted((a, b) => a - b);
    if (!bins[to]) return "";
    const sums = sumOf(bins.slice(from, to + 1));
    return `Selected ${spanLabel(bins[from].b, bins[to].end, bucket)}: ${parts.map(([, name], j) => `${sums[j].toLocaleString(locale)} ${name.toLowerCase()}`).join(", ")}`;
  }
  const b = bins[hover ?? -1];
  const list = parts
    .map(
      ([k, name], j) =>
        `${(b ? (b[k] ?? 0) : totals[j]).toLocaleString(locale)} ${name.toLowerCase()}`,
    )
    .join(", ");
  return `${b ? spanLabel(b.b, b.end, bucket) : "Total"}: ${list}`;
});
</script>

{#snippet rangeTip(from, to)}
  {#if bins[from] && bins[to]}
    {@const sums = sumOf(bins.slice(from, to + 1))}
    <TipBody
      title={spanLabel(bins[from].b, bins[to].end, bucket)}
      rows={series.map((s, j) => ({ ...s, off: off.includes(s.id), value: sums[j].toLocaleString(locale) }))}
    />
  {/if}
{/snippet}

{#snippet tip(i)}
  {#if bins[i]}
    <TipBody
      title={spanLabel(bins[i].b, bins[i].end, bucket)}
      rows={series.map((s) => ({ ...s, off: off.includes(s.id), value: (bins[i][s.id] ?? 0).toLocaleString(locale) }))}
    />
  {/if}
{/snippet}

<div class="flex flex-col gap-2 pt-1.5">
  <Plot
    {rows}
    series={kept}
    {scale}
    mode={stacked ? "bar" : "group"}
    xTicks={ticks}
    {height}
    label={onpick ? `${label}. Press Enter to open a bucket's events. Hold Shift with the arrow keys to select a range and Enter to zoom into it.` : label}
    brushable={!!onpick}
    {zoomed}
    {readout}
    {focus}
    bind:hover
    bind:brush
    bind:width
    onpick={onpick && ((i) => bins[i] && onpick(bins[i].b, bins[i].end))}
    onrange={(a, b) => (zoom = [bins[a].b, bins[b].end])}
    onescape={unzoom}
    {tip}
    {rangeTip}
  >
    {#if cut}<PeakLabels values={sums} max={scale.max} />{/if}
  </Plot>

  {#if parts.length > 1 || footer || zoomed}
    <div class="flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1 ps-11 text-xs text-muted-foreground tabular-nums max-sm:ps-0">
      {#if parts.length > 1}
        <SeriesLegend items={series.map((s, j) => ({ ...s, value: compact(totals[j]) }))} bind:hidden={() => off, (v) => (hidden = v)} bind:focus />
      {/if}
      {#if zoomed}<ZoomReset class="-my-0.5 ms-auto ring-1 ring-border" from={bins[0].b} to={bins.at(-1).end} {bucket} {onpick} onreset={unzoom} />{:else if footer}<div class="ms-auto flex items-center gap-3">{@render footer()}</div>{/if}
    </div>
  {/if}
</div>
