<script>
import { onMount } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Bone,
  Button,
  PageHeader,
  RangePicker,
  Skeleton,
} from "../../components/cap/index.js";
import Odometer from "../../components/cap/Odometer.svelte";
import Icon from "../../components/Icon.svelte";
import { Card, SlidingTabs } from "../../components/ui/index.js";
import { api, liveEvents, qs } from "../../lib/api.js";
import {
  agentName,
  loadCatalog,
  reasonLabel,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { compact, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { samples } from "../../lib/samples.js";
import {
  app,
  hasGeoSource,
  keyHref,
  navigate,
  openEvents,
} from "../../lib/state.svelte.js";
import { setup } from "../../polish/first-run/setup.svelte.js";
import InsightCard from "../accounts/InsightCard.svelte";
import { BROWSER_LOGOS, LOGOS } from "../accounts/logos.js";
import AsnIcon from "./AsnIcon.svelte";
import Breakdown from "./Breakdown.svelte";
import MetricTiles from "./MetricTiles.svelte";
import Onboarding from "./Onboarding.svelte";
import OsIcon from "./OsIcon.svelte";
import TrafficChart from "./TrafficChart.svelte";

const RANGES = [
  { id: "24h", short: "1d", label: "Past day", long: "the last 24 hours" },
  { id: "7d", short: "7d", label: "Past 7 days", long: "the last 7 days" },
  { id: "30d", short: "30d", label: "Past 30 days", long: "the last 30 days" },
  { id: "90d", short: "90d", label: "Past 90 days", long: "the last 90 days" },
  { id: "1y", short: "1y", label: "Past year", long: "the last year" },
  { id: "all", short: "All", label: "All time", long: "the full history" },
];

const METRICS = [
  {
    id: "challenges",
    label: "Challenges",
    color: "var(--chart-1)",
    chart: true,
    view: "View challenges",
    filters: ["type:challenge"],
  },
  {
    id: "solved",
    label: "Allowed",
    color: "var(--success)",
    chart: true,
    view: "View allowed solves",
    filters: ["type:redeem", "outcome:pass"],
  },
  {
    id: "flagged",
    label: "Flagged",
    color: "var(--warning)",
    chart: true,
    bad: true,
    view: "View flagged solves",
    filters: ["outcome:flagged"],
  },
  {
    id: "blocked",
    label: "Blocked",
    color: "var(--destructive)",
    chart: true,
    bad: true,
    view: "View blocked events",
    filters: ["outcome:block"],
  },
  {
    id: "failed",
    label: "Failed",
    color: "var(--faint-foreground)",
    chart: true,
    bad: true,
    view: "View failed events",
    filters: ["outcome:fail"],
  },
  {
    id: "avg_solve",
    label: "Solve time",
    color: "var(--violet)",
    chart: true,
    slow: true,
    format: latency,
    view: "View allowed solves",
    filters: ["type:redeem", "outcome:pass"],
  },
];

const worldMap = import("./WorldMap.svelte");
const moversView = import("../../polish/overview/Movers.svelte");
const sharedView = import("./SharedClients.svelte");
const panels = import("../../polish/overview/panels.js");

const DIMS =
  "country,asn_org,flag,agent,reason,browser,os,platform,origin,lang";

const siteKey = app.key.siteKey;
const shared = $derived(!insights || insights.shared?.length > 0);
const comparable = $derived(!rising?.young && !(retention && retention < 14));
const bare = $derived.by(() => {
  const s = setup[siteKey];
  if (!s) {
    try {
      return localStorage.getItem(`cap_onboarded:${siteKey}`) !== "1";
    } catch {
      return false;
    }
  }
  if (s.hidden || s.startedDone) return false;
  const c = s.counts;
  return !c || c.challenges + c.solved + c.verified === 0;
});
const stored = (() => {
  try {
    return localStorage.getItem("cap_overview_range");
  } catch {
    return null;
  }
})();

let range = $state(RANGES.some((r) => r.id === stored) ? stored : "7d");
let custom = $state(null);
let metric = $state("challenges");
let compare = $state(
  (() => {
    try {
      return localStorage.getItem("cap_overview_compare") === "1";
    } catch {
      return false;
    }
  })(),
);
const toggleCompare = () => {
  compare = !compare;
  try {
    localStorage.setItem("cap_overview_compare", compare ? "1" : "0");
  } catch {}
};
let data = $state(null);
let top = $state(null);
let weekRequest = null;
let rising = $state(null);
let insights = $state(null);
let mapMetric = $state("volume");
let peek = $state(null);
let heatMode = $state("all");
let insight = $state("flow");
const INSIGHTS = [
  { id: "flow", label: "Funnel" },
  { id: "hours", label: "Busy hours" },
  { id: "scores", label: "Risk scores" },
  { id: "solve", label: "Solve times" },
];
let live = $state(null);
let loading = $state(true);
let failed = $state(false);
let seq = 0;

loadCatalog();

const rangeInfo = $derived(
  custom
    ? { label: "Custom range", long: "this range", noun: "period" }
    : {
        ...RANGES.find((r) => r.id === range),
        noun: RANGES.find((r) => r.id === range).label.replace("Past ", ""),
      },
);
const where = () => (custom ? { from: custom.from, to: custom.to } : { range });
const summary = $derived(data?.summary);
const previous = $derived(data?.previous);
let retention = $state(null);
api("GET", "/settings/analytics").then((r) => {
  retention = r?.settings?.retentionDays ?? null;
});
const partial = $derived.by(() => {
  if (range === "all" && !custom) return "all";
  const r = data?.range;
  if (
    retention &&
    r &&
    r.from - (r.to - r.from) < Date.now() - retention * 86_400_000 - r.bucket
  )
    return "retention";
  const s = data?.previousSeries;
  if (!s?.length || !previous?.total) return false;
  const first = s.findIndex((b) =>
    Object.entries(b).some(([k, v]) => k !== "b" && v > 0),
  );
  return first > s.length * 0.1 && "new";
});
const geo = $derived(hasGeoSource());
const total = $derived(summary?.total ?? 0);

const nf = new Intl.NumberFormat();
const n = (v) => nf.format(v ?? 0);

async function load() {
  const id = ++seq;
  loading = true;
  const params = qs(where());
  const request = Promise.all([
    api("GET", `/keys/${siteKey}/analytics${params}`),
    api(
      "GET",
      `/keys/${siteKey}/analytics/top${qs({ ...where(), dims: DIMS, limit: 60 })}`,
    ),
    api("GET", `/keys/${siteKey}/analytics/insights${params}`),
  ]);
  weekRequest = !custom && range === "7d" ? request : null;
  const [overview, dims, extra] = await request;
  if (id !== seq) return;
  loading = false;
  failed = !!(overview?.error || dims?.error || extra?.error);
  lastQuiet = Date.now();
  if (!overview?.error) data = overview;
  if (!dims?.error) top = dims;
  if (!extra?.error) insights = extra;
}

async function loadRising() {
  const [week, cur] = await (weekRequest ??
    Promise.all([
      api("GET", `/keys/${siteKey}/analytics${qs({ range: "7d" })}`),
      api(
        "GET",
        `/keys/${siteKey}/analytics/top${qs({ range: "7d", dims: DIMS, limit: 60 })}`,
      ),
    ]));
  const r = week?.range;
  if (week?.error || cur?.error || !r) {
    rising = { failed: true };
    return;
  }
  const s = week.previousSeries ?? [];
  const first = s.findIndex((b) =>
    Object.entries(b).some(([k, v]) => k !== "b" && v > 0),
  );
  if (!week.previous?.total || first > s.length * 0.1) {
    rising = { young: true };
    return;
  }
  const before = await api(
    "GET",
    `/keys/${siteKey}/analytics/top${qs({ from: r.from - (r.to - r.from), to: r.from, dims: DIMS, limit: 60 })}`,
  );
  rising = before?.error
    ? { failed: true }
    : {
        now: flat(tabsFor(cur)),
        before: flat(tabsFor(before)),
        totals: [week.summary?.total ?? 0, week.previous.total],
      };
}

const QUIET = {
  "24h": 10_000,
  "7d": 30_000,
  "30d": 60_000,
  "90d": 120_000,
  "1y": 300_000,
  all: 300_000,
};
let lastQuiet = Date.now();
let quietRuns = 0;
async function refresh() {
  if (loading || Date.now() - lastQuiet < (custom ? 300_000 : QUIET[range]))
    return;
  lastQuiet = Date.now();
  const id = seq;
  const res = await api("GET", `/keys/${siteKey}/analytics${qs(where())}`);
  if (id === seq && !loading && !res?.error) data = res;
  if (++quietRuns % 3) return;
  const more = await api(
    "GET",
    `/keys/${siteKey}/analytics/insights${qs(where())}`,
  );
  if (id === seq && !loading && !more?.error) insights = more;
}

let pulsing = false;
let lastPulse = 0;
async function pulse() {
  if (document.hidden || pulsing || Date.now() - lastPulse < 1000) return;
  pulsing = true;
  lastPulse = Date.now();
  try {
    const res = await api(
      "GET",
      `/keys/${siteKey}/analytics${qs({ range: "1h" })}`,
    );
    if (!res?.error) {
      live = res.summary?.challenges ?? 0;
    }
  } finally {
    pulsing = false;
  }
  refresh();
}

const scoped = (filters) => [
  ...filters,
  custom ? `window:${custom.from}-${custom.to}` : `range:${range}`,
];
const drill = (filters) => openEvents(scoped(filters));
const link = (filters) => keyHref("events", scoped(filters));

const setRange = (id) => {
  if (id === range && !custom) return;
  range = id;
  custom = null;
  try {
    localStorage.setItem("cap_overview_range", id);
  } catch {}
  load();
};

const setCustom = (next) => {
  custom = next;
  load();
};

onMount(() => {
  load();
  loadRising();
  pulse();
  const timer = setInterval(pulse, 30_000);
  const stopLive = liveEvents(siteKey, pulse);
  return () => {
    clearInterval(timer);
    stopLive();
  };
});

const onKeydown = (e) => {
  if (
    e.defaultPrevented ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.isComposing ||
    e.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [role=listbox]:not([hidden])",
    )
  )
    return;
  const pick = METRICS[Number(e.key) - 1];
  if (pick) {
    e.preventDefault();
    metric = pick.id;
    return;
  }
  const step = { "[": -1, "]": 1 }[e.key];
  if (!step) return;
  const at = RANGES.findIndex((r) => r.id === range) + step;
  if (!RANGES[at]) return;
  e.preventDefault();
  setRange(RANGES[at].id);
};

const named = (fn) => (r) => fn(r.value) || r.value;

const tabsFor = (t) => ({
  locations: [
    {
      id: "countries",
      label: "Countries",
      column: "Country",
      field: "country",
      rows: t?.country,
      name: named(countryName),
      icon: flagIcon,
      image: (r) => flagUrl(r.value),
      risk: true,
      empty: geo
        ? "No location data in this period"
        : "Countries need visitor location, which is off",
    },
    {
      id: "networks",
      label: "Networks",
      column: "Network",
      field: "asn_org",
      rows: t?.asn_org,
      name: (r) => r.value,
      icon: asnIcon,
      risk: true,
      empty: geo
        ? "No network data in this period"
        : "Networks need visitor location, which is off",
    },
    {
      id: "languages",
      label: "Languages",
      column: "Language",
      field: "lang",
      rows: t?.lang,
      name: (r) => {
        try {
          return (
            new Intl.DisplayNames(undefined, { type: "language" }).of(
              r.value,
            ) ?? r.value
          );
        } catch {
          return r.value;
        }
      },
      risk: true,
      empty: "No language data in this period",
    },
  ].sort((a, b) => (geo ? 0 : (b.id === "languages") - (a.id === "languages"))),
  threats: [
    {
      id: "flags",
      label: "Risk flags",
      column: "Signal",
      field: "flag",
      rows: t?.flag?.filter((r) => !r.value.startsWith("rule:")),
      name: (r) => signalInfo(r.value).text,
      risk: true,
      empty: "No risk flags in this period",
    },
    {
      id: "agents",
      label: "AI agents",
      column: "Agent",
      field: "agent",
      rows: t?.agent,
      name: (r) => agentName(r.value),
      icon: agentIcon,
      risk: true,
      empty: "No AI agents seen in this period",
    },
    {
      id: "reasons",
      label: "Failure reasons",
      column: "Reason",
      field: "reason",
      rows: t?.reason?.filter(
        (r) =>
          !r.value.startsWith("harder_") && !r.value.startsWith("allowed:"),
      ),
      name: (r) => reasonLabel(r.value),
      empty: "Nothing failed or was blocked in this period",
    },
  ],
  clients: [
    {
      id: "browsers",
      label: "Browsers",
      column: "Browser",
      field: "browser",
      rows: t?.browser,
      name: (r) => r.value,
      icon: browserIcon,
      risk: true,
      empty: "No browser data in this period",
    },
    {
      id: "os",
      label: "Systems",
      column: "Operating system",
      field: "os",
      rows: t?.os,
      name: (r) => r.value,
      icon: osIcon,
      risk: true,
      empty: "No operating system data in this period",
    },
    {
      id: "devices",
      label: "Devices",
      column: "Device",
      field: "platform",
      rows: t?.platform,
      name: (r) => r.value,
      risk: true,
      empty: "No device data in this period",
    },
    {
      id: "origins",
      label: "Websites",
      column: "Origin",
      field: "origin",
      rows: t?.origin,
      name: (r) => r.value.replace(/^https?:\/\//, ""),
      risk: true,
      empty: "No origins recorded in this period",
    },
  ],
});

const tabs = $derived(tabsFor(top));
const showPlaces = $derived(geo || !top || top.lang?.length > 0);
const flat = (t) => Object.values(t).flat();

const MAP_METRICS = [
  { id: "volume", label: "Traffic" },
  { id: "blocked", label: "Block rate" },
  { id: "change", label: "Change" },
];

const mapOf = (ins) => {
  const cur = ins?.countries?.current ?? [];
  const prev = Object.fromEntries(
    (ins?.countries?.previous ?? []).map((r) => [r.value, r.n]),
  );
  const rows = Object.fromEntries(cur.map((r) => [r.value, r]));
  const values = {};
  for (const r of cur) {
    if (mapMetric === "volume") values[r.value] = r.n;
    else if (mapMetric === "blocked")
      values[r.value] = r.n >= 5 ? (r.blocked + r.flagged) / r.n : 0;
    else if (prev[r.value] || r.n >= 5)
      values[r.value] = prev[r.value]
        ? Math.max(-1, Math.min(1, (r.n - prev[r.value]) / prev[r.value]))
        : 1;
  }
  const describe = (code) => {
    const r = rows[code];
    if (!r) return prev[code] ? `none now, ${n(prev[code])} before` : "";
    if (mapMetric === "volume")
      return `${n(r.n)} ${r.n === 1 ? "event" : "events"}`;
    if (mapMetric === "blocked")
      return `${Math.round(((r.blocked + r.flagged) / r.n) * 100)}% flagged or blocked of ${n(r.n)}`;
    const p = prev[code];
    if (!p) return `${n(r.n)} events, new this period`;
    const d = Math.round(((r.n - p) / p) * 100);
    return `${n(r.n)} events, ${d >= 0 ? "up" : "down"} ${Math.abs(d)}%`;
  };
  return { values, describe, empty: !cur.length };
};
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

{#snippet asnIcon(r)}
  <span class="flex w-[18px] shrink-0 items-center justify-center"><AsnIcon asn={r.label} /></span>
{/snippet}

{#snippet osIcon(r)}
  <span class="flex w-4 shrink-0 justify-center"><OsIcon name={r.value} /></span>
{/snippet}

{#snippet browserIcon(r)}
  {@const logo = LOGOS[BROWSER_LOGOS[r.value]]}
  <span class="flex w-4 shrink-0 justify-center text-muted-foreground" aria-hidden="true">
    {#if logo}<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d={logo} /></svg>{:else}<Icon name="globe" size={15} />{/if}
  </span>
{/snippet}

{#snippet agentIcon(r)}
  <AgentIcon id={r.value} />
{/snippet}

{#snippet geoOff()}
  <div class="m-auto flex max-w-64 flex-col items-center gap-3 text-center">
    <p class="text-sm text-balance text-muted-foreground">Turn on visitor location to see countries and networks.</p>
    <Button size="sm" onclick={() => navigate({ view: "settings", section: "ipdata" })}>Set up visitor location</Button>
  </div>
{/snippet}

{#snippet risingSkeleton()}
  <span class="flex flex-col gap-4 py-1">
    {#each Array(5) as _, k (k)}
      <span class="flex items-center gap-3"><Bone height="1rem" width="1rem" radius="4px" /><span class="flex flex-1 flex-col gap-1.5"><Bone height="0.625rem" width="{6 + ((k * 3) % 5)}rem" radius="4px" /><Bone height="0.5rem" width="5rem" radius="4px" /></span><Bone height="0.625rem" width="2rem" radius="4px" /></span>
    {/each}
  </span>
{/snippet}

{#snippet visitorsSkeleton()}
  <span class="flex h-5 items-center"><Bone height="0.625rem" width="12rem" radius="4px" /></span>
{/snippet}

<svelte:window onkeydown={onKeydown} />

<PageHeader title="Overview" actions={bare ? undefined : headerActions} />

{#snippet headerActions()}
    {#if live != null}
      <a
        href={keyHref("events", ["range:1h"])}
        class="flex h-8 cursor-pointer items-center gap-2 rounded-[calc(var(--radius)-3px)] px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
        title="Show events from the last hour"
      >
        <span><Odometer class="font-medium text-foreground" value={live} format={n} /><span class="ms-1 max-sm:hidden">in the last hour</span><span class="ms-1 sm:hidden">in 1h</span></span>
      </a>
    {/if}
    <RangePicker value={range} ranges={RANGES} {custom} onchange={setRange} oncustom={setCustom} />
{/snippet}

<div class="flex flex-col gap-4 px-4 pt-5 pb-12 md:px-5">
  <Onboarding />
  {#if !bare}
  {#if failed && data}
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover px-4 py-3" role="status">
      <p class="text-sm text-muted-foreground">Some overview data could not be refreshed.</p>
      <Button size="sm" loading={loading} onclick={load}>Try again</Button>
    </div>
  {/if}
  {#if failed && !data}
    <section class="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-popover p-6 text-center">
      <p class="text-sm font-medium" role="status">Couldn't load the overview.</p>
      <Button size="sm" loading={loading} onclick={load}>Try again</Button>
    </section>
  {:else}
  {#if data?.storage === "redis" || data?.storage === "off"}
    <p class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-pretty text-muted-foreground">
      {data.storage === "off"
        ? "Analytics are off, so Cap isn't recording anything for this page."
        : "Cap is only counting totals, so locations, networks, risk flags and insights stay empty."}
      <Button size="sm" onclick={() => navigate({ view: "settings", section: "analytics" })}>Open storage settings</Button>
    </p>
  {/if}

  <Card variant="layered" class="min-w-0" role="region" aria-label="Traffic">
    <MetricTiles metrics={METRICS} bind:metric {summary} {previous} {partial} since={custom ? "previous period" : `prior ${rangeInfo.short}`} />
    <div class="flex flex-col gap-2 rounded-lg bg-background px-4 pt-4 pb-2 transition-opacity duration-200 {loading && data ? 'opacity-60' : ''}">
      <Skeleton {data} sample={samples.overview} label="Loading chart">
        {#snippet children(d)}
          {#if !d.series?.length || !d.summary?.total}
            <p class="flex h-[13.5rem] items-center justify-center text-sm text-muted-foreground">No traffic in {rangeInfo.long}</p>
          {:else}
            <TrafficChart height="h-48" series={d.series} bucket={d.range.bucket} {metric} metrics={METRICS} previous={compare ? d.previousSeries : null} onpick={(from, to) => openEvents([...METRICS.find((m) => m.id === metric).filters, `window:${from}-${to}`])} />
          {/if}
        {/snippet}
      </Skeleton>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Skeleton data={summary} skeleton={visitorsSkeleton}>
          {#snippet children(s)}
            <p class="flex items-center gap-4 text-sm text-muted-foreground">
              <span><Odometer class="font-medium text-foreground" value={s.clients} format={n} /> {s.clients === 1 ? "visitor" : "visitors"}</span>
              {#if s.agents}<span><Odometer class="font-medium text-foreground" value={s.agents} format={n} /> AI agents</span>{/if}
            </p>
          {/snippet}
        </Skeleton>
        <div class="flex items-center gap-1 max-sm:-ms-2 sm:-me-2">
          {#if data?.previousSeries?.length && range !== "all"}
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={compare}
              class={compare ? "bg-nav-hover text-foreground" : "text-muted-foreground"}
              onclick={toggleCompare}
            >
              <span class="h-0.5 w-3 rounded-full bg-current" aria-hidden="true"></span>
              Compare with previous
            </Button>
          {/if}
          <Button
            variant="ghost"
            size="sm"
            href={link(METRICS.find((m) => m.id === metric).filters)}
          >
            {METRICS.find((m) => m.id === metric).view}
            <Icon name="right" size={13} />
          </Button>
        </div>
      </div>
    </div>
  </Card>

  <div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
    <InsightCard title="Where traffic comes from" class="lg:col-span-2 {loading && insights ? 'opacity-60' : ''}">
      {#snippet tabs()}
        <SlidingTabs label="Map metric" tabs={MAP_METRICS} bind:value={mapMetric} flat pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
      {/snippet}
      <Skeleton class="skeleton-fill" data={insights} sample={samples.insights} label="Loading map">
        {#snippet children(i)}
          {@const map = mapOf(i)}
          {#if map.empty}
            {#if !geo}{@render geoOff()}{:else}<p class="m-auto py-10 text-sm text-muted-foreground">No location data in this period</p>{/if}
          {:else}
            <div class="relative my-auto">
              {#await worldMap then { default: WorldMap }}
              <WorldMap
                values={map.values}
                color={mapMetric === "blocked" ? "var(--destructive)" : "var(--chart-3)"}
                diverging={mapMetric === "change"}
                describe={map.describe}
                countries={i.countries}
                highlight={peek}
                onpick={(code) => drill([`country:${code}`])}
              />
              {/await}
            </div>
            {#if mapMetric !== "volume"}
              <p class="-mt-1 flex items-center gap-4 text-xs text-muted-foreground">
                {#if mapMetric === "change"}
                  <span class="flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-info" aria-hidden="true"></span>More than before</span>
                  <span class="flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-warning" aria-hidden="true"></span>Less than before</span>
                {:else}
                  Flagged or blocked share, countries with 5 or more events
                {/if}
              </p>
            {/if}
          {/if}
        {/snippet}
      </Skeleton>
    </InsightCard>
    {#if comparable}
    <InsightCard title="Changes from last week">
      {#if rising?.failed}
        <p class="text-sm text-muted-foreground">Couldn't load this week's changes.</p>
      {:else}
        <Skeleton data={rising} skeleton={risingSkeleton} label="Loading changes">
          {#snippet children(p)}{#await moversView then { default: Movers }}<Movers now={p.now} before={p.before} totals={p.totals} href={(f) => keyHref("events", [...f, "range:7d"])} />{/await}{/snippet}
        </Skeleton>
      {/if}
    </InsightCard>
    {/if}
    <Breakdown label="Threats" visible={7} tabs={tabs.threats} stale={loading && !!top} href={link} />
    {#if showPlaces}
      <Breakdown label="Locations" tabs={tabs.locations} stale={loading && !!top} href={link} onpeek={(field, v) => (peek = field === "country" ? v : null)} />
    {/if}
    <Breakdown label="Clients" tabs={tabs.clients} stale={loading && !!top} href={link} />
    <InsightCard title={INSIGHTS.find((t) => t.id === insight).label} class="{!showPlaces ? 'lg:col-span-2' : comparable && !shared ? 'lg:col-span-2 xl:col-span-3' : ''} {loading && insights ? 'opacity-60' : ''}">
      {#snippet tabs()}
        <SlidingTabs label="Insight" tabs={INSIGHTS} bind:value={insight} flat pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
      {/snippet}
      <Skeleton class="skeleton-fill" data={insights} sample={samples.insights} label="Loading chart">
        {#snippet children(i)}
          {#await panels then { Flow, WeekHeatmap, ScoreChart, SolveChart }}
            {#if insight === "flow"}<Flow href={link} flow={i.flow} previous={i.previousFlow} />
            {:else if insight === "hours"}
              <SlidingTabs label="Traffic" tabs={[{ id: "all", label: "All traffic" }, { id: "bad", label: "Flagged and blocked" }]} bind:value={heatMode} flat pillClass="rounded-md bg-muted" activeTabClass="text-foreground" tabClass="rounded-md px-2.5 py-1 text-sm" class="self-start" />
              <WeekHeatmap hours={i.hours} mode={heatMode} onpick={openEvents} />
            {:else if insight === "scores"}<ScoreChart rows={i.scores} />
            {:else}<SolveChart solve={i.solve} />{/if}
          {/await}
        {/snippet}
      </Skeleton>
    </InsightCard>
    {#if shared}
    <InsightCard title="Browsers behind many addresses" class="{comparable ? 'xl:col-span-2' : 'lg:col-span-2 xl:col-span-3'} {loading && insights ? 'opacity-60' : ''}">
      <Skeleton class="skeleton-fill" data={insights} sample={samples.insights} label="Loading browsers">
        {#snippet children(i)}{#await sharedView then { default: SharedClients }}<SharedClients rows={i.shared} href={link} />{/await}{/snippet}
      </Skeleton>
    </InsightCard>
    {/if}
  </div>
  {/if}
  {/if}
</div>
