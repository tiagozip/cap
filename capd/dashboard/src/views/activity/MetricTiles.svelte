<script>
import { untrack } from "svelte";
import Icon from "../../components/Icon.svelte";
import { swatchFill } from "../../components/ui/chart/colors.js";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";

let {
  metrics,
  metric = $bindable(),
  summary,
  previous,
  partial = false,
  whole,
  class: cls = "lg:grid-cols-6",
} = $props();

let group = $state(null);
let pill = $state(null);
let keyed = false;
let placed;

$effect(() => {
  metric;
  const el = group;
  if (!el) return;
  const place = () => {
    const on = el.querySelector('[data-state="on"]');
    const was = untrack(() => pill);
    const moved = placed !== metric;
    if (
      on &&
      was &&
      !moved &&
      was.x === on.offsetLeft &&
      was.y === on.offsetTop &&
      was.w === on.offsetWidth &&
      was.h === on.offsetHeight
    )
      return;
    placed = metric;
    pill = on
      ? {
          x: on.offsetLeft,
          y: on.offsetTop,
          w: on.offsetWidth,
          h: on.offsetHeight,
          joined: on.offsetTop + on.offsetHeight > el.clientHeight - 8,
          start: on.offsetLeft < 2,
          end: on.offsetLeft + on.offsetWidth > el.clientWidth - 2,
          glides: !!was && moved && !keyed,
        }
      : null;
  };
  place();
  const ro = new ResizeObserver(place);
  ro.observe(el);
  return () => ro.disconnect();
});

const compared = $derived(
  !!previous && !partial && !(whole && !previous[whole]),
);

const delta = (cur, prev) => {
  if (prev == null || (!cur && !prev)) return null;
  if (!prev) return { up: true, text: "New" };
  const pct = Math.round(((cur - prev) / prev) * 100);
  return { up: pct > 0, pct: Math.abs(pct), text: "0%" };
};
</script>

{#snippet change(m, cur, prev, format)}
  {@const d = delta(cur, prev)}
  {#if d}
    <span
      class="inline-flex items-center gap-0.5 text-sm tabular-nums {d.pct === 0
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
      title="Was {format(prev)}"
    >
      {#if d.pct !== 0}
        <span class="flex {d.up ? '' : '-scale-y-100'}"><Icon name="trendUp" size={12} stroke={2.25} /></span>
        <span class="sr-only">{d.up ? "Up" : "Down"}</span>
      {/if}
      {#if d.pct}{d.pct}%{:else}{d.text}{/if}
      <span class="sr-only">from {format(prev)}</span>
    </span>
  {/if}
{/snippet}

<svelte:window onkeydowncapture={() => (keyed = true)} onpointerdowncapture={() => (keyed = false)} />

<ToggleGroup
  type="single"
  spacing={1}
  aria-label="Chart metric"
  bind:value={() => metric, (v) => v && (metric = v)}
  bind:ref={group}
  class="relative grid w-full grid-cols-2 items-stretch pb-1 sm:grid-cols-3 {cls}"
>
  {#if import.meta.env.SSR}
    <span aria-hidden="true" class="pointer-events-none absolute inset-x-0 top-0 -bottom-4 overflow-hidden rounded-t-lg"><span class="still absolute top-0 left-0 rounded-t-lg bg-background"></span></span>
  {/if}
  {#if pill}
    <span aria-hidden="true" class="pointer-events-none absolute inset-x-0 top-0 -bottom-4 overflow-hidden rounded-t-lg">
    <span
      class="pill absolute top-0 left-0 rounded-t-lg bg-background {pill.joined ? 'joined' : 'rounded-b-lg'} {pill.start ? 'start' : ''} {pill.end ? 'end' : ''} {pill.glides ? 'transition-[translate,width,height] duration-450 ease-(--spring-soft) motion-reduce:transition-none' : ''}"
      style:translate="{pill.x}px {pill.y}px"
      style:width="{pill.w}px"
      style:height="{pill.h + (pill.joined ? 16 : 0)}px"
    ></span>
    </span>
  {/if}
  {#each metrics as m, k (m.id)}
    {@const on = metric === m.id}
    <ToggleGroupItem
      value={m.id}
      aria-keyshortcuts={String(k + 1)}
      class="group/tile relative h-auto min-w-0 cursor-pointer flex-col items-start justify-start gap-1 rounded-lg px-4 py-3 text-left font-normal whitespace-normal touch [&_svg:not([class*='size-'])]:size-3 hover:bg-transparent data-[state=on]:bg-transparent data-[state=on]:hover:bg-transparent [@media(hover:hover)]:hover:bg-background/50 [@media(hover:hover)]:data-[state=on]:hover:bg-transparent [@media(hover:hover)]:hover:[&>span:first-child]:text-foreground"
    >
      <span class="flex items-center gap-1.5 text-sm {on ? 'text-foreground' : 'text-muted-foreground'}">
        {#if m.swatch}<span class="size-2 shrink-0 rounded-[2px]" style:background={swatchFill(m.color)} aria-hidden="true"></span>{/if}
        {m.label}
      </span>
      <span class="flex min-h-7 flex-wrap items-baseline gap-x-2 lg:max-xl:min-h-12 lg:max-xl:flex-col">
        {#if summary}{@const s = summary}
          {#if m.slow && !s[m.id]}
            <span class="text-xl font-semibold text-faint-foreground"><span aria-hidden="true">–</span><span class="sr-only">No solves in this period</span></span>
          {:else}
            <span class="text-xl font-semibold tabular-nums">{(m.format ?? compact)(s[m.id])}</span>
            {#if compared}{@render change(m, s[m.id], previous[m.id], m.format ?? compact)}{/if}
          {/if}
        {/if}
      </span>
    </ToggleGroupItem>
  {/each}
</ToggleGroup>

<style>
  .still {
    width: calc((100% - 4px) / 2);
    height: calc((100% - 28px) / 3);
    border-radius: var(--radius-lg);
  }

  @media (width >= 40rem) {
    .still {
      width: calc((100% - 8px) / 3);
      height: calc((100% - 24px) / 2);
    }
  }

  @media (width >= 64rem) {
    .still {
      width: calc((100% - 20px) / 6);
      height: calc(100% - 4px);
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    }

    .still::after {
      content: "";
      position: absolute;
      bottom: 12px;
      left: 100%;
      width: 10px;
      height: 10px;
      background: inherit;
      mask: radial-gradient(circle at 100% 0, transparent 9.5px, #000 10px);
    }
  }

  .pill::before,
  .pill::after {
    content: "";
    position: absolute;
    bottom: 12px;
    width: 10px;
    height: 10px;
    background: inherit;
    opacity: 0;
    transition: opacity 160ms var(--ease-out);
  }

  .pill::before {
    right: 100%;
    mask: radial-gradient(circle at 0 0, transparent 9.5px, #000 10px);
  }

  .pill::after {
    left: 100%;
    mask: radial-gradient(circle at 100% 0, transparent 9.5px, #000 10px);
  }

  .joined:not(.start)::before,
  .joined:not(.end)::after {
    opacity: 1;
  }
</style>
