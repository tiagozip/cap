<script>
import { onMount, tick } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Empty,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import LoadFailed from "../../components/cap/LoadFailed.svelte";
import Icon from "../../components/Icon.svelte";
import { Card, SlidingTabs } from "../../components/ui/index.js";
import { onNewer } from "../../lib/ahead.js";
import { api, liveEvents, qs } from "../../lib/api.js";
import {
  agentName,
  catalog,
  isRiskFlag,
  loadCatalog,
  OUTCOMES,
  reasonLabel,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import { can } from "../../lib/me.svelte.js";
import {
  app,
  hasGeoSource,
  keyHref,
  navigate,
  openEvents,
  ownSite,
} from "../../lib/state.svelte.js";
import { noteVisit } from "../../lib/visits.js";
import { setup } from "../../polish/first-run/setup.svelte.js";
import BotNews from "../../polish/overview/BotNews.svelte";
import ChangeMarks from "../../polish/overview/ChangeMarks.svelte";
import LastHour from "../../polish/overview/LastHour.svelte";
import { cameBack, kept } from "../../polish/overview/returning.js";
import InsightCard from "../accounts/InsightCard.svelte";
import { canOpen } from "../keyTabs.js";
import AsnIcon from "./AsnIcon.svelte";
import Breakdown from "./Breakdown.svelte";
import BrowserIcon from "./BrowserIcon.svelte";
import MetricTiles from "./MetricTiles.svelte";
import Onboarding from "./Onboarding.svelte";
import OsIcon from "./OsIcon.svelte";
import {
  active,
  changesFrom,
  readChanges,
  readOverview,
  readTop,
} from "./overview-data.js";
import SiteIcon from "./SiteIcon.svelte";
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
    filters: ["type:challenge"],
  },
  {
    id: "allowed",
    label: "Allowed",
    color: OUTCOMES.pass.color,
    swatch: true,
    chart: true,
    filters: ["type:redeem", "outcome:pass"],
  },
  {
    id: "flagged",
    label: OUTCOMES.flagged.label,
    color: OUTCOMES.flagged.color,
    swatch: true,
    chart: true,
    bad: true,
    filters: ["outcome:flagged"],
  },
  {
    id: "blocked",
    label: "Blocked",
    color: OUTCOMES.block.color,
    swatch: true,
    chart: true,
    bad: true,
    filters: ["outcome:block"],
  },
  {
    id: "failed",
    label: "Failed",
    color: OUTCOMES.fail.color,
    swatch: true,
    chart: true,
    bad: true,
    filters: ["outcome:fail"],
  },
  {
    id: "avg_solve",
    label: "Solve time",
    color: "var(--violet)",
    chart: true,
    slow: true,
    format: latency,
    filters: ["type:redeem", "outcome:pass"],
  },
];

const worldMap = import("./WorldMap.svelte");
const sharedView = import("./SharedClients.svelte");
const panels = import("../../polish/overview/panels.js");

const siteKey = app.key.siteKey;
let since = $state(noteVisit(siteKey));
const busy = app.keys.find((k) => k.siteKey === siteKey)?.solvesLast24h > 0;
const bare = $derived.by(() => {
  const s = setup[siteKey];
  if (busy || total > 0) return false;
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
const memory = kept.get(siteKey) ?? { results: new Map() };
kept.set(siteKey, memory);
let metric = $state(memory.metric ?? "challenges");
const { results } = memory;
const remembered = (id) => {
  const known = results.get(id);
  return known && Date.now() - known.at < 600_000 ? known : null;
};
const before = remembered(range);
let shown = $state.raw({ range, custom: null });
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
let data = $state.raw(before?.overview ?? null);
let top = $state.raw(before?.top ?? null);
let bots = $state.raw(before?.bots ?? null);
let insights = $state.raw(before?.insights ?? null);
let mapMetric = $state(memory.mapMetric ?? "volume");
let peek = $state(null);
let heatMode = $state("all");
let insight = $state(memory.insight ?? "flow");
$effect(() => {
  Object.assign(memory, { metric, mapMetric, insight });
});
const INSIGHTS = [
  { id: "flow", label: "Funnel" },
  { id: "hours", label: "Busy hours" },
  { id: "scores", label: "Risk scores" },
  { id: "solve", label: "Solve times" },
];
let live = $state(memory.live ?? null);
let loading = $state(true);
let failed = $state(false);
let seq = 0;

let namesReady = $state(catalog.loaded);
loadCatalog().finally(() => {
  namesReady = true;
});

const rangeInfo = $derived(
  shown.custom
    ? { long: "this range" }
    : RANGES.find((r) => r.id === shown.range),
);
const where = () => (custom ? { from: custom.from, to: custom.to } : { range });
const summary = $derived(data?.summary);
const previous = $derived(data?.previous);
let retention = $state(null);
const earlier = $derived(
  shown.range !== "all" && !!data?.previousSeries?.some(active),
);
const sinceFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const visit = () => {
  if (document.hidden) return;
  const next = noteVisit(siteKey);
  if (next === since) return;
  since = next;
};
api("GET", "/settings/analytics").then((r) => {
  retention = r?.settings?.retentionDays ?? null;
});
const partial = $derived.by(() => {
  if (shown.range === "all" && !shown.custom) return "all";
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

const n = (v) => nf.format(v ?? 0);

let changes = $state.raw(before?.changes ?? []);

const installs = can("keys", 2, siteKey) && can("secrets", 1, siteKey);

const read = (path) => api("GET", path);
const fetchChanges = ({ range, from = changesFrom(range), to }) =>
  canOpen("audit", siteKey)
    ? readChanges(read, {
        siteKey,
        project: app.key.project?.id ?? siteKey,
        from,
        to,
      })
    : [];
const startReads = (span) => {
  const params = qs(span);
  return {
    at: Date.now(),
    overview: readOverview(read, siteKey, span),
    top: readTop(read, siteKey, span),
    insights: read(`/keys/${siteKey}/analytics/insights${params}`),
    bots: read(`/keys/${siteKey}/bots${params}`),
    marks: fetchChanges(span),
  };
};

let early = null;
let resting;
const peekRange = (id) => {
  clearTimeout(resting);
  if (!id || (id === range && !custom)) return;
  resting = setTimeout(() => {
    if (early?.id === id && Date.now() - early.at < 10_000) return;
    early = { id, ...startReads({ range: id }) };
  }, 120);
};
const takeEarly = () => {
  clearTimeout(resting);
  const found = early;
  early = null;
  return !custom && found?.id === range && Date.now() - found.at < 10_000
    ? found
    : null;
};

const show = (found, asked) => {
  if (found.overview) data = found.overview;
  if (found.top) top = found.top;
  if (found.insights) insights = found.insights;
  if (found.bots) bots = found.bots;
  if (found.changes) changes = found.changes;
  shown = asked;
};

const remember = () => {
  if (!shown.custom)
    results.set(shown.range, {
      overview: data,
      top,
      insights,
      bots,
      changes,
      at: Date.now(),
    });
};

async function load() {
  const id = ++seq;
  const asked = { range, custom };
  const known = !custom && remembered(range);
  if (known) show(known, asked);
  const same = shown.range === range && shown.custom === custom;
  let error = false;
  loading = true;
  const reads = takeEarly() ?? startReads(where());
  const { overview, marks } = reads;
  const part = async (name, request) => {
    const res = await request;
    if (!same && (await overview)?.error) error = true;
    if (id !== seq || (error === true && name !== "overview")) return;
    if (res?.error) {
      error = res.error;
      if (name === "overview") failed = error;
      if (!same && name === "top") top = null;
      if (!same && name === "insights") insights = null;
      if (!same && name === "bots") bots = null;
      return;
    }
    show(
      { [name]: name === "bots" ? (res.bots ?? []) : res },
      name === "overview" ? asked : shown,
    );
  };
  await Promise.all([
    part("overview", overview),
    part("top", reads.top),
    part("insights", reads.insights),
    part("bots", reads.bots),
  ]);
  if (id !== seq) return;
  loading = false;
  failed = error;
  lastQuiet = Date.now();
  if (error) return;
  remember();
  const late = await marks;
  if (id !== seq) return;
  changes = late;
  remember();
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
  if (shown.range !== range || shown.custom !== custom) return load();
  lastQuiet = Date.now();
  const id = seq;
  const res = await readOverview(read, siteKey, where());
  if (id !== seq || loading) return;
  if (!res?.error) {
    data = res;
    remember();
  }
  if (++quietRuns % 3) return;
  const [extra, dims] = await Promise.all([
    read(`/keys/${siteKey}/analytics/insights${qs(where())}`),
    readTop(read, siteKey, where()),
  ]);
  if (id !== seq || loading) return;
  if (!extra?.error) insights = extra;
  if (!dims?.error) top = dims;
  remember();
}

let pulsing = false;
let lastPulse = 0;
onMount(() =>
  onNewer(() => {
    lastPulse = 0;
    load();
    pulse();
  }),
);

async function pulse() {
  if (document.hidden || pulsing || Date.now() - lastPulse < 3000) return;
  pulsing = true;
  lastPulse = Date.now();
  try {
    const res = await api(
      "GET",
      `/keys/${siteKey}/analytics${qs({ range: "1h" })}`,
    );
    if (!res?.error) {
      live = memory.live = res.summary?.challenges ?? 0;
    }
  } finally {
    pulsing = false;
  }
  refresh();
}

const scoped = (filters) => [
  ...filters,
  shown.custom
    ? `window:${shown.custom.from}-${shown.custom.to}`
    : `range:${shown.range}`,
];
const drill = (filters) => openEvents(scoped(filters));
const link = (filters) => keyHref("events", scoped(filters));

const peekAt = (field, v) => {
  peek = field === "country" ? v : null;
};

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

let wasBare = bare;
$effect(() => {
  if (wasBare && !bare && data && !data.summary?.total) load();
  wasBare = bare;
});

const page = () => document.getElementById("main");

async function returnTo(top) {
  const settled = load();
  await tick();
  page()?.scrollTo({ top });
  const reached = page()?.scrollTop;
  await settled;
  await tick();
  if (reached < top && page()?.scrollTop === reached) page().scrollTo({ top });
}

onMount(() => {
  if (geo) worldMap.then(({ loadWorld }) => loadWorld()).catch(() => {});
});

onMount(() => {
  if (memory.top && cameBack()) returnTo(memory.top);
  else load();
  pulse();
  const timer = setInterval(() => {
    visit();
    pulse();
  }, 30_000);
  const stopLive = liveEvents(siteKey, pulse);
  return () => {
    clearInterval(timer);
    clearTimeout(resting);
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

const languages = new Intl.DisplayNames(locale, { type: "language" });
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
          return languages.of(r.value) ?? r.value;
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
      rows: namesReady
        ? t?.flag?.filter((r) => isRiskFlag(r.value))
        : undefined,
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
      name: (r) => hostOf(r.value),
      icon: siteIcon,
      risk: true,
      empty: "No origins recorded in this period",
    },
  ],
});

const hostOf = (origin) => origin.replace(/^https?:\/\//, "");
const breakdowns = $derived(tabsFor(top));
const showPlaces = $derived(geo || !top || top.lang?.length > 0);

const MAP_METRICS = [
  { id: "volume", label: "Traffic" },
  { id: "blocked", label: "Block rate" },
  { id: "change", label: "Change" },
];

const MAP_BOX =
  "aspect-[2.4] max-sm:mb-5 lg:aspect-auto lg:min-h-[19.75rem] lg:flex-1";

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
      values[r.value] = r.n >= 5 ? r.blocked / r.n : 0;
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
      return `${Math.round((r.blocked / r.n) * 100)}% blocked of ${n(r.n)}`;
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
  <BrowserIcon name={r.value} />
{/snippet}

{#snippet siteIcon(r)}
  {@const host = hostOf(r.value)}
  <SiteIcon {host} trusted={ownSite(app.key.siteKey, host)} />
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

<svelte:document onvisibilitychange={visit} />
<svelte:window onkeydown={onKeydown} onclickcapture={() => { memory.top = page()?.scrollTop; }} />

<PageHeader title="Overview" actions={bare ? undefined : headerActions} />

{#snippet headerActions()}
    {#if live != null}
      <LastHour value={live} format={n} href={keyHref("events", ["range:1h"])} />
    {/if}
    <RangePicker value={range} ranges={RANGES} {custom} {since} onchange={setRange} onpeek={peekRange} oncustom={setCustom} />
{/snippet}

<div class="flex flex-col gap-4 px-4 pt-5 pb-12 md:px-5">
  {#if installs}<Onboarding />{:else if bare}
    <Empty art="events" title="No visitors yet" />
  {/if}
  {#if !bare}
  {#if failed && data}
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover px-4 py-3" role="status">
      <p class="text-sm text-muted-foreground">{shown.range === range && shown.custom === custom ? "Some overview data could not be refreshed." : `Couldn't load the range you picked, so this is still ${rangeInfo.long}.`}</p>
      <Button size="sm" disabled={loading} aria-busy={loading} onclick={load}>Try again</Button>
    </div>
  {/if}
  {#if failed && !data}
    <Empty art="offline" title="Couldn't load the overview">
      {failed}
      {#snippet action()}<Button size="sm" disabled={loading} aria-busy={loading} onclick={load}>Try again</Button>{/snippet}
    </Empty>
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
    <MetricTiles metrics={METRICS} bind:metric {summary} {previous} {partial} whole="challenges" />
    <div class="rounded-lg bg-background px-4 pt-5 pb-3">
      <div class="min-h-[15.5rem]">{#if data}{@const d = data}
          {#if !d.series?.length || !d.summary?.total}
            <p class="flex h-[15rem] items-center justify-center text-sm text-muted-foreground">No traffic {shown.custom?.label ? "since your last visit" : `in ${rangeInfo.long}`}</p>
          {:else}
            <TrafficChart height="h-56" series={(d.close ?? d).series} bucket={(d.close ?? d).range.bucket} {metric} metrics={METRICS} previous={compare && earlier ? d.previousSeries : null} onpick={(from, to) => openEvents([...METRICS.find((m) => m.id === metric).filters, `window:${from}-${to}`])}>
              {#snippet under(view, width)}<ChangeMarks {changes} {view} {width} bucket={(d.close ?? d).range.bucket} {siteKey} />{/snippet}
            </TrafficChart>
          {/if}
        {/if}</div>
    </div>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-1.5 pb-0.5">
        <div class="flex min-h-5 items-center max-sm:w-full">{#if summary}{@const s = summary}
            <p class="flex items-center gap-4 text-sm text-muted-foreground">
              {#if s.clients || !s.ips}<span><span class="font-medium text-foreground tabular-nums">{n(s.clients)}</span> {s.clients === 1 ? "visitor" : "visitors"}</span>
              {:else}<span><span class="font-medium text-foreground tabular-nums">{n(s.ips)}</span> {s.ips === 1 ? "IP" : "IPs"}</span>{/if}
            </p>
          {/if}</div>
        <div class="flex items-center gap-1 max-sm:-ms-2 sm:-me-2">
          {#if data?.close}
            <span class="px-2.5 text-sm text-muted-foreground tabular-nums">First traffic {sinceFmt.format(data.close.series.find(active).b)}</span>
          {:else if earlier}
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
            View events
            <Icon name="right" size={13} />
          </Button>
        </div>
      </div>
  </Card>

  {#if !data || total}
  <div class="grid gap-4 lg:grid-cols-2">
    <BotNews {siteKey} {bots} />
    <Breakdown label="Threats" tabs={breakdowns.threats} href={link} />
  </div>
  <div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
    <InsightCard title="Where traffic comes from" class="lg:col-span-2 {showPlaces ? '' : 'xl:col-span-3'}">
      {#snippet tabs()}
        <SlidingTabs label="Map metric" tabs={MAP_METRICS} bind:value={mapMetric} flat pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
      {/snippet}
      {#if insights}{@const i = insights}
          {@const map = mapOf(i)}
          {#if map.empty}
            {#if !geo}{@render geoOff()}{:else}<div class="{MAP_BOX} grid place-items-center"><p class="text-sm text-muted-foreground">No location data in this period</p></div>{/if}
          {:else}
            <div class="relative max-sm:pb-5 lg:flex-1 lg:min-h-[19.75rem]">
              {#await worldMap}<div class="aspect-[2.4] w-full lg:hidden"></div>{:then { default: WorldMap }}
              <WorldMap
                class="aspect-[2.4] lg:absolute lg:inset-0 lg:aspect-auto lg:max-w-none"
                values={map.values}
                color={mapMetric === "blocked" ? "var(--destructive)" : "var(--chart-3)"}
                diverging={mapMetric === "change"}
                describe={map.describe}
                countries={i.countries}
                highlight={peek}
                onpick={(code) => drill([`country:${code}`])}
              />
              {:catch}<LoadFailed what="the map" class="aspect-[2.4] lg:absolute lg:inset-0 lg:aspect-auto" />{/await}
            {#if mapMetric === "change"}
              <p class="pointer-events-none absolute bottom-0 left-0 flex items-center gap-4 text-xs sm:bottom-[3%] text-muted-foreground">
                  <span class="flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-info" aria-hidden="true"></span>More than before</span>
                  <span class="flex items-center gap-1.5"><span class="size-2 rounded-[2px] bg-warning" aria-hidden="true"></span>Less than before</span>
              </p>
            {/if}
            </div>
          {/if}
        {/if}{#if !insights}<div class={geo ? MAP_BOX : "min-h-21"}></div>{/if}
    </InsightCard>
    {#if showPlaces}
      <Breakdown label="Locations" class="lg:max-xl:col-span-2" tabs={breakdowns.locations} href={link} onpeek={peekAt} />
    {/if}
  </div>
  <div class="grid gap-4 lg:grid-cols-2">
    <Breakdown label="Clients" tabs={breakdowns.clients} href={link} />
    <InsightCard title={INSIGHTS.find((t) => t.id === insight).label} class="min-h-[25rem] max-sm:min-h-[29rem]">
      {#snippet tabs()}
        <SlidingTabs label="Insight" tabs={INSIGHTS} bind:value={insight} flat pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
      {/snippet}
      {#if insights}{@const i = insights}
          {#await panels then { Flow, WeekHeatmap, ScoreChart, SolveChart }}
            {#if insight === "flow"}<Flow href={link} flow={i.flow} />
            {:else if insight === "hours"}
              <SlidingTabs label="Traffic" tabs={[{ id: "all", label: "All traffic" }, { id: "bad", label: "Flagged and blocked" }]} bind:value={heatMode} flat pillClass="rounded-md bg-muted" activeTabClass="text-foreground" tabClass="rounded-md px-2.5 py-1 text-sm" class="self-start" />
              <WeekHeatmap hours={i.hours} mode={heatMode} onpick={openEvents} />
            {:else if insight === "scores"}<ScoreChart rows={i.scores} />
            {:else}<SolveChart solve={i.solve} />{/if}
          {:catch}<LoadFailed what="this chart" />{/await}
        {/if}{#if !insights}<div class="min-h-[20rem]"></div>{/if}
    </InsightCard>
    {#if insights?.shared?.length}
    <InsightCard title="Browsers behind many addresses" class="lg:col-span-2">
      {#if insights}{@const i = insights}{#await sharedView then { default: SharedClients }}<SharedClients rows={i.shared} href={link} />{:catch}<LoadFailed what="these browsers" />{/await}{/if}
    </InsightCard>
    {/if}
  </div>
  {/if}
  {/if}
  {/if}
</div>
