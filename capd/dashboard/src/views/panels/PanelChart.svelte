<script>
import { niceScale, Plot, TipBody } from "../../components/ui/chart/plot.js";
import { locale } from "../../lib/locale.js";

let { label, points, series: names = [], kind = "bar" } = $props();

let hover = $state(null);
let width = $state(0);

const COLORS = [
  "var(--chart-3)",
  "var(--violet)",
  "var(--warning)",
  "var(--success)",
];
const series = $derived(
  (names.length ? names : [label]).map((name, i) => ({
    id: String(i),
    label: name,
    color: COLORS[i],
    plain: names.length > 1,
  })),
);
const rows = $derived(
  points.map((p, i) => ({
    from: i,
    to: i + 1,
    parts: p.values.map((v) => Math.max(0, v)),
  })),
);
const tops = $derived(
  rows.map((r) =>
    kind === "line"
      ? Math.max(...r.parts)
      : r.parts.reduce((sum, v) => sum + v, 0),
  ),
);
const scale = $derived(niceScale(Math.max(1, ...tops)));
const xTicks = $derived.by(() => {
  const every = Math.max(1, Math.ceil((points.length * 72) / (width || 400)));
  return points.flatMap((p, i) =>
    i % every || !p.label ? [] : [{ key: i, at: i + 0.5, label: p.label }],
  );
});
const at = $derived(points[hover ?? -1]);
const amounts = $derived(
  at
    ? series.map((s, i) => ({
        ...s,
        value: at.values[i].toLocaleString(locale),
      }))
    : [],
);
</script>

{#snippet tip()}
  {#if at}<TipBody title={at.label} rows={amounts} />{/if}
{/snippet}

<div class="flex min-w-0 flex-col gap-2">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
    <h3 class="text-sm font-medium">{label}</h3>
    {#if names.length}
      <ul class="ms-auto flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
        {#each series as s (s.id)}<li class="flex items-center gap-1.5"><span class="size-2 rounded-[2px]" style:background={s.color}></span>{s.label}</li>{/each}
      </ul>
    {/if}
  </div>
  <Plot {label} {rows} {series} {scale} {xTicks} mode={kind} height="h-36" readout={at ? `${at.label}, ${amounts.map((a) => `${a.label} ${a.value}`).join(", ")}` : "Use arrow keys to read each value"} bind:hover bind:width {tip} />
</div>
