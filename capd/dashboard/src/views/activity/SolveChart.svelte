<script>
import { latency } from "../../lib/format.js";
import Bars from "./Bars.svelte";

let { solve } = $props();

const PER_DOUBLING = 4;
const TICKS = [100, 250, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000];

let hover = $state(null);

const ms = (r) => r.b * solve.size + solve.size / 2;
const step = (v) =>
  Math.floor(PER_DOUBLING * Math.log2(Math.max(solve.size, v) / solve.size));
const edge = (k) => solve.size * 2 ** (k / PER_DOUBLING);

const span = $derived.by(() => {
  if (!solve.rows.length) return { lo: 0, hi: 1 };
  const ks = solve.rows.map((r) => step(ms(r)));
  return { lo: Math.min(...ks), hi: Math.max(...ks) + 1 };
});

const bins = $derived.by(() => {
  const out = Array.from({ length: span.hi - span.lo }, (_, i) => ({
    k: span.lo + i,
    from: edge(span.lo + i),
    to: edge(span.lo + i + 1),
    pass: 0,
    flagged: 0,
    blocked: 0,
  }));
  for (const r of solve.rows) {
    const bin = out[step(ms(r)) - span.lo];
    if (!bin) continue;
    if (r.outcome === "block") bin.blocked += r.n;
    else {
      bin.flagged += r.flagged;
      bin.pass += r.n - r.flagged;
    }
  }
  return out;
});

const at = (v) =>
  (PER_DOUBLING * Math.log2(Math.max(solve.size, v) / solve.size) - span.lo) /
  (span.hi - span.lo);

const ticks = $derived(
  TICKS.filter((v) => v >= edge(span.lo) && v <= edge(span.hi)).map((v) => ({
    x:
      (PER_DOUBLING * Math.log2(v / solve.size) - span.lo) /
      (span.hi - span.lo),
    label: latency(v).replace(/\.0s$/, "s"),
  })),
);

const median = $derived.by(() => {
  const sorted = [...solve.rows].sort((a, b) => a.b - b.b);
  const total = sorted.reduce((a, r) => a + r.n, 0);
  let seen = 0;
  for (const r of sorted) {
    seen += r.n;
    if (seen >= total / 2) return ms(r);
  }
  return null;
});
</script>

{#snippet marks()}
  {#if median != null}
    {@const x = Math.min(1, Math.max(0, at(median)))}
    <div class="pointer-events-none absolute inset-0 z-10 border-s border-dashed border-foreground/35" style:translate="{x * 100}% 0">
      <span class="absolute start-0 -top-4 rounded-[4px] px-1 text-[11px] leading-4 whitespace-nowrap text-muted-foreground tabular-nums {x > 0.75 ? '-translate-x-full -ms-1' : 'ms-1'}">Median {latency(median)}</span>
    </div>
  {/if}
{/snippet}

<Bars
  {bins}
  {marks}
  bind:hover
  label="Solves by how long the proof of work took"
  title={(b) => `${latency(b.from)} to ${latency(b.to)}`}
  {ticks}
  empty="No solves in this period"
/>
