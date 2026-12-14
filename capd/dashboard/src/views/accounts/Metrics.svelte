<script>
import { onMount } from "svelte";
import { Button, Empty, Icon, Select } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { flagUrl } from "../../lib/geo.js";
import { app, pageHref, pageQuery } from "../../lib/state.svelte.js";
import { undoable } from "../../lib/ui.svelte.js";
import Avatar from "./Avatar.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import InsightCard from "./InsightCard.svelte";
import MetricDialog from "./MetricDialog.svelte";
import { FIELD_NAMES, loadMetricFields, metricSentence } from "./metrics.js";
import { userName } from "./profile.js";

const sk = app.key.siteKey;
const countries = new Intl.DisplayNames(undefined, { type: "region" });

let data = $state(null);
let error = $state(null);
let editing = $state(null);
let root = $state(null);
let picked = $state(null);
let seq = 0;
let showAll = $state(false);
$effect(() => {
  picked;
  showAll = false;
});

async function load() {
  const my = ++seq;
  const res = await api("GET", `/keys/${sk}/metrics?top=10`);
  if (my !== seq) return;
  if (!res || res.error) {
    error = res?.error ?? "Couldn't load metrics";
    return;
  }
  error = null;
  data = res;
  if (!res.metrics.some((m) => m.id === picked))
    picked = res.metrics[0]?.id ?? null;
}

$effect(() => {
  load();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible" && !editing) load();
  }, 30_000);
  return () => clearInterval(timer);
});

onMount(() => {
  if (pageQuery().get("show") !== "metrics") return;
  requestAnimationFrame(() => root?.scrollIntoView({ block: "start" }));
});

const refreshFields = () => loadCatalog().then(() => loadMetricFields(sk));

const href = (m, v) =>
  m.per === "account"
    ? pageHref(`/keys/${sk}/users/${v.value}`)
    : m.per === "fp"
      ? pageHref(`/keys/${sk}/devices/${v.value}`)
      : m.per === "ip"
        ? pageHref(`/keys/${sk}/ips/${encodeURIComponent(v.value)}`)
        : null;

const valueText = (m, v) => {
  if (m.per === "account") return userName(v.label, v.value);
  if (m.per === "country") {
    try {
      return countries.of(v.value) ?? v.value;
    } catch {
      return v.value;
    }
  }
  if (m.per === "asn") return `AS${v.value}`;
  return v.value;
};

function remove(m) {
  const before = data.metrics;
  data = { ...data, metrics: before.filter((x) => x.id !== m.id) };
  picked = data.metrics[0]?.id ?? null;
  undoable({
    message: `Deleted ${m.name}`,
    commit: async () => {
      const res = await api("DELETE", `/keys/${sk}/metrics/${m.id}`);
      if (!res?.success) return res?.error ?? "Couldn't delete this metric";
      refreshFields();
    },
    undo: () => {
      data = { ...data, metrics: before };
      picked = m.id;
    },
  });
}

const current = $derived(
  data?.metrics.find((m) => m.id === picked) ?? data?.metrics[0] ?? null,
);
</script>

<div bind:this={root} class="scroll-mt-14">
<InsightCard id="metrics" title="Metrics" count={data?.metrics.length ?? null}>
  {#snippet aside()}
    <Button size="sm" variant="ghost" class="-me-2" onclick={() => (editing = { metric: null })}><Icon name="plus" size={14} />Add metric</Button>
  {/snippet}

  {#if error && !data}
    <Empty art="offline" title="Couldn't load metrics">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else if !data}
    <span class="block h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" aria-busy="true"></span>
  {:else if !current}
    <div class="flex flex-col items-start gap-3">
      <p class="text-[13px] text-muted-foreground">Count events per user, device or IP to use in rules.</p>
    </div>
  {:else}
    {@const m = current}
    {#if error}
      <p class="text-sm text-destructive" role="alert">{error}</p>
    {/if}
    <div class="-mt-1 flex min-w-0 flex-col">
      {#if data.metrics.length > 1}
        <label class="mb-2 flex min-w-0 flex-col gap-1.5">
          <span class="sr-only">Metric</span>
          <Select size="sm" class="w-full min-w-0" title={m.name} bind:value={picked} options={data.metrics.map((metric) => [metric.id, metric.name])} />
        </label>
      {:else}
        <h3 class="text-[13px] font-medium">{m.name}</h3>
      {/if}
      {#if metricSentence(m).toLowerCase().replace(" over ", " in ") !== m.name.toLowerCase()}<p class="mb-3 text-xs text-pretty text-muted-foreground">{metricSentence(m)}</p>{/if}
      {#if m.rules.length}
        <p class="mb-2 text-xs text-pretty text-muted-foreground">
          Used by {#each m.rules as r, i (r.id)}{i ? ", " : ""}<a href={pageHref(`/keys/${sk}/protection`)} class="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline {r.enabled ? 'text-foreground' : ''}" title={r.enabled ? undefined : "This rule is turned off"}>{r.name}</a>{/each}
        </p>
      {/if}
      {#if m.top?.length}<div class="flex items-center justify-between gap-3 border-b border-border py-1.5 text-xs text-muted-foreground" aria-hidden="true"><span>Top {FIELD_NAMES[m.per]?.[1] ?? m.per}</span><span>Count</span></div>{/if}
      <EntityList size={m.top?.length ?? 0} more={showAll ? 0 : Math.max(0, (m.top?.length ?? 0) - 5)} onmore={() => (showAll = true)} empty="Nothing counted yet" class="[&_li_a]:min-h-6 [&_li_a]:leading-5">
        {#each (showAll ? m.top : m.top.slice(0, 5)) as v (v.value)}
          {@const text = valueText(m, v)}
          <EntityRow href={href(m, v)} primary={text} title={text} count={v.count}>
            {#snippet lead()}
              {#if m.per === "account"}<Avatar text={v.label} account={v.value} />{:else if m.per === "country" && flagUrl(v.value)}<img src={flagUrl(v.value)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
            {/snippet}
          </EntityRow>
        {/each}
      </EntityList>
      {#if m.saturated}
        <p class="mt-2 text-xs text-pretty text-muted-foreground">Rare values aren't counted past 5,000 values per stretch.</p>
      {/if}
      {#if !m.builtin}
        <div class="mt-2 -ms-2 flex">
          <Button size="sm" variant="ghost" class="ps-2" onclick={() => (editing = { metric: m })}><Icon name="edit" size={14} />Edit</Button>
          <Button size="sm" variant="ghost" class="ps-2" disabled={m.rules.length > 0} title={m.rules.length ? "Remove it from its rules first" : undefined} onclick={() => remove(m)}><Icon name="trash" size={14} />Delete</Button>
        </div>
      {/if}
    </div>
  {/if}
</InsightCard>
</div>

{#if editing}
  <MetricDialog
    siteKey={sk}
    metric={editing.metric}
    onclose={() => (editing = null)}
    onsaved={(saved) => {
      editing = null;
      if (saved?.id) picked = saved.id;
      load();
      refreshFields();
    }}
  />
{/if}
