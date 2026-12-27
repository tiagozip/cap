<script>
import { onMount, untrack } from "svelte";
import Button from "../../components/cap/Button.svelte";
import Empty from "../../components/cap/Empty.svelte";
import LoadFailed from "../../components/cap/LoadFailed.svelte";
import NotchFilter from "../../components/cap/NotchFilter.svelte";
import RangePicker from "../../components/cap/RangePicker.svelte";
import Icon from "../../components/Icon.svelte";
import Card from "../../components/ui/card/Card.svelte";
import CardContent from "../../components/ui/card/CardContent.svelte";
import { url } from "../../lib/api.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import TrafficChart from "../activity/TrafficChart.svelte";
import { percent } from "./percent.js";
import ShareBreakdown from "./ShareBreakdown.svelte";

const RANGES = [
  { id: "today", short: "1d", label: "Today", long: "today", when: "today" },
  {
    id: "yesterday",
    short: "",
    label: "Yesterday",
    long: "yesterday",
    when: "yesterday",
  },
  {
    id: "last7days",
    short: "7d",
    label: "Past 7 days",
    long: "the last 7 days",
    when: "in the last 7 days",
  },
  {
    id: "last28days",
    short: "28d",
    label: "Past 28 days",
    long: "the last 28 days",
    when: "in the last 28 days",
  },
  {
    id: "last91days",
    short: "91d",
    label: "Past 3 months",
    long: "the last 3 months",
    when: "in the last 3 months",
  },
  { id: "alltime", short: "", label: "All time", long: "this period" },
];

const METRICS = [
  {
    id: "challenges",
    label: "Attempts",
    color: "var(--chart-1)",
    chart: true,
  },
  { id: "solved", label: "Passed", color: "var(--chart-3)", chart: true },
  {
    id: "blocked",
    label: "Stopped",
    color: "var(--destructive)",
    chart: true,
  },
];

const boot = JSON.parse(
  document.getElementById("share-data")?.textContent ?? "null",
);
const token =
  location.pathname.match(/\/view\/([\w-]+)\/?$/)?.[1] ??
  location.hash.slice(1);
const GONE = "This share link is invalid or has expired.";
const LIVE_MS = 60_000;

const initialRange = new URLSearchParams(location.search).get("range");
let range = $state(
  RANGES.some((r) => r.id === initialRange) ? initialRange : "last7days",
);
let updated = $state(boot?.stats ? Date.now() : 0);
let now = $state(Date.now());
let share = $state.raw(
  boot?.stats && boot.range === untrack(() => range) ? boot : null,
);
let geo = $state.raw(null);
let error = $state(
  boot?.gone ? GONE : token ? "" : "This link is missing its share token.",
);
let notice = $state("");
let retryable = $state(false);
let loading = $state(false);
let seq = 0;
const seen = new Map();
const flights = new Map();
let hot = $state(null);

const shown = $derived(share?.chartData?.duration ?? range);
const rangeInfo = $derived(RANGES.find((r) => r.id === shown));

const dayFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const utcDayFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const utcShortFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const series = $derived(
  (share?.chartData?.data ?? []).map((d) => ({
    b: d.bucket * 1000,
    challenges: d.challenges || 0,
    solved: d.verified || 0,
    blocked: (d.failed || 0) + (d.blocked || 0),
  })),
);
const bucket = $derived((share?.chartData?.bucketSize ?? 3600) * 1000);
const totals = $derived.by(() => {
  const s = share?.stats;
  if (!s) return null;
  return {
    all: s.challenges || 0,
    stopped: (s.failed || 0) + (s.blocked || 0),
  };
});

const SAMPLE_TOTALS = { all: 2650, stopped: 389 };
const span = $derived.by(() => {
  if (!series.length) return "";
  const from = new Date(series[0].b);
  const to = new Date(series.at(-1).b);
  const last = utcDayFmt.format(to);
  const day = (d) => d.toISOString().slice(0, 10);
  if (day(from) === day(to)) return `${last}, UTC`;
  const first =
    from.getUTCFullYear() === to.getUTCFullYear()
      ? utcShortFmt.format(from)
      : utcDayFmt.format(from);
  return `${first} to ${last}, UTC`;
});

const when = $derived(
  rangeInfo.when ??
    (series.length
      ? `since ${utcDayFmt.format(new Date(series[0].b))}`
      : "yet"),
);

const full = (n) => n.toLocaleString(locale);

const relDays = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

const expires = $derived.by(() => {
  if (!share?.expires) return null;
  const day = (t) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(share.expires) - day(now)) / 86_400_000);
  if (days > 7)
    return { text: dayFmt.format(new Date(share.expires)), soon: false };
  return { text: relDays.format(Math.max(0, days), "day"), soon: days <= 2 };
});

const countries = $derived(
  geo
    ? (geo.countries ?? []).map((c) => ({
        value: c.code,
        name: countryName(c.code),
        n: c.count,
      }))
    : null,
);

const get = async (path) => {
  try {
    const res = await fetch(url(path));
    if (res.status === 429)
      return {
        shown: true,
        error:
          "You've refreshed too often. Wait a few seconds, then try again.",
      };
    return await res.json();
  } catch {
    return {
      shown: true,
      error: "Couldn't reach the server. Check your connection and try again.",
    };
  }
};

const statsPath = `share/${encodeURIComponent(token)}`;
const getGeo = (id) => get(`${statsPath}/geo-stats?chartDuration=${id}`);
const showGeo = (data) => {
  if (!data?.error) geo = data;
  else if (geo?.range !== range) geo = {};
};

const fetchRange = (id) => {
  if (!flights.has(id)) {
    const flight = [get(`${statsPath}?chartDuration=${id}`), getGeo(id)];
    flights.set(id, flight);
    Promise.all(flight).then(([data, places]) => {
      flights.delete(id);
      if (data?.stats && places?.range)
        seen.set(id, { share: data, geo: places, at: Date.now() });
    });
  }
  return flights.get(id);
};

const fresh = (id) => Date.now() - (seen.get(id)?.at ?? 0) < LIVE_MS;

let resting;
const peek = (id) => {
  clearTimeout(resting);
  if (!id || id === range || fresh(id)) return;
  resting = setTimeout(() => fetchRange(id), 60);
};

const stale = $derived(
  updated && now - updated >= 2 * LIVE_MS
    ? `Updated ${Math.round((now - updated) / 60_000)} min ago`
    : "",
);

async function load(quiet = false) {
  const id = ++seq;
  loading = !quiet;
  const [stats, places] = fetchRange(range);
  if (!share)
    places.then((found) => {
      if (id === seq) showGeo(found);
    });
  const [data, found] = await Promise.all([stats, share ? places : null]);
  if (id !== seq) return;
  loading = false;
  if (data?.shown && share) {
    if (!quiet) notice = data.error;
    return;
  }
  if (!data?.stats) {
    retryable = !!data?.shown;
    error = data?.shown ? data.error : GONE;
    document.title = "Stats unavailable";
    return;
  }
  error = "";
  notice = "";
  share = data;
  if (found) showGeo(found);
  updated = Date.now();
  now = updated;
  document.title = `${data.name} – Cap stats`;
}

const download = () => {
  const lines = [
    "time_utc,attempts,passed,stopped",
    ...series.map(
      (d) =>
        `${new Date(d.b).toISOString()},${d.challenges},${d.solved},${d.blocked}`,
    ),
  ];
  const slug =
    share.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "cap-stats";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([`${lines.join("\n")}\n`], { type: "text/csv" }),
  );
  a.download = `${slug}-${shown}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const setRange = (id) => {
  if (id === range) return;
  range = id;
  const params = new URLSearchParams(location.search);
  if (id === "last7days") params.delete("range");
  else params.set("range", id);
  const search = params.toString();
  history.replaceState(
    history.state,
    "",
    `${location.pathname}${search ? `?${search}` : ""}${location.hash}`,
  );
  const known = seen.get(id);
  if (known) {
    ({ share, geo, at: updated } = known);
    now = Date.now();
    notice = "";
  }
  if (!fresh(id)) return load(!!known);
  seq++;
  loading = false;
};

onMount(() => {
  const reload = () => location.reload();
  window.addEventListener("hashchange", reload);
  if (share)
    getGeo(range).then((places) => {
      if (places?.range)
        seen.set(places.range, { share: boot, geo: places, at: updated });
      if (!seq) showGeo(places);
    });
  else if (token && !error) load();
  const root = document.documentElement;
  let wasDark = false;
  const beforePrint = () => {
    if (!root.classList.contains("dark")) return;
    wasDark = true;
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  };
  const afterPrint = () => {
    if (!wasDark) return;
    wasDark = false;
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  };
  const tint = document.querySelector('meta[name="theme-color"]');
  const syncTint = () => {
    if (tint)
      tint.content = root.classList.contains("dark") ? "#1a1b1f" : "#fcfcfd";
  };
  const tintWatch = new MutationObserver(syncTint);
  tintWatch.observe(root, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("beforeprint", beforePrint);
  window.addEventListener("afterprint", afterPrint);
  const live = () => {
    now = Date.now();
    if (document.hidden || !share || loading || range === "yesterday") return;
    if (now - updated >= LIVE_MS) load(true);
  };
  const timer = setInterval(live, 15_000);
  document.addEventListener("visibilitychange", live);
  return () => {
    window.removeEventListener("hashchange", reload);
    tintWatch.disconnect();
    window.removeEventListener("beforeprint", beforePrint);
    window.removeEventListener("afterprint", afterPrint);
    document.removeEventListener("visibilitychange", live);
    clearInterval(timer);
  };
});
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

{#snippet worldMap(list)}
  {#if !list || list.length}
    <div class="map min-w-0 print:hidden" aria-busy={!list}>
      {#await import("../activity/WorldMap.svelte") then { default: WorldMap }}
        <WorldMap
          highlight={hot}
          values={Object.fromEntries((list ?? []).map((r) => [r.value, Math.max(1, Math.round((r.n / geo.totalCountry) * 100))]))}
          describe={(code) => {
            const r = list?.find((x) => x.value === code);
            return r ? `${percent(r.n, geo.totalCountry)} of attempts` : "No attempts";
          }}
        />
      {:catch}<LoadFailed what="the map" class="aspect-[2.4]" />{/await}
    </div>
  {/if}
{/snippet}

<NotchFilter />

<div class="flex min-h-dvh flex-col bg-sidebar text-foreground md:p-2 print:block print:min-h-0 print:bg-background print:p-0">
<div class="relative flex flex-1 flex-col bg-background md:rounded-lg print:block">
  <header class="notch-shadow z-40 flex print:hidden flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-border bg-background px-4 py-2.5 md:pointer-events-none md:h-11 md:flex-nowrap md:items-stretch md:gap-0 md:border-b-0 md:bg-transparent md:p-0 md:[&>*]:pointer-events-auto">
    <div class="relative flex min-w-0 flex-1 items-center gap-2.5 md:flex-none md:rounded-tl-lg md:bg-sidebar md:ps-5">
      <a
        class="-ms-1 inline-flex min-h-8 items-center gap-2 rounded-md px-1 text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        href="https://trycap.dev"
        target="_blank"
        rel="noreferrer"
      >
        <img src="./public/logo-small.webp" alt="" width="22" height="22" class="size-[22px] shrink-0" />
        Cap
      </a>
      <span class="absolute start-0 end-0 bottom-0 hidden h-px bg-border md:block"></span>
    </div>
    <svg class="hidden h-11 w-11 shrink-0 md:block" viewBox="0 0 44 44" aria-hidden="true"><path fill="var(--sidebar)" d="M0 0H44V.5C33 .5 28.4 5.5 25.5 13L18.5 31C15.6 38.5 11 43.5 0 43.5V44H0Z" /><clipPath id="share-ear-l"><rect y="1.25" width="44" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#share-ear-l)" d="M44 .5C33 .5 28.4 5.5 25.5 13L18.5 31C15.6 38.5 11 43.5 0 43.5" /></svg>
    <div class="hidden flex-1 md:pointer-events-none md:block"></div>
    {#if !error}
      <svg class="hidden h-11 w-11 shrink-0 md:block" viewBox="0 0 44 44" aria-hidden="true"><path fill="var(--sidebar)" d="M44 0H0V.5C11 .5 15.6 5.5 18.5 13L25.5 31C28.4 38.5 33 43.5 44 43.5V44H44Z" /><clipPath id="share-ear-r"><rect y="1.25" width="44" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#share-ear-r)" d="M0 .5C11 .5 15.6 5.5 18.5 13L25.5 31C28.4 38.5 33 43.5 44 43.5" /></svg>
      <div class="relative flex shrink-0 items-center gap-2 md:rounded-tr-lg md:bg-sidebar md:pe-3 md:[&>:first-child]:-ms-2 md:[&_[data-button]]:px-2">
        <RangePicker value={range} ranges={RANGES} onchange={setRange} onpeek={peek} />
        <Button variant="ghost" class="ps-2.5" aria-label="Download CSV" title="Download the chart as CSV" disabled={!series.length} onclick={download}>
          <Icon name="download" size={15} />
          CSV
        </Button>
        <span class="absolute start-0 end-0 bottom-0 hidden h-px bg-border md:block"></span>
      </div>
    {/if}
  </header>

  <main class="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 pt-5 pb-10 md:px-5 print:block print:space-y-4 print:px-0">
    {#if !error}
      <div class="flex min-w-0 flex-col gap-5 pt-1 pb-4 md:gap-7 md:pt-5 md:pb-6">
        <div class="flex min-w-0 flex-col gap-1 md:flex-row md:items-baseline md:justify-between md:gap-6">
          <Ready class="min-w-0 self-start md:self-auto" loading={!share}>
            <h1 class="text-lg/snug font-semibold text-balance [overflow-wrap:anywhere]">{share?.name ?? "Shared stats"}</h1>
          </Ready>
          <Ready class="self-start md:shrink-0 md:self-auto" loading={!share}>
            <p class="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground tabular-nums">
              <span>{span || (share ? `No data in ${rangeInfo.long}` : "Jan 1 to Jan 7, 2026, UTC")}</span>
              {#if stale}<span>{stale}</span>{/if}
              {#if expires}<span class={expires.soon ? "text-warning-ink" : ""}>Link expires {expires.text}</span>{/if}
            </p>
          </Ready>
        </div>
        <Ready data={totals && { ...totals, when }} sample={{ ...SAMPLE_TOTALS, when }}>
          {#snippet children({ all, stopped, when })}
            <p class="text-xl/snug font-semibold text-pretty md:text-2xl/snug">
              {#if !all}
                No attempts {when}.
              {:else if !stopped}
                {all === 1 ? "" : "All "}{full(all)} {all === 1 ? "attempt" : "attempts"} passed {when}.
              {:else}
                Cap stopped {full(stopped)} of {full(all)} {all === 1 ? "attempt" : "attempts"} {when}.
              {/if}
            </p>
          {/snippet}
        </Ready>
      </div>
    {:else}
      <h1 class="sr-only">Stats unavailable</h1>
    {/if}
    {#if error}
      <div class="flex flex-1 items-center justify-center py-16" role="alert">
        {#if retryable}
          <Empty art="offline" title="Couldn't load these stats">
            {error}
            {#snippet action()}
              <Button aria-busy={loading} onclick={() => !loading && load()}>
                Try again
              </Button>
            {/snippet}
          </Empty>
        {:else}
          <Empty art="link" title="This link doesn't work">{error} Ask the person who shared it for a new link.</Empty>
        {/if}
      </div>
    {:else}
      {#if notice}<p class="text-sm text-pretty text-warning-ink" role="status">{notice}</p>{/if}
      {#if !totals || totals.all}
        <Card class="print:break-inside-avoid" role="region" aria-label="Attempts">
          <CardContent class="pt-5 pb-0">
            {#if share}
              <TrafficChart {series} {bucket} metric="challenges" metrics={METRICS} badLabel="Stopped" />
            {:else}
              <div class="h-[19.5rem]" aria-busy="true"></div>
            {/if}
          </CardContent>
        </Card>
      {/if}

      {#if !geo || geo.countries?.length}
        <ShareBreakdown rows={countries} total={geo?.totalCountry} icon={flagIcon} figure={worldMap} onhover={(code) => (hot = code)} />
      {/if}
    {/if}
  </main>

  <footer class="mx-auto flex w-full max-w-6xl flex-wrap items-center {error ? 'justify-center' : ''} gap-x-4 gap-y-2 px-4 pb-8 text-sm text-muted-foreground md:px-5">
    <a
      class="inline-flex items-center gap-2 rounded-sm underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
      href="https://trycap.dev"
      target="_blank"
      rel="noreferrer"
    >
      Stats from Cap, the open source CAPTCHA
    </a>
  </footer>
  <div class="pointer-events-none absolute inset-0 z-50 hidden rounded-[inherit] print:hidden shadow-[inset_0_0_0_1px_var(--border)] md:block" aria-hidden="true"></div>
</div>

<style>
  .map {
    --card: var(--background);
  }
</style>
</div>
