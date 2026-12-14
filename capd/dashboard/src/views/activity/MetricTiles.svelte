<script>
import { untrack } from "svelte";
import { Bone, Skeleton } from "../../components/cap/index.js";
import Odometer from "../../components/cap/Odometer.svelte";
import Icon from "../../components/Icon.svelte";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";

let {
  metrics,
  metric = $bindable(),
  summary,
  previous,
  partial = false,
  since = "",
  class: cls = "lg:grid-cols-6",
} = $props();

let group = $state(null);
let pill = $state(null);

$effect(() => {
  metric;
  const el = group;
  if (!el) return;
  const place = () => {
    const on = el.querySelector('[data-state="on"]');
    pill = on
      ? {
          x: on.offsetLeft,
          y: on.offsetTop,
          w: on.offsetWidth,
          h: on.offsetHeight,
          ready: untrack(() => pill) != null,
        }
      : null;
  };
  place();
  const ro = new ResizeObserver(place);
  ro.observe(el);
  return () => ro.disconnect();
});

const delta = (cur, prev) => {
  if (prev == null || (!cur && !prev)) return null;
  if (!prev) return { up: true, text: "New" };
  const pct = Math.round(((cur - prev) / prev) * 100);
  return {
    up: pct > 0,
    flat: pct === 0,
    text: pct ? `${Math.abs(pct)}%` : "No change",
  };
};
</script>

{#snippet metricSkeleton()}
  <span class="flex flex-col items-start gap-0.5">
    <span class="flex h-8 items-center"><Bone height="1.375rem" width="3rem" radius="6px" /></span>
    <span class="flex h-4 items-center"><Bone height="0.625rem" width="5rem" radius="4px" /></span>
  </span>
{/snippet}

{#snippet change(m, cur, prev, format)}
  {@const d = delta(cur, prev)}
  {#if d}
    <span class="grid text-xs tabular-nums">
    <span
      class="col-start-1 row-start-1 inline-flex items-center gap-0.5 motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:ease-(--ease-out) [@media(hover:hover)]:group-hover/tile:-translate-y-1 [@media(hover:hover)]:group-hover/tile:opacity-0 {d.flat
        ? 'text-muted-foreground'
        : m.bad
          ? d.up
            ? 'text-destructive'
            : 'text-success-ink'
          : m.slow
            ? d.up
              ? 'text-warning-ink'
              : 'text-success-ink'
            : 'text-muted-foreground'}"
    >
      {#if !d.flat}
        <Icon name={d.up ? "trendUp" : "trendDown"} size={12} stroke={2.25} />
        <span class="sr-only">{d.up ? "Up" : "Down"}</span>
      {/if}
      {d.text}
      {#if since}<span class="ms-0.5 whitespace-nowrap text-muted-foreground">vs {since}</span>{/if}
      <span class="sr-only">from {format(prev)}</span>
    </span>
    <span aria-hidden="true" class="col-start-1 row-start-1 translate-y-1 text-muted-foreground opacity-0 motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:ease-(--ease-out) [@media(hover:hover)]:group-hover/tile:translate-y-0 [@media(hover:hover)]:group-hover/tile:opacity-100">from {format(prev)}</span>
    </span>
  {:else if partial !== "all"}
    <span class="text-xs text-muted-foreground">{partial ? "Not enough earlier data" : "No earlier data"}</span>
  {/if}
{/snippet}

<ToggleGroup
  type="single"
  spacing={1}
  aria-label="Chart metric"
  bind:value={() => metric, (v) => v && (metric = v)}
  bind:ref={group}
  class="relative grid w-full grid-cols-2 items-stretch pb-1 sm:grid-cols-3 {cls}"
>
  {#if pill}
    <span
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 rounded-lg bg-background {pill.ready ? 'transition-[translate,width,height] duration-300 ease-(--ease-out) motion-reduce:transition-none' : ''}"
      style:translate="{pill.x}px {pill.y}px"
      style:width="{pill.w}px"
      style:height="{pill.h}px"
    ></span>
  {/if}
  {#each metrics as m, k (m.id)}
    {@const on = metric === m.id}
    <ToggleGroupItem
      value={m.id}
      aria-keyshortcuts={String(k + 1)}
      class="group/tile relative h-auto min-w-0 cursor-pointer flex-col items-start justify-start gap-0.5 rounded-lg px-4 py-3 text-left font-normal whitespace-normal transition-none! [&_svg:not([class*='size-'])]:size-3 hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:hover:bg-transparent [@media(hover:hover)]:hover:bg-background/50 [@media(hover:hover)]:data-[state=on]:hover:bg-transparent [@media(hover:hover)]:hover:[&>span:first-child]:text-foreground"
    >
      <span class="flex items-center gap-1.5 text-sm {on ? 'text-foreground' : 'text-muted-foreground'}">
        {m.label}
      </span>
      <Skeleton data={summary} skeleton={metricSkeleton}>
        {#snippet children(s)}
          <span class="flex flex-col items-start gap-0.5">
            {#if m.slow && !s[m.id]}
              <span class="text-2xl font-semibold text-faint-foreground" title="No solves in this period">–</span>
              <span class="text-xs text-muted-foreground">No solves yet</span>
            {:else}
              <Odometer class="text-2xl font-semibold" value={s[m.id]} format={m.format ?? compact} />
              {@render change(m, s[m.id], partial ? null : previous?.[m.id], m.format ?? compact)}
            {/if}
          </span>
        {/snippet}
      </Skeleton>
    </ToggleGroupItem>
  {/each}
</ToggleGroup>
