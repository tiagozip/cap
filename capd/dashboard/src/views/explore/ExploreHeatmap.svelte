<script>
let { cells = [], tz } = $props();

const dayShort = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  timeZone: "UTC",
});
const dayLong = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  timeZone: "UTC",
});
const hourFmt = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  timeZone: "UTC",
});
const spanFmt = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});
const at = (day, hour = 0) => new Date(Date.UTC(2024, 0, 1 + day, hour));

const days = [0, 1, 2, 3, 4, 5, 6];
const hours = Array.from({ length: 24 }, (_, h) => h);
const max = $derived(Math.max(1, ...cells));
const total = $derived(cells.reduce((a, n) => a + n, 0));
const busiest = $derived(cells.indexOf(Math.max(...cells)));

let hover = $state(null);

const describe = (i) => {
  const day = Math.floor(i / 24);
  const hour = i % 24;
  return `${dayLong.format(at(day))}, ${spanFmt.format(at(day, hour))} to ${spanFmt.format(at(day, hour + 1))}`;
};

const shown = $derived(hover ?? (total ? busiest : null));
</script>

<figure class="flex flex-col gap-2">
  <div
    class="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-[3px] select-none"
    role="img"
    aria-label="Events by day of week and hour{tz ? ` in ${tz}` : ''}. {total ? `Busiest: ${describe(busiest)}, ${cells[busiest].toLocaleString()} events.` : 'No events in this range.'}"
    onpointerleave={() => (hover = null)}
  >
    {#each days as d (d)}
      <span class="flex items-center text-[11px] text-muted-foreground" aria-hidden="true">{dayShort.format(at(d))}</span>
      {#each hours as h (h)}
        {@const i = d * 24 + h}
        {@const n = cells[i] ?? 0}
        <span
          class="cell h-5 rounded-[3px] sm:h-6 {hover === i ? 'ring-1 ring-foreground/40' : ''}"
          style:background={n ? `color-mix(in oklab, var(--chart-2) ${Math.round(14 + (n / max) * 86)}%, transparent)` : "color-mix(in oklab, var(--foreground) 5%, transparent)"}
          aria-hidden="true"
          onpointerenter={() => (hover = i)}
        ></span>
      {/each}
    {/each}
    <span aria-hidden="true"></span>
    {#each hours as h (h)}
      <span class="h-4 overflow-visible text-[11px] whitespace-nowrap text-muted-foreground tabular-nums" aria-hidden="true">{h % 6 ? "" : hourFmt.format(at(0, h))}</span>
    {/each}
  </div>
  <p class="flex min-h-5 flex-wrap items-baseline gap-x-2 gap-y-0.5 ps-[2.25rem] text-xs text-muted-foreground [&>span]:whitespace-nowrap" aria-hidden="true">
    {#if shown != null}
      <span>{hover == null ? "Busiest hour" : describe(shown)}</span>
      {#if hover == null}<span>{describe(shown)}</span>{/if}
      <span class="font-medium text-foreground tabular-nums">{(cells[shown] ?? 0).toLocaleString()} events</span>
    {:else}
      No events in this range
    {/if}
    {#if tz}<span class="ms-auto">{tz.replaceAll("_", " ")}</span>{/if}
  </p>
</figure>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .cell {
      transition: background-color 240ms ease-out;
    }
  }
</style>
