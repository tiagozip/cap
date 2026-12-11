<script>
import { compact } from "../../lib/format.js";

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

const DAY = 86_400_000;
const COLORS = [
  "var(--chart-2)",
  "var(--warning)",
  "var(--success)",
  "var(--violet)",
  "var(--destructive)",
  "var(--chart-4)",
  "var(--info)",
  "var(--chart-1)",
  "var(--chart-5)",
  "var(--faint-foreground)",
];

const series = $derived.by(() => {
  if (!keys.length)
    return [
      {
        id: "all",
        label: "Events",
        color: "var(--chart-2)",
        value: (p) => p.n,
      },
    ];
  const list = keys.map((k, i) => ({
    id: String(k),
    label: labelOf(k),
    color: colorOf(k) ?? COLORS[i % COLORS.length],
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
let focusSeries = $state(null);
let width = $state(0);
let box = $state(null);

const merge = $derived(
  width ? Math.max(1, Math.ceil((points.length * 16) / width)) : 1,
);
const span = $derived(bucket * merge);

const rows = $derived.by(() => {
  const out = [];
  for (let i = 0; i < points.length; i += merge) {
    const group = points.slice(i, i + merge);
    const parts = series.map((s) => group.reduce((a, p) => a + s.value(p), 0));
    out.push({
      b: group[0].b,
      parts,
      total: parts.reduce((a, v) => a + v, 0),
    });
  }
  return out;
});
const max = $derived(
  Math.max(
    1,
    ...rows.map((r) => (mode === "line" ? Math.max(0, ...r.parts) : r.total)),
  ),
);
const step = $derived.by(() => {
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 10]
    .map((m) => m * mag)
    .find((v) => v >= raw);
});
const peak = $derived(step * 3);
const gap = $derived(rows.length > 90 ? 2 : rows.length > 40 ? 3 : 4);

const lines = $derived(
  [...series.keys()].map((j) => {
    const n = rows.length;
    return rows
      .map(
        (r, i) => `${((i + 0.5) / n) * 100},${100 - (r.parts[j] / peak) * 100}`,
      )
      .join(" ");
  }),
);

const slotAt = (x) => {
  const rect = box.getBoundingClientRect();
  return Math.min(
    rows.length - 1,
    Math.max(0, Math.floor(((x - rect.left) / rect.width) * rows.length)),
  );
};

const longFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const hourFmt = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

const spanLabel = (b) =>
  span >= DAY
    ? dayFmt.format(new Date(b))
    : `${longFmt.format(new Date(b))} to ${hourFmt.format(new Date(b + span))}`;

const ticks = $derived.by(() => {
  const n = rows.length;
  if (!n) return [];
  const start = rows[0].b;
  const total = n * span;
  const want = width && width < 480 ? 3 : 5;
  const steps = [
    60_000,
    300_000,
    900_000,
    1_800_000,
    3_600_000,
    10_800_000,
    21_600_000,
    43_200_000,
    DAY,
    2 * DAY,
    3 * DAY,
    7 * DAY,
    14 * DAY,
    30 * DAY,
  ];
  const every = steps.find((s) => total / s <= want && s >= span) ?? 90 * DAY;
  const local = (t) => t - new Date(t).getTimezoneOffset() * 60_000;
  const out = [];
  let t = start;
  const off = ((local(t) % every) + every) % every;
  if (off) t += every - off;
  for (; t < start + total && out.length < 12; t += every) {
    const at = (t - start) / total;
    if (at > 0.9) break;
    const d = new Date(t);
    const midnight = !d.getHours() && !d.getMinutes();
    out.push({
      t,
      at,
      text: (every >= DAY || midnight ? dayFmt : hourFmt).format(d),
    });
  }
  return out;
});

const tip = $derived.by(() => {
  if (hover == null || !width || !rows[hover]?.total) return null;
  const slot = width / rows.length;
  const mid = 40 + (hover + 0.5) * slot;
  const right = mid + slot / 2 + 8 + 224 <= 40 + width;
  return {
    r: rows[hover],
    x: Math.max(0, right ? mid + slot / 2 + 8 : mid - slot / 2 - 8 - 224),
  };
});

const dim = (s) => focusSeries && focusSeries !== s.id;
</script>

<figure class="flex flex-col gap-3">
  <div class="relative ps-10">
    <div class="pointer-events-none absolute inset-x-0 top-0" style:height="{height}px" aria-hidden="true">
      {#each [3, 2, 1, 0] as k (k)}
        <div class="absolute inset-x-0 flex -translate-y-1/2 items-center" style:top="{((3 - k) / 3) * 100}%">
          <span class="w-10 pe-3 text-end text-[11px] text-faint-foreground tabular-nums">{compact(step * k)}</span>
          <span class="flex-1 border-t {k ? 'border-border/60' : 'border-border'}"></span>
        </div>
      {/each}
    </div>
    <div
      bind:this={box}
      bind:clientWidth={width}
      class="relative flex touch-pan-y items-end select-none"
      style:height="{height}px"
      style:gap={mode === "bar" ? `${gap}px` : undefined}
      role="group"
      aria-label="Events over time. Pick a bar to narrow the range to it."
      onpointermove={(e) => (hover = slotAt(e.clientX))}
      onpointerleave={() => (hover = null)}
    >
      {#if mode === "line"}
        <svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {#each series as s, j (s.id)}
            <polyline points={lines[j]} fill="none" stroke={s.color} stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" class="line" style:opacity={dim(s) ? 0.2 : 1} />
          {/each}
        </svg>
        {#if hover != null}
          <span class="pointer-events-none absolute inset-y-0 w-px bg-foreground/20" style:left="{((hover + 0.5) / rows.length) * 100}%" aria-hidden="true"></span>
        {/if}
      {/if}
      {#each rows as r, i (r.b)}
        <button
          type="button"
          class="relative flex h-full min-w-0 flex-1 items-end outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default {r.total ? 'cursor-pointer' : ''}"
          disabled={!r.total}
          aria-label="{spanLabel(r.b)}, {r.total.toLocaleString()} events. Narrow to this time."
          onfocus={() => (hover = i)}
          onblur={() => (hover = null)}
          onclick={() => onpick?.(r.b, r.b + span)}
        >
          {#if mode === "bar"}
            <span class="pointer-events-none absolute -inset-x-px inset-y-0 rounded-[3px] bg-foreground/[0.05] {hover === i ? '' : 'opacity-0'}" aria-hidden="true"></span>
            <span class="bar relative flex w-full flex-col-reverse gap-px overflow-hidden rounded-t-[3px]" style:height="{r.total ? Math.max(2, (r.total / peak) * 100) : 0}%">
              {#each series as s, j (s.id)}
                {#if r.parts[j]}
                  <span class="part w-full shrink-0" style:height="{(r.parts[j] / r.total) * 100}%" style:background={s.color} style:opacity={dim(s) ? 0.25 : 1}></span>
                {/if}
              {/each}
            </span>
          {/if}
        </button>
      {/each}
    </div>

    {#if tip}
      <div class="tip pointer-events-none absolute top-0 left-0 z-10 w-56 rounded-lg bg-popover p-2.5 text-xs text-popover-foreground shadow-overlay" style:transform="translate3d({tip.x}px, 0, 0)">
        <p class="mb-2 font-medium">{spanLabel(tip.r.b)}</p>
        {#if series.length > 1}
          <ul class="flex flex-col gap-1">
            {#each series as s, j (s.id)}
              {#if tip.r.parts[j]}
                <li class="flex gap-2 {focusSeries === s.id ? 'text-foreground' : 'text-muted-foreground'}">
                  <span class="truncate">{s.label}</span>
                  <span class="ml-auto font-medium text-foreground tabular-nums">{tip.r.parts[j].toLocaleString()}</span>
                </li>
              {/if}
            {/each}
          </ul>
        {/if}
        <p class="flex text-muted-foreground {series.length > 1 ? 'mt-2 border-t border-border pt-2' : ''}">
          {mode === "line" && series.length > 1 ? "Sum" : "Events"}
          <span class="ml-auto font-medium text-foreground tabular-nums">{tip.r.total.toLocaleString()}</span>
        </p>
      </div>
    {/if}

    <div class="relative mt-2.5 h-4 text-[11px] text-faint-foreground tabular-nums" aria-hidden="true">
      {#each ticks as t (t.t)}
        <span class="absolute whitespace-nowrap" style:left="{t.at * 100}%">{t.text}</span>
      {/each}
    </div>
  </div>

  {#if series.length > 1}
    <ul class="flex flex-wrap gap-x-4 gap-y-1 ps-10 text-xs" aria-label="Series">
      {#each series as s, j (s.id)}
        {@const sum = rows.reduce((a, r) => a + r.parts[j], 0)}
        <li>
          <button
            type="button"
            class="legend flex h-6 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {dim(s) ? 'text-muted-foreground' : 'text-foreground'}"
            aria-pressed={focusSeries === s.id}
            onclick={() => (focusSeries = focusSeries === s.id ? null : s.id)}
          >
            <span class="size-2 shrink-0 rounded-[2px]" style:background-color={s.color} aria-hidden="true"></span>
            <span class="max-w-48 truncate">{s.label}</span>
            <span class="text-muted-foreground tabular-nums">{compact(sum)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</figure>

<style>
  .bar {
    transform-origin: bottom;
  }

  @media (prefers-reduced-motion: no-preference) {
    .bar {
      transition: height 360ms var(--ease-out);
    }

    .part,
    .line {
      transition: opacity 160ms ease-out;
    }

    .tip {
      transition: transform 140ms var(--ease-out);
    }
  }
</style>
