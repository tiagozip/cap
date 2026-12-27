<script>
import { Plot, SeriesLegend, TipBody } from "../../components/ui/chart/plot.js";
import { locale } from "../../lib/locale.js";

let {
  bins,
  ticks = [],
  label,
  title,
  plot = $bindable(),
  hover = $bindable(null),
  overlay,
  marks,
  empty,
  class: cls = "",
  ...rest
} = $props();

const PARTS = [
  {
    id: "pass",
    label: "Allowed",
    color: "var(--chart-3)",
  },
  { id: "flagged", label: "Flagged", color: "var(--warning)" },
  { id: "blocked", label: "Blocked", color: "var(--destructive)" },
];

const nice = (v) => {
  if (v <= 1) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= v);
};

let hidden = $state([]);
let focus = $state(null);
let width = $state(0);
const shown = $derived(PARTS.filter((p) => !hidden.includes(p.id)));
const blank = $derived(!bins.some((b) => b.pass + b.flagged + b.blocked > 0));
const start = $derived(bins[0]?.k ?? 0);
const rows = $derived(
  bins.map((b, i) => ({
    from: start + i,
    to: start + i + 1,
    parts: shown.map((p) => b[p.id]),
  })),
);
const max = $derived(
  nice(Math.max(1, ...rows.map((r) => r.parts.reduce((a, v) => a + v, 0)))),
);
const scale = $derived({
  max,
  ticks: blank
    ? [0]
    : [...new Set([0, nice(max / 4), max])].filter((t) => t <= max),
});

const fitted = $derived.by(() => {
  const out = [];
  for (const t of ticks) {
    const prev = out.at(-1);
    if (!prev || (t.x - prev.x) * (width || 400) >= 48) out.push(t);
    else if (t.x === 1) out[out.length - 1] = t;
  }
  return out.map((t) => ({
    key: t.label,
    at: start + t.x * bins.length,
    label: t.label,
  }));
});

const readout = $derived.by(() => {
  const b = bins[hover ?? -1];
  if (!b) return "Use arrow keys to read each bar";
  return `${title(b)}: ${PARTS.map((p) => `${b[p.id].toLocaleString(locale)} ${p.label.toLowerCase()}`).join(", ")}`;
});
const shareOf = (n, all) => {
  if (!all) return "";
  return n && n < all / 100 ? "<1%" : `${Math.round((n / all) * 100)}%`;
};
</script>

{#snippet tip(i)}
  {#if bins[i]}
    {@const b = bins[i]}
    {@const all = b.pass + b.flagged + b.blocked}
    <TipBody
      title={title(b)}
      rows={PARTS.map((p) => ({ ...p, off: hidden.includes(p.id), share: shareOf(b[p.id], all), value: b[p.id].toLocaleString(locale) }))}
    />
  {/if}
{/snippet}

<Plot
  snug
  {rows}
  series={shown}
  {scale}
  pow={0.5}
  xTicks={fitted}
  height="h-40"
  {label}
  {readout}
  interactive={!overlay && !blank}
  cursor={cls}
  {focus}
  bind:plot
  bind:hover
  bind:width
  tip={blank ? undefined : tip}
  class="mt-2.5"
  {...rest}
>
  {#if blank && empty}
    <p class="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{empty}</p>
  {/if}
  {@render marks?.()}
  {@render overlay?.()}
</Plot>

<SeriesLegend class="mt-2 ps-11 {blank ? 'invisible' : ''}" items={PARTS} bind:hidden bind:focus />
