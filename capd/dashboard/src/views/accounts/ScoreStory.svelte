<script>
import { More, ScoreRing } from "../../components/cap/index.js";
import { countryName } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { readyEvent } from "../../polish/event-detail/known.js";
import { signalName } from "../explore/fields.js";
import { foldAt, SCORE_MEANINGS, SCORES, shortWhen } from "./profile.js";

let { explain, scores, kind = "user", moment, onopen } = $props();

const LIMIT = 6;
let expanded = $state({});

const placeOf = (p) =>
  [p.city, countryName(p.country) || p.country].filter(Boolean).join(", ");

const columns = $derived(
  SCORES.map(([id, label]) => {
    const pair = explain?.[id];
    const m = pair?.[moment];
    const now = pair?.latest?.value ?? scores?.[id]?.latest ?? null;
    const signals = (m?.factors ?? [])
      .map((f) => ({
        name: signalName(f.flag),
        points: f.points,
        href: pageHref(
          `/keys/${app.key.siteKey}/signals/${f.flag.slice(f.flag.indexOf(":") + 1)}`,
        ),
        note:
          f.flag === "signal:impossible_travel" && m.cameFrom
            ? `${placeOf(m.cameFrom)} to ${placeOf(m)}`
            : null,
      }))
      .sort((a, b) => b.points - a.points);
    const other = m
      ? m.value - signals.reduce((sum, s) => sum + s.points, 0)
      : 0;
    if (other)
      signals.push({
        name:
          id === "bot"
            ? "Widget check"
            : other < 0
              ? "Code passed"
              : "Other signals",
        points: other,
      });
    const value = m?.value ?? now;
    const total = signals.reduce((sum, x) => sum + Math.max(0, x.points), 0);
    let from = 0;
    for (const x of signals) {
      x.size = total ? (Math.max(0, x.points) / total) * value : 0;
      x.from = from;
      from += x.size;
    }
    return {
      id,
      label,
      value,
      now: moment === "peak" && m ? (now ?? 0) : null,
      peak: moment === "peak" || pair?.peak?.value > now ? pair?.peak : null,
      signals,
      big: signals.length > 0,
    };
  }),
);
const big = $derived(columns.filter((c) => c.big));
const small = $derived(columns.filter((c) => !c.big));
const signed = (n) => (n < 0 ? `−${-n}` : n);
let lit = $state(null);
const light = (id, s) => ({
  onpointerenter: (e) => {
    if (e.pointerType !== "touch" && s.size) lit = { id, ...s };
  },
  onpointerleave: () => {
    lit = null;
  },
  onfocusin: () => {
    if (s.size) lit = { id, ...s };
  },
  onfocusout: () => {
    lit = null;
  },
});
</script>

{#snippet head(c)}
  {@const on = lit?.id === c.id}
  <div class="flex min-w-0 items-center gap-3 {c.big ? '@min-[30rem]:@max-[42rem]:flex-col @min-[30rem]:@max-[42rem]:items-start @min-[30rem]:@max-[42rem]:gap-2' : ''}">
    <span class="dialed relative grid shrink-0" class:on>
      <ScoreRing value={c.value} label={c.label} size="md" />
      <svg class="absolute inset-0 {c.value >= 70 ? 'text-destructive' : c.value >= 40 ? 'text-warning' : 'text-success'}" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="20.25" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" pathLength="100" transform="rotate(-90 22 22)" stroke-dasharray="{on ? lit.size : 0} 100" stroke-dashoffset={on ? -lit.from : 0} />
      </svg>
    </span>
    <div class="flex min-w-0 flex-col">
      <h3 class="text-sm/5 font-medium" title={SCORE_MEANINGS[kind][c.id]}>{c.label}</h3>
      {#if c.peak}
        <p class="text-xs/5 text-muted-foreground tabular-nums">{c.now == null ? `Peak ${c.peak.value} on` : "Peak on"} <button type="button" class="cursor-pointer rounded-sm underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground" title="Open this event" onpointerenter={() => readyEvent(app.key.siteKey, c.peak.source ?? c.peak.id)} onclick={() => onopen(c.peak.source ?? c.peak.id)}>{shortWhen.format(c.peak.ts)}</button>{#if c.now != null}, <span class="whitespace-nowrap">{c.now} now</span>{/if}</p>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet name(s)}{#if s.href}<a href={s.href} class="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{s.name}</a>{:else}{s.name}{/if}{/snippet}

<div class="grid grid-cols-1 gap-x-6 gap-y-2.5 @min-[30rem]:grid-cols-3 @min-[42rem]:gap-x-10">
  {#each big as c (c.id)}
    {@const wide = big.length === 1}
    {@const count = wide || expanded[c.id] ? c.signals.length : foldAt(c.signals.length, LIMIT)}
    <div class="row-span-2 grid min-w-0 grid-rows-subgrid not-last:pb-4 @min-[30rem]:pb-0! {wide ? '@min-[30rem]:col-span-2' : ''}">
      {@render head(c)}
      <More class="self-start" more={count < c.signals.length} label="Show all {c.signals.length} {c.label.toLowerCase()} signals" onmore={() => (expanded[c.id] = true)}><ul class="text-[13px]/5 {wide ? 'gap-x-10 @min-[42rem]:columns-2' : ''}">
        {#each c.signals.slice(0, count) as s (s.name)}
          <li class="flex break-inside-avoid items-start justify-between gap-3 py-1" {...light(c.id, s)}>
            <span class="min-w-0 text-pretty">
              {@render name(s)}
              {#if s.note}<span class="block text-xs text-muted-foreground">{s.note}</span>{/if}
            </span>
            <span class="shrink-0 font-medium tabular-nums">{signed(s.points)}</span>
          </li>
        {/each}
      </ul></More>
    </div>
  {/each}
  {#if big.length}
    {#if small.length}<div class="row-span-2 flex min-w-0 flex-col gap-4">{#each small as c (c.id)}{@render head(c)}{/each}</div>{/if}
  {:else}
    {#each small as c (c.id)}{@render head(c)}{/each}
  {/if}
</div>

<style>
  .dialed > svg {
    opacity: 0;
    transition: opacity 150ms var(--ease-out);
  }

  .dialed :global(.arc) {
    transition: opacity 150ms var(--ease-out);
  }

  .on > svg {
    opacity: 1;
    transition-duration: 0ms;
  }

  .on :global(.arc) {
    opacity: 0.25;
    transition-duration: 0ms;
  }

  @media (prefers-reduced-motion: reduce) {
    .dialed > svg,
    .dialed :global(.arc) {
      transition: none;
    }
  }
</style>
