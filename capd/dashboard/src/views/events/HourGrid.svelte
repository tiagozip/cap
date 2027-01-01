<script>
import { TipBody } from "../../components/ui/chart/plot.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";

let { hours, color = "var(--chart-3)", onpick } = $props();

const HOUR = 3_600_000;
const TIP = 224;
const DAYS = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
    new Date(2024, 0, 1 + i),
  ),
);
const hourFmt = new Intl.DateTimeFormat(locale, { hour: "numeric" });
const dateFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
});
const hourLabel = (h) => hourFmt.format(new Date(2024, 0, 1, h));

let hover = $state(null);
let node = $state(null);
let spot = $state(null);
const uid = $props.id();

const grid = $derived.by(() => {
  const cells = Array.from({ length: 7 * 24 }, () => ({
    n: 0,
    bad: 0,
    last: 0,
    weeks: 0,
  }));
  for (const r of hours) {
    const d = new Date(r.b);
    const cell = cells[((d.getDay() + 6) % 7) * 24 + d.getHours()];
    cell.n += r.n;
    cell.bad += r.bad;
    cell.weeks++;
    cell.last = Math.max(cell.last, r.b);
  }
  return cells;
});
const dayOf = (d) => grid.slice(d * 24, d * 24 + 24);
const max = $derived(Math.max(1, ...grid.map((c) => c.n)));

const rows = $derived.by(() => {
  const all = DAYS.map((_, d) => d);
  if (!hours.length) return all;
  const at = hours.map((r) => r.b);
  if (Math.max(...at) - Math.min(...at) >= 5 * 24 * HOUR) return all;
  return all.filter((d) => dayOf(d).some((c) => c.weeks));
});

const fill = (c) =>
  c.n
    ? `color-mix(in oklab, ${color} ${Math.round(12 + (c.n / max) * 88)}%, var(--muted))`
    : "var(--muted)";

const pick = (i) => {
  const { last } = grid[i];
  if (last) onpick(last, last + HOUR);
};

$effect(() => {
  const cell = hover != null && document.getElementById(`${uid}-${hover}`);
  if (!cell || !node) {
    spot = null;
    return;
  }
  const box = node.getBoundingClientRect();
  const at = cell.getBoundingClientRect();
  const middle = at.left + at.width / 2 - box.left;
  spot = {
    x: Math.max(0, Math.min(middle - TIP / 2, box.width - TIP)),
    y: at.bottom - box.top + 8,
  };
});

function onkeydown(e) {
  const day = hover == null ? rows[0] : Math.floor(hover / 24);
  const hour = hover == null ? 0 : hover % 24;
  const row = rows.indexOf(day);
  const next = {
    ArrowRight: () => day * 24 + ((hour + 1) % 24),
    ArrowLeft: () => day * 24 + ((hour + 23) % 24),
    ArrowDown: () => rows[(row + 1) % rows.length] * 24 + hour,
    ArrowUp: () => rows.at(row - 1) * 24 + hour,
    Home: () => day * 24,
    End: () => day * 24 + 23,
  }[e.key];
  if (next) {
    e.preventDefault();
    hover = hover == null ? day * 24 : next();
  } else if (e.key === "Enter" && hover != null) {
    e.preventDefault();
    pick(hover);
  } else if (e.key === "Escape" && hover != null) {
    e.preventDefault();
    hover = null;
  }
}
</script>

<div class="relative" bind:this={node}>
  <div
    class="-m-1 flex flex-col gap-1 rounded-md p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    role="grid"
    tabindex="0"
    aria-activedescendant={hover == null ? undefined : `${uid}-${hover}`}
    aria-label="Events by weekday and hour, in your time zone. Use the arrow keys to read each hour and Enter to see its events."
    {onkeydown}
    onclick={(e) => {
      const cell = e.target.closest?.("[data-cell]");
      if (cell) pick(Number(cell.dataset.cell));
    }}
    onfocusout={() => (hover = null)}
    onpointerleave={() => (hover = null)}
  >
    {#each rows as d (d)}
      <div class="grid grid-cols-[2.25rem_1fr_2.5rem] items-center gap-2" role="row">
        <span role="rowheader" class="text-[11px] text-muted-foreground">{DAYS[d]}</span>
        <div class="grid grid-cols-24 gap-[2px] sm:gap-[3px]" role="presentation">
          {#each dayOf(d) as c, h (h)}
            {@const i = d * 24 + h}
            <span
              id="{uid}-{i}"
              data-cell={i}
              role="gridcell"
              tabindex="-1"
              aria-label="{DAYS[d]}, {hourLabel(h)}, {c.n.toLocaleString(locale)} events"
              class="h-6 rounded-[2px] sm:h-8 {c.last ? 'cursor-pointer' : ''} {hover === i ? 'outline outline-1 outline-offset-1 outline-foreground/70' : ''}"
              style:background={fill(c)}
              onpointerenter={() => (hover = i)}
            ></span>
          {/each}
        </div>
        <span class="text-right text-[11px] text-muted-foreground tabular-nums" aria-hidden="true">{compact(dayOf(d).reduce((a, c) => a + c.n, 0))}</span>
      </div>
    {/each}
    <div class="grid grid-cols-[2.25rem_1fr_2.5rem] gap-2" aria-hidden="true">
      <div class="relative col-start-2 h-4 text-[11px] text-muted-foreground">
        {#each [0, 6, 12, 18] as h (h)}
          <span class="absolute" style:left="{(h / 24) * 100}%">{hourLabel(h)}</span>
        {/each}
      </div>
    </div>
  </div>
  {#if spot && hover != null}
    {@const c = grid[hover]}
    {@const time = `${hourLabel(hover % 24)} to ${hourLabel((hover + 1) % 24)}`}
    <div
      class="pointer-events-none absolute top-0 left-0 z-30 rounded-lg bg-popover p-2.5 text-xs text-popover-foreground shadow-overlay"
      style:width="{TIP}px"
      style:translate="{spot.x}px {spot.y}px"
      aria-hidden="true"
    >
      <TipBody
        title="{DAYS[Math.floor(hover / 24)]}{c.weeks === 1 ? ` ${dateFmt.format(c.last)}` : ''}, {time}"
        rows={[
          { label: "Events", value: c.n.toLocaleString(locale) },
          ...(c.bad ? [{ label: "Flagged or blocked", value: c.bad.toLocaleString(locale) }] : []),
        ]}
        hint={c.weeks > 1 ? `${c.weeks} weeks in total, opens ${dateFmt.format(c.last)}` : null}
      />
    </div>
  {/if}
</div>
