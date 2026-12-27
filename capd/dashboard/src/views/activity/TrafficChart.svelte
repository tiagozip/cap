<script>
import { untrack } from "svelte";
import {
  groupRows,
  niceScale,
  Plot,
  spanLabel,
  strideFor,
  sumRows,
  TipBody,
  timeTicks,
  ZoomReset,
} from "../../components/ui/chart/plot.js";
import { drawnSize } from "../../lib/drawn-size.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import PeakLabels from "../../polish/overview/PeakLabels.svelte";
import { ceilingOf, findSpikes } from "../../polish/overview/spikes.js";

let {
  series,
  bucket,
  metric,
  metrics,
  onpick,
  previous,
  height = "h-56",
  under,
  badLabel = "Flagged or blocked",
} = $props();

const STACK = ["allowed", "solved", "flagged", "blocked", "failed"];

let plotWidth = $state(import.meta.env.SSR ? drawnSize.chart : 0);
let hover = $state(null);
let zoom = $state(null);
let brush = $state(null);

let lastBucket = untrack(() => bucket);
$effect.pre(() => {
  if (bucket === lastBucket) return;
  lastBucket = bucket;
  zoom = null;
});

const current = $derived(metrics.find((m) => m.id === metric));
const base = $derived(metrics[0].id);
const plain = (v) => v.toLocaleString(locale);
const show = $derived(current?.format ?? plain);
const color = (id) => metrics.find((m) => m.id === id)?.color;
const averaged = $derived(metrics.filter((m) => m.format).map((m) => m.id));

const weightOf = (s) => s.solved ?? 1;
const averageOf = (list, id) => {
  let sum = 0;
  let weight = 0;
  for (const s of list) {
    if (!(s[id] > 0)) continue;
    const by = weightOf(s) || 1;
    sum += s[id] * by;
    weight += by;
  }
  return weight ? Math.round(sum / weight) : 0;
};
const merge = (part) => {
  const out = sumRows(part);
  for (const id of averaged) out[id] = averageOf(part, id);
  return out;
};

const first = $derived(
  zoom ? series.findIndex((s) => s.b >= zoom[0] && s.b < zoom[1]) : 0,
);
const inside = $derived(
  zoom ? series.filter((s) => s.b >= zoom[0] && s.b < zoom[1]) : series,
);
const zoomed = $derived(!!zoom && inside.length > 0);
const raw = $derived(zoomed ? inside : series);
const sparse = $derived(
  raw.reduce((sum, s) => sum + (s[base] ?? 0), 0) < raw.length * 3,
);
const stride = $derived(
  strideFor(raw.length, bucket, plotWidth, sparse ? plotWidth / 24 : undefined),
);
const span = $derived(bucket * stride);
const view = $derived(groupRows(raw, bucket, stride, merge));

const stacked = $derived(metric === "challenges" && !current?.stack);
const lines = $derived(
  current?.stack
    ? (view.length ? current.stack(view[0]) : []).map(([, c], j) => ({
        id: `${metric}:${j}`,
        color: c,
        value: (s) => current.stack(s)[j]?.[0] ?? 0,
      }))
    : stacked
      ? STACK.filter((id) => color(id)).map((id) => ({
          id,
          color: color(id),
          value: (s) => s[id] ?? 0,
        }))
      : [
          {
            id: metric,
            color: current?.color,
            value: (s) => s[metric] ?? 0,
          },
        ],
);
const parts = $derived(view.map((s) => lines.map((l) => l.value(s))));
const values = $derived(parts.map((p) => p.reduce((a, v) => a + v, 0)));

const earlier = $derived.by(() => {
  if (!previous?.length) return null;
  const start = zoomed ? first : 0;
  const shift = series[0].b - previous[0].b;
  const list = previous
    .slice(start, start + raw.length)
    .map((r) => ({ ...r, b: r.b + shift }));
  return groupRows(list, bucket, stride, merge);
});
const before = $derived(
  earlier &&
    view.map((_, i) => {
      const r = earlier[i];
      if (!r) return null;
      return metric === "challenges"
        ? (r.solved ?? 0) + (r.failed ?? 0) + (r.blocked ?? 0)
        : (r[metric] ?? 0);
    }),
);

const spikes = $derived(
  new Map(
    findSpikes(stride > 1 && !zoomed ? view : series, view).map((r) => [
      r.at,
      r,
    ]),
  ),
);
const pct = (v) => `${Math.round(v * 100)}%`;
const share = (v) => (v > 0 && v < 0.01 ? "<1%" : pct(v));

const cut = $derived(ceilingOf(values));
const scale = $derived(
  niceScale(
    cut ?? Math.max(...values, ...(before ?? []).map((v) => v ?? 0), 0),
  ),
);
const over = $derived(values.map((v) => !!cut && v > scale.max));

const rows = $derived(
  view.map((s, i) => ({
    from: view[0].b + i * span,
    to: view[0].b + (i + 1) * span,
    parts: parts[i],
    before: before?.[i],
    live: s.end > Date.now(),
    mark: spikes.has(i),
    cut: over[i],
  })),
);
const ticks = $derived(timeTicks(view, bucket, plotWidth));
const total = (from, to) => {
  const list = view.slice(from, to + 1);
  return current?.format
    ? averageOf(list, metric)
    : values.slice(from, to + 1).reduce((a, b) => a + b, 0);
};
const badShare = (from, to) => {
  let all = 0;
  let bad = 0;
  for (const s of view.slice(from, to + 1)) {
    all += s.challenges ?? 0;
    bad += (s.flagged ?? 0) + (s.blocked ?? 0);
  }
  return all ? bad / all : null;
};
const labelOf = (from, to = from) =>
  spanLabel(view[from].b, view[to].end, bucket);

const zoomTo = (a, b) => {
  zoom = [view[a].b, view[b].end];
};
const unzoom = () => {
  zoom = null;
  hover = null;
};
const pick = $derived(
  onpick && ((i) => view[i] && onpick(view[i].b, view[i].end)),
);

const readout = $derived.by(() => {
  if (brush) {
    const a = Math.min(brush.from, brush.to);
    const b = Math.max(brush.from, brush.to);
    if (!view[b]) return "";
    return `Selected ${labelOf(a, b)}, ${current?.label.toLowerCase()} ${show(total(a, b))}`;
  }
  const s = view[hover ?? -1];
  if (!s) return "Use arrow keys to read each interval";
  const k = spikes.get(hover);
  const counts = metrics
    .filter((m) => m.chart)
    .map((m) => `${m.label} ${(m.format ?? plain)(s[m.id] ?? 0)}`)
    .join(", ");
  const was = earlier?.[hover]?.[metric];
  return `${labelOf(hover)}: ${counts}${was != null ? `, previous period ${show(was)}` : ""}${k ? `, ${pct(k.rate)} flagged or blocked, usually ${pct(k.usual)}` : ""}`;
});

const summary = $derived(
  `${current?.label}: ${current?.format ? `${show(averageOf(view, metric))} on average` : plain(values.reduce((a, b) => a + b, 0))} in ${view.length} intervals, peaking at ${show(Math.max(0, ...values))}.${cut ? ` The scale stops at ${show(scale.max)} so usual volume stays readable, and taller bars are cut off with their value above them.` : ""}${spikes.size ? ` Unusually many flagged or blocked: ${[...spikes.keys()].map((i) => labelOf(i)).join("; ")}.` : ""} Use arrow keys to read each interval, Shift with arrows to select a range and Enter to zoom into it${onpick ? ", or Enter on one interval to view its events" : ""}.`,
);

const outcomes = $derived(
  base === "challenges" ? STACK.filter((id) => color(id)) : [base],
);
const tipRows = (i) => {
  const s = view[i];
  const whole = outcomes.reduce((a, id) => a + (s[id] ?? 0), 0);
  const list = metrics
    .filter((m) => m.chart)
    .map((m) => ({
      id: m.id,
      label: m.label,
      color: stacked && m.id === base ? "transparent" : m.color,
      strong: m.id === metric,
      share:
        m.id !== base && !m.format && !m.whole && whole
          ? share((s[m.id] ?? 0) / whole)
          : "",
      value: (m.format ?? plain)(s[m.id] ?? 0),
    }));
  const was = earlier?.[i]?.[metric];
  if (was != null) {
    const d = was ? (s[metric] ?? 0) / was - 1 : 0;
    list.push({
      id: "previous",
      label: "Previous period",
      line: true,
      share: was && d ? `${d > 0 ? "+" : "−"}${share(Math.abs(d))}` : "",
      value: show(was),
    });
  }
  return list;
};
</script>

{#snippet tip(i, armed)}
  {#if view[i]}
    {@const k = spikes.get(i)}
    <TipBody
      title={labelOf(i)}
      note={view[i].end > Date.now() ? "In progress" : ""}
      rows={tipRows(i)}
      hint={onpick ? `${armed ? "Tap again" : "Click"} to view these events` : ""}
    >
      {#if k}
        <ul class="mt-2 flex flex-col gap-1.5 border-t border-border pt-2">
            <li class="flex font-medium text-destructive">{badLabel}<span class="ms-auto tabular-nums">{pct(k.rate)}</span></li>
            <li class="flex text-muted-foreground">Usually<span class="ms-auto tabular-nums">{pct(k.usual)}</span></li>
        </ul>
      {/if}
    </TipBody>
  {/if}
{/snippet}

{#snippet rangeTip(from, to)}
  {#if view[from] && view[to]}
    {@const bad = badShare(from, to)}
    <TipBody
      title={labelOf(from, to)}
      rows={[
        { label: current?.label, color: stacked ? null : current?.color, value: show(total(from, to)), strong: true },
        ...(bad != null ? [{ label: badLabel, value: share(bad) }] : []),
      ]}
    />
  {/if}
{/snippet}

{#snippet marksUnder()}{@render under?.(view, plotWidth)}{/snippet}

<div class="relative min-w-0">
  <Plot
    {rows}
    series={lines}
    {scale}
    xTicks={ticks}
    format={current?.format ?? compact}
    {height}
    label={summary}
    {readout}
    brushable
    {zoomed}
    cursor="cursor-crosshair"
    bind:hover
    bind:brush
    bind:width={plotWidth}
    onpick={pick}
    onrange={zoomTo}
    onescape={unzoom}
    {tip}
    {rangeTip}
    under={under && marksUnder}
  >
    {#if cut}<PeakLabels {values} max={scale.max} format={current?.format ?? compact} />{/if}
  </Plot>

  {#if zoomed}
    <ZoomReset from={view[0].b} to={view.at(-1).end} {bucket} {onpick} onreset={unzoom} />
  {/if}
</div>
