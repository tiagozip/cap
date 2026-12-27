<script>
import { Button, Icon, Segmented } from "../../../components/cap/index.js";
import LoadBar from "../../../components/cap/LoadBar.svelte";
import { compact, when } from "../../../lib/format.js";
import { countryName } from "../../../lib/geo.js";
import { nf } from "../../../lib/locale.js";
import { pageHref } from "../../../lib/state.svelte.js";
import BarChart from "../../accounts/BarChart.svelte";
import { eventsHref, loadMatches, ruleOf } from "./details.svelte.js";
import WeekChart from "./WeekChart.svelte";

let { row, activity } = $props();

const RANGES = [
  ["24h", "24 hours"],
  ["7d", "7 days"],
  ["30d", "30 days"],
];
const PARTS = [["n", "Matches", "var(--chart-3)"]];
const TOPS = [
  ["country", "Countries", (v) => countryName(v) ?? v],
  ["asn_org", "Networks", (v) => v],
  ["browser", "Browsers", (v) => v],
];

let range = $state("7d");
let data = $state.raw(null);
let failed = $state(false);
let loading = $state(false);

const filter = $derived(row.filter);
const rule = $derived(ruleOf(row));

$effect(() => {
  if (!rule) return;
  const wanted = range;
  let gone = false;
  loading = true;
  failed = false;
  loadMatches(filter, wanted).then(([stats, top]) => {
    if (gone) return;
    loading = false;
    failed = !stats?.rules;
    if (failed) return;
    data = {
      ...stats.range,
      range: wanted,
      rule: stats.rules[rule] ?? { hits: 0, visitors: 0, ips: 0, series: [] },
      top: top?.error ? {} : (top ?? {}),
    };
  });
  return () => {
    gone = true;
  };
});

const known = $derived(
  data?.rule ?? (rule && range === "7d" ? activity[rule] : undefined),
);
const count = $derived(known?.hits ?? row.count);
const bins = $derived(
  data?.rule.series.map((n, i) => ({ b: data.from + i * data.bucket, n })) ??
    [],
);
const totals = $derived(
  [
    [count, "match", "matches"],
    [known?.visitors, "visitor", "visitors"],
    [known?.ips, "IP", "IPs"],
  ].filter(([n], i) => !i || n),
);
const past = $derived(
  rule
    ? known
    : row.rules
      ? row.rules
          .map((r) => activity[r.id])
          .filter((a) => a?.last)
          .reduce(
            (all, a) => ({
              first: Math.min(all.first ?? a.first, a.first),
              last: Math.max(all.last ?? a.last, a.last),
            }),
            {},
          )
      : { last: row.last },
);
const times = $derived(
  [
    count && past?.first && ["First match in this period", when(past.first)],
    past?.last && ["Last match", when(past.last)],
  ].filter(Boolean),
);
const events = $derived(count ? eventsHref(row, data?.range) : null);
</script>

<div class="flex min-h-8 items-center justify-between gap-4">
  <h3 class="text-sm font-semibold">Matches{#if !rule}<span class="ms-2 font-normal text-muted-foreground tabular-nums" title={nf.format(count)}>{row.estimated && count ? "About " : ""}{compact(count)}</span>{/if}</h3>
  {#if rule}
    <span class="relative shrink-0">
      <Segmented label="Period" size="sm" bind:value={range} options={RANGES} />
      <LoadBar on={loading && !!data} />
    </span>
  {:else}
    <span class="text-[13px] text-muted-foreground">Last 7 days</span>
  {/if}
</div>

{#if failed}
  <p class="text-muted-foreground">Couldn't load this rule's matches.</p>
{:else}
  {#if rule}
  <ul class="flex min-w-0 flex-wrap gap-x-5 gap-y-1">
    {#each totals as [n, one, many] (many)}
      <li class="flex items-baseline gap-1.5" title={nf.format(n)}>
        <span class="font-medium tabular-nums">{row.estimated && n ? "About " : ""}{compact(n)}</span>
        <span class="text-muted-foreground">{n === 1 ? one : many}</span>
      </li>
    {/each}
  </ul>
  {/if}
  {#if count}
    {#if !rule}
      <WeekChart {row} />
    {:else}
      <div class="h-42">
        {#if data}<BarChart {bins} parts={PARTS} bucket={data.bucket} height={130} label="Matches over time" />{/if}
      </div>
    {/if}
    {#if TOPS.some(([dim]) => data?.top[dim]?.length)}
      <div class="grid grid-cols-3 gap-x-5 text-[13px] max-sm:grid-cols-1 max-sm:gap-y-3">
        {#each TOPS as [dim, name, text] (dim)}
          {#if data?.top[dim]?.length}
            <div class="min-w-0">
              <p class="mb-1 text-muted-foreground">{name}</p>
              <ul>
                {#each data.top[dim] as top (top.value)}
                  <li class="flex h-6 items-center justify-between gap-2"><span class="truncate" title={text(top.value)}>{text(top.value)}</span><span class="text-muted-foreground tabular-nums">{compact(top.n)}</span></li>
                {/each}
              </ul>
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
  {#if times.length}
    <dl class="flex flex-col">
      {#each times as [name, value] (name)}
        <div class="flex min-h-7 items-center justify-between gap-4"><dt class="text-muted-foreground">{name}</dt><dd class="text-end tabular-nums">{value}</dd></div>
      {/each}
    </dl>
  {/if}
{/if}
{#if events || (count && row.seen)}
  <div class="flex flex-wrap gap-2">
    {#if events}<Button size="sm" href={events}><Icon name="activity" size={14} />Show matching events</Button>{/if}
    {#if count && row.seen}<Button size="sm" href={pageHref(row.seen)}><Icon name="user" size={14} />See who it fired on</Button>{/if}
  </div>
{/if}
{#if row.misfire}<p class="flex items-start gap-1.5 text-warning-ink"><Icon name="alert" size={15} class="mt-0.5 shrink-0" />{row.misfire.title}</p>{/if}
