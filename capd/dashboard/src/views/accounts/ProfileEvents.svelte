<script>
import { untrack } from "svelte";
import { Button, Checkbox, Empty, Select } from "../../components/cap/index.js";
import { wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { fetchRules } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import EventDrawer from "../events/EventDrawer.svelte";
import ProfileSessions from "./ProfileSessions.svelte";
import { drill } from "./profile.js";

let {
  siteKey,
  path,
  range,
  page,
  facets = null,
  explore = [],
  sessionBy = "fp",
  focus = $bindable(null),
  rules = $bindable({}),
} = $props();

const OUTCOMES = [
  ["pass", "Allowed"],
  ["challenge", "Asked for a code"],
  ["block", "Denied"],
];

let rows = $state([]);
let next = $state(null);
let loading = $state(false);
let collapsed = $state(false);
let drawerOpen = $state(false);
let drawerId = $state(null);
let event = $state("");
let outcome = $state("");
let changes = $state(false);
let filtered = $state(false);

const narrow = $derived({
  event: event || undefined,
  outcome: outcome || undefined,
  changes: changes ? "1" : undefined,
});
const active = $derived(!!(event || outcome || changes));
const withCount = (label, n) => (n ? `${label} (${compact(n)})` : label);
const eventOptions = $derived([
  ["", "All events"],
  ...(facets?.events ?? []).map((e) => [e.id, withCount(e.label, e.n)]),
]);
const outcomeOptions = $derived([
  ["", "Any outcome"],
  ...OUTCOMES.filter(([id]) => facets?.outcomes?.[id]).map(([id, label]) => [
    id,
    withCount(label, facets.outcomes[id]),
  ]),
]);

let applied = "{}";
$effect(() => {
  page;
  untrack(() => {
    if (applied !== "{}") return reload();
    rows = page?.events ?? [];
    next = page?.next ?? null;
    filtered = false;
  });
});

$effect(() => {
  const key = JSON.stringify(narrow);
  if (key === applied) return;
  applied = key;
  untrack(reload);
});

$effect(() => {
  if (!focus) return;
  drawerId = focus;
  drawerOpen = true;
  focus = null;
});

let seq = 0;
const reload = async () => {
  const mine = ++seq;
  loading = true;
  const r = await api(
    "GET",
    `${path}${qs({ range, limit: 100, only: "events", ...narrow })}`,
  );
  if (mine !== seq) return;
  loading = false;
  if (!r?.events) return;
  rows = r.events.events;
  next = r.events.next;
  filtered = active;
};

const clear = () => {
  event = "";
  outcome = "";
  changes = false;
};

const narrowFilters = $derived(
  [
    event &&
      (event.startsWith("type:")
        ? `type:${event.slice(5)}`
        : `action:${event}`),
    outcome && `outcome:${outcome}`,
  ].filter(Boolean),
);

$effect(() => {
  wantLabels(
    siteKey,
    rows.map((e) => e.account),
  );
});

$effect(() => {
  fetchRules(siteKey).then((r) => {
    if (Array.isArray(r))
      rules = Object.fromEntries(r.map((x) => [x.id, x.name || x.id]));
  });
});

const more = async () => {
  if (loading) return;
  loading = true;
  const r = await api(
    "GET",
    `${path}${qs({ range, cursor: next, limit: 100, only: "events", ...narrow })}`,
  );
  loading = false;
  if (!r?.events) return;
  rows = [...rows, ...r.events.events];
  next = r.events.next;
};
</script>

<div class="mb-3 flex flex-wrap items-center gap-2">
  <Select size="sm" bind:value={event} options={eventOptions} aria-label="Event type" class="max-sm:flex-1" />
  <Select size="sm" bind:value={outcome} options={outcomeOptions} aria-label="Outcome" class="max-sm:flex-1" />
  <label class="flex h-8 cursor-pointer items-center gap-2 px-1 text-[13px] max-sm:basis-full" title="New device, country, ISP or operating system, or impossible travel">
    <Checkbox bind:checked={changes} label="Only changes" />
    Only changes
  </label>
  {#if active}
    <Button size="sm" variant="ghost" onclick={clear}>Clear filters</Button>
    <Button size="sm" variant="ghost" class="ms-auto" onclick={() => drill([...explore, ...narrowFilters, `range:${range}`])}>Open these in Explore</Button>
  {/if}
</div>

{#if rows.length}
  <ProfileSessions
    {rows}
    by={sessionBy}
    {siteKey}
    {rules}
    bind:collapsed
    onopen={(id) => {
      drawerId = id;
      drawerOpen = true;
    }}
  />
  {#if next && !collapsed}
    <div class="mt-3 flex justify-center">
      <Button size="sm" aria-busy={loading} onclick={more}>Load older events</Button>
    </div>
  {/if}
{:else if filtered || active}
  <div class="border-t border-border">
    <Empty art="search" variant="filtered">
      No events match these filters in this range.
      {#snippet action()}<Button size="sm" onclick={clear}>Clear filters</Button>{/snippet}
    </Empty>
  </div>
{:else}
  <div class="border-t border-border"><Empty art="events" variant="filtered" title="No events in this range">Pick a longer range to see older ones.</Empty></div>
{/if}

<EventDrawer
  bind:open={drawerOpen}
  id={drawerId}
  {siteKey}
  onopen={(id) => (drawerId = id)}
  onfilter={(f) => {
    drawerOpen = false;
    drill([f, `range:${range}`]);
  }}
/>
