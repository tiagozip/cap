<script>
import { onMount } from "svelte";
import {
  Button,
  PageHeader,
  RangePicker,
  Skeleton,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { Card } from "../../components/ui/index.js";
import { api, liveEvents, qs } from "../../lib/api.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { samples } from "../../lib/samples.js";
import { app, navigate, openEvents } from "../../lib/state.svelte.js";
import Breakdown from "../activity/Breakdown.svelte";
import MetricTiles from "../activity/MetricTiles.svelte";
import TrafficChart from "../activity/TrafficChart.svelte";

const RANGES = [
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
];

const METRICS = [
  {
    id: "challenge",
    label: "Challenged",
    color: "var(--chart-1)",
    chart: true,
    view: "View challenged requests",
    filters: ["action:challenge"],
  },
  {
    id: "deny",
    label: "Denied",
    color: "var(--destructive)",
    chart: true,
    bad: true,
    view: "View denied requests",
    filters: ["action:deny"],
  },
  {
    id: "maze",
    label: "Sent to maze",
    color: "var(--warning)",
    chart: true,
    bad: true,
    view: "View maze hits",
    filters: ["action:maze"],
  },
  {
    id: "allow",
    label: "Allowed",
    color: "var(--success)",
    chart: true,
    view: "View allowed bots",
    filters: ["action:allow"],
  },
];

const siteKey = app.key.siteKey;
let range = $state("24h");
let custom = $state(null);
let metric = $state("challenge");
let data = $state(null);
let loading = $state(true);
let failed = $state(false);
let seq = 0;

const rangeInfo = $derived(
  custom ? { long: "this range" } : RANGES.find((r) => r.id === range),
);
const where = () => (custom ? { from: custom.from, to: custom.to } : { range });

async function load() {
  const id = ++seq;
  loading = true;
  const res = await api("GET", `/keys/${siteKey}/gate${qs(where())}`);
  if (id !== seq) return;
  loading = false;
  failed = !!res?.error;
  if (!res?.error) data = res;
}

const drill = (filters) =>
  openEvents([
    "type:gate",
    ...filters,
    custom ? `window:${custom.from}-${custom.to}` : `range:${range}`,
  ]);

const setRange = (id) => {
  range = id;
  custom = null;
  load();
};

onMount(() => {
  load();
  return liveEvents(siteKey, () => {
    if (!loading) load();
  });
});

const total = $derived(
  data ? Object.values(data.totals).reduce((a, b) => a + b, 0) : 0,
);

const tabsFor = (t) => ({
  requests: [
    {
      id: "rules",
      label: "Rules",
      column: "Rule",
      field: "rule",
      rows: t?.rule,
      name: (r) => r.value,
      risk: true,
      empty: "No rules matched in this period",
    },
    {
      id: "paths",
      label: "Paths",
      column: "Path",
      field: "path",
      rows: t?.path,
      name: (r) => r.value,
      risk: true,
      empty: "No paths recorded in this period",
    },
    {
      id: "hosts",
      label: "Hosts",
      column: "Host",
      field: "origin",
      rows: t?.origin,
      name: (r) => r.value,
      risk: true,
      empty: "No hosts recorded in this period",
    },
  ],
  sources: [
    {
      id: "countries",
      label: "Countries",
      column: "Country",
      field: "country",
      rows: t?.country,
      name: (r) => countryName(r.value) || r.value,
      icon: flagIcon,
      image: (r) => flagUrl(r.value),
      risk: true,
      empty: "No location data in this period",
    },
    {
      id: "networks",
      label: "Networks",
      column: "Network",
      field: "asn_org",
      rows: t?.asn_org,
      name: (r) => r.value,
      risk: true,
      empty: "No network data in this period",
    },
    {
      id: "browsers",
      label: "Clients",
      column: "Client",
      field: "browser",
      rows: t?.browser,
      name: (r) => r.value,
      risk: true,
      empty: "No client data in this period",
    },
  ],
});

const tabs = $derived(tabsFor(data?.top));
</script>

{#snippet flagIcon(r)}
  {@const src = flagUrl(r.value)}
  <span class="flex w-[18px] shrink-0 items-center justify-center" aria-hidden="true">
    {#if src}
      <img
        {src}
        alt=""
        class="h-3.5 w-[18px] rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
        width="18"
        height="14"
        onerror={(e) => (e.currentTarget.style.visibility = "hidden")}
      />
    {/if}
  </span>
{/snippet}

<PageHeader title="Gate">
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} {custom} onchange={setRange} oncustom={(next) => { custom = next; load(); }} />
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-4 px-4 pt-5 pb-12 md:px-5">
  {#if failed && !data}
    <section class="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-popover p-6 text-center">
      <p class="text-sm font-medium" role="status">Couldn't load gate data.</p>
      <Button size="sm" {loading} onclick={load}>Try again</Button>
    </section>
  {:else}
    {#if data?.storage === "redis" || data?.storage === "off"}
      <p class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-pretty text-muted-foreground">
        Cap keeps gate totals only. Store events to see rules, paths and locations.
        <Button size="sm" onclick={() => navigate({ view: "settings", section: "analytics" })}>Open storage settings</Button>
      </p>
    {/if}

    <Card variant="layered" class="min-w-0" role="region" aria-label="Gate decisions">
      <MetricTiles class="lg:grid-cols-4" metrics={METRICS} bind:metric summary={data?.totals} previous={custom ? null : data?.previous} since={custom ? "" : `prior ${rangeInfo.short}`} />
      <div class="flex flex-col gap-2 rounded-lg bg-background px-4 pt-4 pb-2 transition-opacity duration-200 {loading && data ? 'opacity-60' : ''}">
        <Skeleton {data} sample={samples.overview} label="Loading chart">
          {#snippet children(d)}
            {#if !total}
              <p class="flex h-[13.5rem] items-center justify-center text-sm text-muted-foreground">No gate traffic in {rangeInfo.long}</p>
            {:else}
              <TrafficChart height="h-48" series={d.series} bucket={d.range.bucket} {metric} metrics={METRICS} onpick={(from, to) => openEvents(["type:gate", ...METRICS.find((m) => m.id === metric).filters, `window:${from}-${to}`])} />
            {/if}
          {/snippet}
        </Skeleton>
        <div class="flex justify-end max-sm:-ms-2 sm:-me-2">
          <Button variant="ghost" size="sm" onclick={() => drill(METRICS.find((m) => m.id === metric).filters)}>
            {METRICS.find((m) => m.id === metric).view}
            <Icon name="right" size={13} />
          </Button>
        </div>
      </div>
    </Card>

    {#if !data || total}
      <div class="grid gap-4 lg:grid-cols-2">
        <Breakdown tabs={tabs.requests} stale={loading && !!data} onpick={drill} />
        <Breakdown tabs={tabs.sources} stale={loading && !!data} onpick={drill} />
      </div>
    {/if}
  {/if}
</div>
