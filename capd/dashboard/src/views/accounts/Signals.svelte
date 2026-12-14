<script>
import {
  Button,
  Empty,
  Icon,
  Input,
  PageHeader,
  RangePicker,
  Select,
} from "../../components/cap/index.js";
import { SlidingTabs } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import RuleSpark from "../../polish/protection/RuleSpark.svelte";
import CustomSignalEditor from "./CustomSignalEditor.svelte";
import { loadCustomSignals } from "./custom-signals.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import InsightCard from "./InsightCard.svelte";
import Metrics from "./Metrics.svelte";
import { drill, RANGES } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";

const sk = app.key.siteKey;
const nf = new Intl.NumberFormat();
const and = new Intl.ListFormat(undefined, { type: "conjunction" });
const LIVE_MS = 30_000;
const SORTS = {
  events: (a, b) => b.events - a.events,
  change: (a, b) => b.events - b.previous - (a.events - a.previous),
  users: (a, b) => b.users - a.users || b.events - a.events,
  precision: (a, b) => (b.precision ?? -1) - (a.precision ?? -1),
};

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let category = $state("all");
let query = $state("");
let sort = $state("events");
let data = $state(null);
let loading = $state(true);
let error = $state(null);
let quality = $state(null);
let creating = $state(false);
let openingCreate = $state(false);
let lists = $state([]);
let seq = 0;

const rangeInfo = $derived(RANGES.find((r) => r.id === range) ?? RANGES[1]);
const reviewed = $derived(!!quality && quality.fraud + quality.legit > 0);
const all = $derived(
  (data?.signals ?? []).map((s) => {
    const c = quality?.signals?.[s.flag];
    const seen = (c?.fraud ?? 0) + (c?.legit ?? 0);
    return {
      ...s,
      review: seen ? c : null,
      precision: seen ? c.fraud / seen : null,
    };
  }),
);
const parents = $derived(
  new Set(all.filter((s) => s.kind === "signal").map((s) => s.id)),
);
const top = $derived(all.filter((s) => !(s.adds && parents.has(s.adds))));
const needle = $derived(query.trim().toLowerCase());
const shown = $derived(
  top.filter(
    (s) =>
      (category === "all" || s.category === category) &&
      (!needle ||
        s.name.toLowerCase().includes(needle) ||
        s.id.includes(needle) ||
        s.description?.toLowerCase().includes(needle)),
  ),
);
const filtered = $derived(category !== "all" || !!needle);
const fired = $derived(shown.filter((s) => s.events).toSorted(SORTS[sort]));
const quiet = $derived(shown.filter((s) => !s.events));
let quietOpen = $state(false);
const anyFired = $derived(shown.some((s) => s.events));
const comparable = $derived(top.some((s) => s.previous));
const changes = $derived.by(() => {
  if (!comparable) return [];
  const by = (a, b) =>
    Math.abs(b.events - b.previous) - Math.abs(a.events - a.previous);
  const up = shown.filter((s) => s.events > s.previous).toSorted(by);
  const down = shown.filter((s) => s.events < s.previous).toSorted(by);
  const downs = Math.min(down.length, Math.max(3, 8 - up.length));
  return [...up.slice(0, 8 - downs), ...down.slice(0, downs)];
});
const shownFlags = $derived(new Set(shown.map((s) => s.flag)));
const patterns = $derived(
  (data?.patterns ?? []).filter(
    (p) => !filtered || p.flags.some((f) => shownFlags.has(f)),
  ),
);
const categories = $derived([
  ["all", "All categories"],
  ...(data?.categories ?? []).map((c) => [c.id, c.label]),
]);

async function load(quietly = false) {
  const my = ++seq;
  loading = !quietly;
  const res = await api("GET", `/keys/${sk}/signals${qs({ range })}`);
  if (my !== seq) return;
  loading = false;
  if (!res || res.error) {
    error = res?.error ?? "Couldn't load signals";
    return;
  }
  error = null;
  data = res;
}

$effect(() => {
  range;
  data = null;
  error = null;
  load();
});

$effect(() => {
  api("GET", `/keys/${sk}/review/quality`).then((r) => {
    if (r && !r.error) quality = r;
  });
  const timer = setInterval(() => {
    if (document.visibilityState === "visible" && !creating) load(true);
  }, LIVE_MS);
  return () => clearInterval(timer);
});

const openCreate = async () => {
  if (openingCreate) return;
  openingCreate = true;
  const [res] = await Promise.all([api("GET", "/lists"), loadCatalog()]);
  openingCreate = false;
  if (!Array.isArray(res))
    return toast(res?.error || "Couldn't load lists for this signal", "error");
  lists = res.filter((l) => !l.id.startsWith("blk_"));
  creating = true;
};

async function create(draft) {
  const res = await api("POST", `/keys/${sk}/custom-signals`, draft);
  if (!res?.success) return res ?? { error: "Couldn't save this signal" };
  creating = false;
  toast("Signal added");
  await loadCustomSignals(sk);
  load(true);
  return res;
}

const href = (s) => pageHref(`/keys/${sk}/signals/${s.id}`);
const delta = (s) => {
  if (!s.previous) return "new";
  if (!s.events || s.events > s.previous * 10)
    return `from ${compact(s.previous)}`;
  const p = Math.round(((s.events - s.previous) / s.previous) * 100);
  return `${Math.abs(p)}%`;
};
const varies = (pick) => new Set(fired.map(pick)).size > 1;
const cols = $derived({
  fraud: reviewed && varies((s) => s.precision),
  rules: varies((s) => s.rules.length),
  users: varies((s) => s.users),
});
const sortOptions = $derived([
  ["events", "Most events"],
  ["change", "Biggest rise"],
  ["users", "Most users"],
  ...(cols.fraud ? [["precision", "Most often fraud"]] : []),
]);
const head = "w-14 shrink-0 text-end text-xs text-muted-foreground";
const cell = "w-14 shrink-0 text-end text-[13px] tabular-nums";
const sideHead = "w-11 shrink-0 text-end text-xs text-muted-foreground";
const sideCell = "w-11 shrink-0 text-end text-[13px] tabular-nums";
let sideTab = $state("changes");
let rulesAll = $state(false);
let pairsAll = $state(false);
const sideTabs = $derived([
  ...(changes.length
    ? [{ id: "changes", text: "Changes", count: changes.length }]
    : []),
  ...(patterns.length
    ? [{ id: "pairs", text: "Pairs", count: patterns.length }]
    : []),
]);
const sideShown = $derived(
  sideTabs.some((t) => t.id === sideTab) ? sideTab : sideTabs[0]?.id,
);
</script>

<PageHeader title="Signals">
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
    <Button size="md" class="ps-3" aria-busy={openingCreate} onclick={openCreate}><Icon name="plus" size={14} />New signal</Button>
  {/snippet}
</PageHeader>

{#snippet heads(first, labels, h = head)}
  <div class="flex min-h-7 items-center gap-3 border-b border-border" aria-hidden="true">
    <span class="flex-1 text-xs text-muted-foreground">{first}</span>
    {#each labels as [label, title, w] (label)}<span class="{h} {w ?? ''} {label === 'Trend' ? 'max-lg:hidden' : ''}" {title}>{label}</span>{/each}
  </div>
{/snippet}

{#snippet tabLabel(tab)}{tab.text}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{tab.count}</span>{/snippet}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  <div class="flex flex-wrap items-center gap-2">
    <label class="block min-w-40 flex-1 sm:max-w-72">
      <span class="sr-only">Search signals</span>
      <Input type="search" icon="search" size="sm" class="text-sm" placeholder="Search signals" autocomplete="off" bind:value={query} />
    </label>
    <label class="block">
      <span class="sr-only">Category</span>
      <Select size="sm" bind:value={category} options={categories} />
    </label>
    {#if filtered}
      <Button size="sm" variant="ghost" onclick={() => { query = ""; category = "all"; }}>Clear</Button>
    {/if}
  </div>

  <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
    <div class="flex min-w-0 flex-col gap-6">
      {#if error && !data}
        <Empty art="offline" title="Couldn't load signals">
          {error}
          {#snippet action()}<Button size="sm" onclick={() => load()}>Try again</Button>{/snippet}
        </Empty>
      {:else if !data}
        <div class="flex flex-col gap-2 rounded-xl border border-border px-5 py-4" aria-busy="true">
          {#each Array(8) as _, j (j)}
            <span class="block h-7 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style:opacity={1 - j * 0.1}></span>
          {/each}
        </div>
      {:else if !shown.length}
        <Empty art="search" variant="filtered">
          No signals match these filters.
          {#snippet action()}<Button size="sm" onclick={() => { query = ""; category = "all"; }}>Clear filters</Button>{/snippet}
        </Empty>
      {:else}
        {#if error}<p class="text-sm text-destructive" role="status">{error}<Button size="sm" variant="ghost" onclick={() => load()}>Try again</Button></p>{/if}
        <InsightCard title={filtered ? "Matching signals" : "All signals"} count={shown.length} class="transition-opacity duration-200 {loading ? 'opacity-60' : ''}">
          {#snippet aside()}
            <label class="block">
              <span class="sr-only">Sort by</span>
              <Select size="sm" bind:value={sort} options={sortOptions} />
            </label>
          {/snippet}
          <div class="-mt-1 flex min-w-0 flex-col" aria-busy={loading}>
            {#if anyFired}{@render heads("Signal", [["Last seen", undefined, "max-lg:hidden"], ["Events"], ...(cols.users ? [["Users", undefined, "max-sm:hidden"]] : []), ...(cols.fraud ? [["Fraud", "Share of the reviewed accounts it fired on that you marked fraud", "max-sm:hidden"]] : []), ...(cols.rules ? [["Rules", undefined, "max-sm:hidden"]] : []), ["Trend"]])}{/if}
            <EntityList size={fired.length} class="[&_li_a]:min-h-6 [&_li_a]:leading-5">
              {#each fired as s (s.flag)}
                {@const off = s.override?.off || s.custom?.enabled === false}
                <EntityRow href={href(s)} primary={s.name} wrap title={s.description ? `${s.name}: ${s.description}` : s.name} meta={off ? "Off" : null}>
                  {#snippet end()}
                    <span class="{cell} text-muted-foreground max-lg:hidden" title={s.last ? new Date(s.last).toLocaleString() : undefined}>{s.last ? ago(s.last) : ""}</span>
                    <span class={cell} title={nf.format(s.events)}>{compact(s.events)}</span>
                    {#if cols.users}<span class="{cell} max-sm:hidden {s.users ? '' : 'text-faint-foreground'}">{compact(s.users)}</span>{/if}
                    {#if cols.fraud}
                      <span class="{cell} max-sm:hidden {s.review && s.precision < 0.5 ? 'font-medium text-foreground' : ''}" title={s.review ? `${s.review.fraud} fraud and ${s.review.legit} legit` : "None of the accounts it fired on were reviewed"}>{s.review ? `${Math.round(s.precision * 100)}%` : ""}</span>
                    {/if}
                    {#if cols.rules}
                      <span class="{cell} max-sm:hidden {s.rules.length ? 'text-muted-foreground' : 'text-faint-foreground'}" title={s.rules.map((r) => r.name).join(", ") || undefined}>{s.rules.length}</span>
                    {/if}
                    <span class="flex w-14 shrink-0 justify-end max-lg:hidden"><RuleSpark series={s.series} bars={s.series.length} tone="var(--chart-3)" /></span>
                  {/snippet}
                </EntityRow>
              {/each}
            </EntityList>
            {#if quiet.length}
              <button type="button" disabled={!anyFired} class="mt-2 -ms-2 flex min-h-8 cursor-pointer items-center gap-1.5 self-start rounded-md px-2 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-expanded={quietOpen || !anyFired} onclick={() => (quietOpen = !quietOpen)}>
                {quiet.length} {quiet.length === 1 ? "signal" : "signals"} didn't fire in {rangeInfo.long}
                <svg viewBox="0 0 8 8" aria-hidden="true" class="size-2 text-faint-foreground motion-safe:transition-[rotate] motion-safe:duration-150 {quietOpen || !anyFired ? '' : '-rotate-90'}"><path d="M1.5 2.5h5L4 5.75z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round" /></svg>
              </button>
              {#if quietOpen || !anyFired}
                <EntityList size={quiet.length} class="[&_li_a]:min-h-6 [&_li_a]:leading-5">
                  {#each quiet as s (s.flag)}
                    <EntityRow href={href(s)} primary={s.name} wrap title={s.description ? `${s.name}: ${s.description}` : s.name} />
                  {/each}
                </EntityList>
              {/if}
            {/if}
          </div>
        </InsightCard>
      {/if}
    </div>

    <aside class="grid min-w-0 items-start gap-4 {data ? '' : 'max-xl:hidden'} min-[1000px]:grid-cols-2 min-[1000px]:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-1 xl:[&>*:last-child:nth-child(odd)]:col-span-1" aria-label="Changes, pairs and metrics">
      {#if data && anyFired && sideTabs.length}
        <InsightCard title={sideTabs.find((t) => t.id === sideShown)?.text} class="transition-opacity duration-200 {loading ? 'opacity-60' : ''}">
          {#snippet tabs()}
            <SlidingTabs label="Signal changes" tabs={sideTabs.map((t) => ({ ...t, label: tabLabel }))} flat bind:value={sideTab} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center gap-2" />
          {/snippet}
          <div class="-mt-1 flex min-w-0 flex-col">
            {#if sideShown === "changes"}
              {@render heads("Signal", [["Events"], ["Change", "Against the period before", "w-20"]], sideHead)}
              <EntityList size={changes.length} class="[&_li_a]:min-h-6 [&_li_a]:leading-5 [&_li_a]:whitespace-normal [&_li_a]:wrap-anywhere [&_li_a]:overflow-visible">
                {#each changes as s (s.flag)}
                  {@const up = s.events > s.previous}
                  <EntityRow href={href(s)} primary={s.name} wrap title={s.name}>
                    {#snippet end()}
                      <span class={sideCell}>{compact(s.events)}</span>
                      <span class="w-20 shrink-0 text-end text-[13px] tabular-nums flex items-center justify-end gap-1 {up ? 'text-destructive' : 'text-success-ink'}" title="{nf.format(s.previous)} in the period before">
                        <Icon name={up ? "up" : "down"} size={12} />{delta(s)}
                        <span class="sr-only">{up ? "up" : "down"}</span>
                      </span>
                    {/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            {:else}
              {@render heads("Fire together", [["Overlap", "Share of the rarer signal's events that had all of them"], ["Events"], ["Users"]], sideHead)}
              <EntityList size={patterns.length} more={pairsAll ? 0 : patterns.length - 8} onmore={() => (pairsAll = true)} class="[&_li_button]:whitespace-normal [&_li_button]:wrap-anywhere [&_li_button]:overflow-visible [&_li_span.truncate]:whitespace-normal">
                {#each (pairsAll ? patterns : patterns.slice(0, 8)) as p (p.flags.join())}
                  <EntityRow onclick={() => drill([...p.flags.map((f) => `flag:${f}`), `range:${range}`])} primary={p.names[0]} secondary={`and ${and.format(p.names.slice(1))}`} title="{and.format(p.names)}. Open these events in Explore">
                    {#snippet end()}
                      <span class="{sideCell} text-muted-foreground">{Math.round(p.share * 100)}%</span>
                      <span class={sideCell} title="{nf.format(p.events)} events">{compact(p.events)}</span>
                      <span class={sideCell}>{compact(p.users)}</span>
                    {/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            {/if}
          </div>
        </InsightCard>
      {/if}

      {#if reviewed && quality.rules.length && !filtered}
        <InsightCard title="Rules on reviewed accounts" count={quality.rules.length}>
          <div class="-mt-1 flex min-w-0 flex-col">
            {@render heads("Rule", [["Fraud"], ["Legit"]], sideHead)}
            <EntityList size={quality.rules.length}>
              {#each rulesAll ? quality.rules : quality.rules.slice(0, 8) as r (r.id)}
                {@const noisy = r.legit > r.fraud && r.legit >= 2}
                <EntityRow primary={r.name} title={r.name} meta={r.removed ? "Removed" : null}>
                  {#snippet end()}
                    <span class={sideCell}>{nf.format(r.fraud)}</span>
                    <span class="{sideCell} {noisy ? 'font-medium text-foreground' : 'text-muted-foreground'}" title={noisy ? "Matches more legit accounts than fraud" : undefined}>{nf.format(r.legit)}</span>
                  {/snippet}
                </EntityRow>
              {/each}
            </EntityList>
            {#if quality.rules.length > 8}
              <Button size="sm" variant="ghost" class="mt-2 -ms-2 self-start" onclick={() => (rulesAll = !rulesAll)}>{rulesAll ? "Show fewer" : `Show ${nf.format(quality.rules.length - 8)} more`}</Button>
            {/if}
          </div>
        </InsightCard>
      {/if}

      <Metrics />
    </aside>
  </div>
</div>

{#if creating}
  <CustomSignalEditor signal={null} {lists} known={all.filter((s) => s.kind === "signal").map((s) => [s.id, s.name])} onsave={create} onclose={() => (creating = false)} />
{/if}
