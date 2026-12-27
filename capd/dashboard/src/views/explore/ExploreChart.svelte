<script>
import {
  groupRows,
  niceScale,
  Plot,
  SeriesLegend,
  spanLabel,
  strideFor,
  TipBody,
  timeTicks,
} from "../../components/ui/chart/plot.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";

let {
  points,
  keys = [],
  bucket,
  mode = "bar",
  labelOf = (k) => String(k),
  colorOf = () => null,
  height = 200,
  onpick,
} = $props();

const COLORS = [
  "var(--chart-3)",
  "var(--warning)",
  "var(--success)",
  "var(--violet)",
  "var(--destructive)",
  "var(--chart-5)",
  "var(--info)",
  "var(--chart-1)",
  "var(--chart-4)",
  "var(--faint-foreground)",
];

const series = $derived.by(() => {
  if (!keys.length)
    return [
      {
        id: "all",
        label: "Events",
        color: "var(--chart-3)",
        value: (p) => p.n,
      },
    ];
  const list = keys.map((k, i) => ({
    id: String(k),
    label: labelOf(k),
    color: colorOf(k) ?? COLORS[i % COLORS.length],
    plain: !colorOf(k),
    value: (p) => p.parts[k] ?? 0,
  }));
  if (points.some((p) => p.other))
    list.push({
      id: "__other",
      label: "Everything else",
      color: "color-mix(in oklab, var(--muted-foreground) 45%, transparent)",
      value: (p) => p.other,
    });
  return list;
});

let hover = $state(null);
let brush = $state(null);
let focus = $state(null);
let hidden = $state([]);
let width = $state(0);

const off = $derived.by(() => {
  const list = hidden.filter((id) => series.some((s) => s.id === id));
  return list.length < series.length ? list : [];
});
const kept = $derived(series.filter((s) => !off.includes(s.id)));

const stride = $derived(strideFor(points.length, bucket, width, 14));
const span = $derived(bucket * stride);
const valued = $derived(
  points.map((p) => ({ b: p.b, all: series.map((s) => s.value(p)) })),
);
const view = $derived(
  groupRows(valued, bucket, stride, (part) => ({
    all: series.map((_, j) => part.reduce((a, r) => a + r.all[j], 0)),
  })),
);
const sums = $derived(
  series.map((_, j) => view.reduce((a, r) => a + r.all[j], 0)),
);
const rows = $derived(
  view.map((r, i) => {
    const parts = kept.map((s) => r.all[series.indexOf(s)]);
    return {
      b: r.b,
      end: r.end,
      from: view[0].b + i * span,
      to: view[0].b + (i + 1) * span,
      parts,
      total: parts.reduce((a, v) => a + v, 0),
      live: r.end > Date.now(),
    };
  }),
);
const cut = $derived.by(() => {
  if (mode === "line") return null;
  const seen = rows
    .map((r) => r.total)
    .filter(Boolean)
    .sort((a, b) => a - b);
  if (seen.length < 12) return null;
  const usual = seen[Math.floor(seen.length * 0.9)];
  return seen.at(-1) > usual * 4 ? usual * 3 : null;
});
const scale = $derived(
  niceScale(
    cut ??
      Math.max(
        0,
        ...rows.map((r) => (mode === "line" ? Math.max(...r.parts) : r.total)),
      ),
    height > 150 ? 5 : 4,
  ),
);
const drawn = $derived(
  rows.map((r) => ({ ...r, cut: !!cut && r.total > scale.max })),
);
const peaks = $derived(
  [...drawn.keys()].filter(
    (i) =>
      drawn[i].cut &&
      !(drawn[i - 1]?.cut && rows[i - 1].total >= rows[i].total) &&
      !(drawn[i + 1]?.cut && rows[i + 1].total > rows[i].total),
  ),
);
const ticks = $derived(timeTicks(view, bucket, width));

const stampOf = (from, to = from) =>
  spanLabel(rows[from].b, rows[to].end, bucket);
const readout = $derived(
  rows[hover ?? -1]
    ? `${stampOf(hover)}, ${rows[hover].total.toLocaleString(locale)} events. Press Enter to narrow to this time.`
    : "Use arrow keys to read each interval",
);
</script>

{#snippet range(from, to)}
  {#if rows[from] && rows[to]}
    {@const list = rows.slice(from, to + 1)}
    {@const total = list.reduce((a, r) => a + r.total, 0)}
    <TipBody
      title={stampOf(from, to)}
      rows={kept.length > 1
        ? kept
            .map((s, j) => ({ id: s.id, label: s.label, color: s.color, n: list.reduce((a, r) => a + r.parts[j], 0) }))
            .filter((s) => s.n)
            .map((s) => ({ ...s, value: s.n.toLocaleString(locale) }))
        : []}
      total={list.some((r) => r.parts.filter(Boolean).length > 1) || (kept.length > 1 && to > from && total) ? { label: mode === "line" ? "Sum" : "Events", value: total.toLocaleString(locale) } : null}
    >
      {#if kept.length === 1 || !total}
        <p class="mt-2 flex text-muted-foreground">{kept.length === 1 && series.length > 1 ? kept[0].label : "Events"}<span class="ms-auto font-medium text-foreground tabular-nums">{total.toLocaleString(locale)}</span></p>
      {/if}
    </TipBody>
  {/if}
{/snippet}

{#snippet tip(i)}{@render range(i, i)}{/snippet}

<figure class="flex flex-col gap-2">
  <Plot
    rows={drawn}
    series={kept}
    {scale}
    {mode}
    xTicks={ticks}
    {height}
    label="Events over time. Pick a bar to narrow the range to it, or drag across bars to pick a range.{cut ? ` The scale stops at ${compact(scale.max)}, and taller bars are cut off with their value above them.` : ""}"
    {readout}
    brushable={!!onpick}
    tapPicks
    {focus}
    bind:hover
    bind:brush
    bind:width
    onpick={onpick && ((i) => rows[i]?.total && onpick(rows[i].b, rows[i].end))}
    onrange={(from, to) => onpick?.(rows[from].b, rows[to].end)}
    {tip}
    rangeTip={range}
  >
    {#each peaks as i (rows[i].b)}
      <span class="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 text-[11px] leading-none font-medium text-foreground tabular-nums" style:left="{((i + 0.5) / rows.length) * 100}%" aria-hidden="true">{compact(rows[i].total)}</span>
    {/each}
  </Plot>
  {#if series.length > 1}
    <SeriesLegend class="ps-11 max-sm:ps-0" label="Series" items={series.map((s, j) => ({ id: s.id, label: s.label, color: s.color, value: compact(sums[j]) }))} bind:hidden={() => off, (v) => (hidden = v)} bind:focus />
  {/if}
</figure>
