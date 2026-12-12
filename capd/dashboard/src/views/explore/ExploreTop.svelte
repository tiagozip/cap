<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { compact } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { FIELD_LABELS, valueLabel } from "./fields.js";

let { field, rows = [], other = 0, onpick } = $props();

const flags = $derived(field === "signal" || field === "flag");
const total = $derived(rows.reduce((a, r) => a + r.n, 0) + other);
const peak = $derived(Math.max(1, ...rows.map((r) => r.n)));
const share = (n) => {
  const p = (n / Math.max(1, total)) * 100;
  return p >= 10 || !p ? `${Math.round(p)}%` : `${p.toFixed(1)}%`;
};
$effect(() => {
  if (field === "account" && rows.length)
    wantLabels(
      app.key.siteKey,
      rows.map((r) => r.value),
    );
});

const label = (v) =>
  flags ? valueLabel("flag", v) : valueLabel(field, v, accountLabels);
</script>

<figure class="flex flex-col gap-2">
  <figcaption class="sr-only">{FIELD_LABELS[field] ?? field} by events</figcaption>
  {#if !rows.length}
    <p class="py-8 text-center text-sm text-muted-foreground">No events in this range have a value for {(FIELD_LABELS[field] ?? field).toLowerCase()}.</p>
  {:else}
    <ol class="flex flex-col" aria-label="Top {(FIELD_LABELS[field] ?? field).toLowerCase()} values">
      {#each rows as r (r.value)}
        {@const text = label(r.value)}
        <li>
          <button
            type="button"
            class="trail grid h-8 w-full cursor-pointer grid-cols-[minmax(0,3fr)_minmax(0,1fr)_3rem_2.75rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3.5rem_3rem] md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_3.5rem_3rem] items-center gap-3 rounded-md px-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
            title="Filter to {text}"
            aria-label="{text}, {r.n.toLocaleString()} events, {share(r.n)}. Filter to it."
            onclick={() => onpick?.(field, field === "signal" ? String(r.value).replace(/^signal:/, "") : r.value)}
          >
            <span class="flex min-w-0 items-baseline gap-1.5">
              {#if field === "agent"}<AgentIcon id={r.value} size={14} class="self-center" />{/if}
              <span class="truncate">{text}</span>
              {#if r.label}<span class="truncate text-xs text-muted-foreground">{r.label}</span>{/if}
            </span>
            <span class="h-1.5 overflow-hidden rounded-[2px] bg-foreground/[0.06]">
              <span class="bar block h-full rounded-[2px]" style:background="var(--chart-2)" style:transform="scaleX({r.n / peak})"></span>
            </span>
            <span class="text-end font-medium tabular-nums">{compact(r.n)}</span>
            <span class="text-end text-muted-foreground tabular-nums">{share(r.n)}</span>
          </button>
        </li>
      {/each}
      {#if other}
        <li class="grid h-8 grid-cols-[minmax(0,3fr)_minmax(0,1fr)_3rem_2.75rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3.5rem_3rem] md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_3.5rem_3rem] items-center gap-3 px-2 text-sm text-muted-foreground">
          <span class="truncate">Everything else</span>
          <span aria-hidden="true"></span>
          <span class="text-end tabular-nums">{compact(other)}</span>
          <span class="text-end tabular-nums">{share(other)}</span>
        </li>
      {/if}
    </ol>
  {/if}
</figure>

<style>
  .bar {
    transform-origin: left;
  }

  :global([dir="rtl"]) .bar {
    transform-origin: right;
  }

  @media (prefers-reduced-motion: no-preference) {
    .bar {
      transition: transform 360ms var(--ease-out);
    }
  }
</style>
