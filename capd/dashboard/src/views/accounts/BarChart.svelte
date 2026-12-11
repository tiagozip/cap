<script>
import { compact } from "../../lib/format.js";

let {
  bins: source,
  parts,
  bucket,
  height = 200,
  stacked = true,
  label,
  onpick,
  band,
  footer,
} = $props();

const DAY = 86_400_000;

let hover = $state(null);
let width = $state(0);
let full = $state(false);

const bins = $derived.by(() => {
  const capacity = width
    ? Math.max(
        1,
        Math.floor(width / (stacked ? 4 : Math.max(6, parts.length * 6))),
      )
    : source.length;
  const busy = source.filter((b) => parts.some(([k]) => b[k])).length;
  const daily =
    bucket < DAY && busy <= 12 && source.length * bucket >= 3 * DAY
      ? Math.round(DAY / bucket)
      : 1;
  const need = Math.max(
    daily,
    Math.ceil(source.length / Math.max(capacity, 1)),
  );
  const stride =
    need > 1 && bucket < DAY
      ? ([1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 168]
          .map((h) => Math.max(1, Math.round((h * 3_600_000) / bucket)))
          .find((n) => n >= need) ?? need)
      : need;
  const out = [];
  for (let i = 0; i < source.length; i += stride) {
    const slice = source.slice(i, i + stride);
    const row = {
      b: slice[0].b,
      end: slice.at(-1).b + bucket,
      marked: slice.some((b) => band?.bins.has(b.b)),
    };
    for (const [key] of parts)
      row[key] = slice.reduce((sum, b) => sum + (b[key] ?? 0), 0);
    out.push(row);
  }
  return out;
});
const selected = $derived(
  hover == null || !bins.length ? null : Math.min(hover, bins.length - 1),
);
const value = (b) =>
  stacked
    ? parts.reduce((sum, [k]) => sum + (b[k] ?? 0), 0)
    : Math.max(0, ...parts.map(([k]) => b[k] ?? 0));
const sums = $derived(bins.map(value));
const peak = $derived(Math.max(1, ...sums));
const typical = $derived.by(() => {
  const set = sums.filter(Boolean).sort((a, b) => a - b);
  return set.length >= 8 ? set[Math.floor((set.length - 1) * 0.9)] : null;
});
const fits = $derived(typical != null && peak > typical * 6);
const scale = $derived(
  fits && !full
    ? Math.max(...sums.filter((s) => s <= typical * 4)) * 1.1
    : peak,
);
const step = $derived.by(() => {
  const raw = scale / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const nice = [1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) * mag;
  return Math.max(1, Math.ceil(nice));
});
const top = $derived(step * Math.ceil(scale / step));
const over = $derived(sums.filter((s) => s > top).length);
const banded = (b) => b.marked;
const ticks = $derived(
  Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step),
);
const marks = $derived(
  bins.length < 2
    ? bins.map((_, i) => i)
    : [
        ...new Set(
          [0, 1, 2, 3].map((k) => Math.round((k * (bins.length - 1)) / 3)),
        ),
      ],
);
const tick = (ts) => {
  const d = new Date(ts);
  if (source.length * bucket <= 2 * DAY && (d.getHours() || d.getMinutes()))
    return d.toLocaleTimeString(undefined, { hour: "numeric" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
const stamp = (ts) =>
  new Date(ts).toLocaleString(
    undefined,
    bucket < DAY
      ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric" },
  );
const totals = $derived(
  Object.fromEntries(
    parts.map(([k]) => [k, bins.reduce((sum, b) => sum + (b[k] ?? 0), 0)]),
  ),
);
const active = $derived(bins[selected ?? -1]);
const span = $derived(
  active
    ? active.end - active.b > bucket
      ? `${stamp(active.b)} to ${stamp(active.end)}`
      : stamp(active.b)
    : "Total",
);
const shown = $derived(active ?? totals);
const readout = $derived(
  `${span}: ${parts.map(([k, name]) => `${(shown[k] ?? 0).toLocaleString()} ${name.toLowerCase()}`).join(", ")}`,
);

const pick = (e) => {
  if (!width || !bins.length) return;
  hover = Math.min(
    bins.length - 1,
    Math.max(0, Math.floor((e.offsetX / width) * bins.length)),
  );
};

const keys = (e) => {
  const moves = {
    ArrowLeft: -1,
    ArrowRight: 1,
  };
  if (!bins.length) return;
  if (e.key === "Enter" && active && onpick) {
    e.preventDefault();
    onpick(active.b, active.end);
    return;
  }
  if (e.key === "Home" || e.key === "End") {
    e.preventDefault();
    hover = e.key === "Home" ? 0 : bins.length - 1;
    return;
  }
  if (!(e.key in moves)) return;
  e.preventDefault();
  hover = Math.min(
    bins.length - 1,
    Math.max(0, (selected ?? bins.length - 1) + moves[e.key]),
  );
};
</script>

<div class="flex flex-col gap-3">
  <div class="flex min-h-5 flex-wrap items-baseline gap-x-5 gap-y-1 text-sm" aria-hidden="true">
    {#if parts.length > 1}
      {#each parts as [k, name, color] (k)}
        <span class="flex items-baseline gap-1.5">
          <span style:color>{name}</span>
          <span class="font-medium tabular-nums">{compact(shown[k] ?? 0)}</span>
        </span>
      {/each}
    {/if}
    {#if band?.bins.size}
      <span class="text-xs text-muted-foreground">{band.legend}</span>
    {/if}
    <span class="ms-auto text-xs text-muted-foreground tabular-nums">
      {#if active}{#if band && banded(active)}<span class="me-2 text-destructive">{band.label}</span>{/if}{span}{#if parts.length === 1}<span class="ms-2 font-medium text-foreground">{compact(shown[parts[0][0]] ?? 0)}</span>{/if}{/if}
    </span>
  </div>

  <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
    <div class="relative w-7 text-end text-xs text-faint-foreground tabular-nums" style:height="{height}px" aria-hidden="true">
      {#each ticks as t (t)}
        <span class="absolute end-0 -translate-y-1/2 leading-none" style:top="{100 - (t / top) * 100}%">{compact(t)}</span>
      {/each}
    </div>
    <div class="relative" style:height="{height}px">
      {#each ticks as t (t)}
        <span class="pointer-events-none absolute inset-x-0 h-px {t ? 'bg-border/50' : 'bg-border'}" style:top="{100 - (t / top) * 100}%" aria-hidden="true"></span>
      {/each}
      <div
        class="relative flex h-full items-end gap-px rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring {onpick ? 'cursor-pointer' : 'cursor-crosshair'}"
        role="slider"
        tabindex="0"
        aria-label={onpick ? `${label}. Press Enter to open a bucket's events.` : label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, bins.length - 1)}
        aria-valuenow={selected ?? Math.max(0, bins.length - 1)}
        aria-valuetext={readout}
        bind:clientWidth={width}
        onpointermove={pick}
        onpointerleave={(e) => { if (!e.currentTarget.matches(":focus-visible")) hover = null; }}
        onfocus={() => { if (hover == null && bins.length) hover = bins.length - 1; }}
        onclick={(e) => { if(e.detail) pick(e); const hit = bins[hover ?? -1]; if(hit) onpick?.(hit.b,hit.end); }}
        onkeydown={keys}
        onblur={() => (hover = null)}
      >
        {#each bins as b, i (b.b)}
          {@const sum = sums[i]}
          {@const cut = sum > top}
          <div class="pointer-events-none relative flex h-full min-w-0 flex-1 items-end justify-center rounded-[2px] {selected === i ? 'bg-foreground/6' : banded(b) ? 'bg-destructive/10' : ''}">
            {#if stacked}
              <div class="flex w-full max-w-6 flex-col-reverse overflow-hidden rounded-t-[2px]" style:height="{sum ? Math.min(100, Math.max(2, (sum / top) * 100)) : 0}%">
                {#each parts as [k, , color] (k)}
                  {#if b[k]}<span class="w-full shrink-0" style:flex-grow={b[k]} style:background={color}></span>{/if}
                {/each}
              </div>
            {:else}
              <div class="flex h-full w-full max-w-10 items-end justify-center gap-0.5">
                {#each parts as [k, , color] (k)}
                  <span class="min-w-0 flex-1 rounded-t-[2px]" style:height="{b[k] ? Math.min(100, Math.max(2, (b[k] / top) * 100)) : 0}%" style:background={color}></span>
                {/each}
              </div>
            {/if}
            {#if cut}<span class="absolute inset-x-0 top-1.5 h-0.5 bg-background"></span>{/if}
          </div>
        {/each}
      </div>
    </div>
    <div></div>
    <div class="relative mt-2 h-4 text-xs text-faint-foreground tabular-nums" aria-hidden="true">
      {#each marks as m, j (m)}
        <span class="absolute whitespace-nowrap {j === 0 ? 'start-0' : j === marks.length - 1 ? 'end-0' : '-translate-x-1/2'}" style:left={j === 0 || j === marks.length - 1 ? undefined : `${((m + 0.5) / bins.length) * 100}%`}>{tick(bins[m].b)}</span>
      {/each}
    </div>
  </div>

  {#if fits || footer}
    <div class="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
      {#if fits}
        <p>
          {#if full}Peak: {compact(peak)}{:else}{over === 1 ? "1 bar is" : `${over} bars are`} taller than shown{/if}
        </p>
        <button type="button" class="min-h-6 cursor-pointer rounded-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onclick={() => (full = !full)}>{full ? "Fit to most bars" : "Show full scale"}</button>
      {/if}
      {#if footer}<div class="ms-auto flex items-center gap-3">{@render footer()}</div>{/if}
    </div>
  {/if}
</div>
