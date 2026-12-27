<script>
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { Button, Empty, Icon, Select } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { flagUrl } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { undoable } from "../../lib/ui.svelte.js";
import SlimCard from "../protection/SlimCard.svelte";
import Avatar from "./Avatar.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import MetricDialog from "./MetricDialog.svelte";
import { FIELD_NAMES, loadMetricFields, metricSentence } from "./metrics.js";
import { early, keep, recall } from "./place.js";
import { userName } from "./profile.js";

const sk = app.key.siteKey;
const countries = new Intl.DisplayNames(locale, { type: "region" });

const KEPT = `metrics|${sk}`;
let data = $state(recall(KEPT));
const removing = new SvelteSet();
const metrics = $derived(
  (data?.metrics ?? []).filter((m) => !removing.has(m.id)),
);
let error = $state(null);
let editing = $state(null);
let picked = $state(untrack(() => data?.metrics[0]?.id ?? null));
let seq = 0;
let showAll = $state(false);
$effect(() => {
  picked;
  showAll = false;
});

async function load() {
  const my = ++seq;
  const res =
    (await early(KEPT)) ?? (await api("GET", `/keys/${sk}/metrics?top=10`));
  if (my !== seq) return;
  if (!res || res.error) {
    error = res?.error ?? "Couldn't load metrics";
    return;
  }
  error = null;
  data = res;
  keep(KEPT, res);
  const left = res.metrics.filter((m) => !removing.has(m.id));
  if (!left.some((m) => m.id === picked)) picked = left[0]?.id ?? null;
}

$effect(() => {
  load();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible" && !editing) load();
  }, 30_000);
  return () => clearInterval(timer);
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
  removing.add(m.id);
  picked = metrics[0]?.id ?? null;
  undoable({
    message: `Deleted ${m.name}`,
    commit: async () => {
      const res = await api("DELETE", `/keys/${sk}/metrics/${m.id}`);
      if (!res?.success) return res?.error ?? "Couldn't delete this metric";
      keep(KEPT, null);
      refreshFields();
    },
    undo: () => {
      removing.delete(m.id);
      picked = m.id;
    },
  });
}

const current = $derived(
  metrics.find((m) => m.id === picked) ?? metrics[0] ?? null,
);
</script>

<SlimCard id="metrics" title="Metrics" icon="bars" class="flex flex-col gap-4 py-3.5!">
  {#snippet aside()}
    <Button size="sm" variant="ghost" class="-me-1.5 ps-2" onclick={() => (editing = { metric: null })}><Icon name="plus" size={14} />Add metric</Button>
  {/snippet}

  {#if error && !data}
    <Empty art="offline" title="Couldn't load metrics">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else if !data}
    <div class="h-40" aria-busy="true"></div>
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
      {#if metrics.length > 1}
        <label class="mb-2 flex w-full max-w-sm min-w-0 flex-col gap-1.5">
          <span class="sr-only">Metric</span>
          <Select size="sm" class="w-full min-w-0" title={m.name} bind:value={picked} options={metrics.map((metric) => [metric.id, metric.name])} />
        </label>
      {:else}
        <h3 class="text-[13px] font-medium">{m.name}</h3>
      {/if}
      {#if metricSentence(m).toLowerCase().replace(" over ", " in ") !== m.name.toLowerCase()}<p class="mb-3 text-xs text-pretty text-muted-foreground">{metricSentence(m)}</p>{/if}
      {#if m.rules.length}
        <p class="mb-2 text-xs text-pretty text-muted-foreground">
          Used by {#each m.rules as r, i (r.id)}{i ? ", " : ""}<a href={pageHref(`/keys/${sk}/account-settings?section=rules`)} class="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline {r.enabled ? 'text-foreground' : ''}" title={r.enabled ? undefined : "This rule is turned off"}>{r.name}</a>{/each}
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
</SlimCard>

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
