<script>
import { untrack } from "svelte";
import { Button, Checkbox, Empty, Select } from "../../components/cap/index.js";
import { wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { toast } from "../../lib/ui.svelte.js";
import { lazy } from "./lazy.js";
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
} = $props();

const OUTCOMES = [
  ["pass", "Allowed"],
  ["challenge", "Asked for a code"],
  ["block", "Blocked"],
];

const loadDrawer = lazy(() => import("../events/EventDrawer.svelte"));
let Drawer = $state.raw(null);
let rows = $state.raw([]);
let next = $state(null);
let loading = $state(false);
let drawerOpen = $state(false);
let drawerId = $state(null);
const preview = $derived(rows.find((e) => e.id === drawerId) ?? null);
let event = $state("");
let outcome = $state("");
let changes = $state(false);
let filtered = $state(false);
let failed = $state(null);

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
    seq++;
    loading = false;
    failed = null;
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
  untrack(() => openEvent(focus));
  focus = null;
});

const warmDrawer = async () => {
  if (!Drawer) Drawer = await loadDrawer().catch(() => null);
};
const openEvent = async (id) => {
  drawerId = id;
  drawerOpen = true;
  await warmDrawer();
  if (Drawer) return;
  drawerOpen = false;
  toast("Couldn't open this event", "error");
};

let seq = 0;
const reload = async () => {
  const mine = ++seq;
  loading = true;
  failed = null;
  const r = await api(
    "GET",
    `${path}${qs({ range, limit: 100, only: "events", ...narrow })}`,
  );
  if (mine !== seq) return;
  loading = false;
  if (!r?.events) {
    rows = [];
    next = null;
    failed = r?.error || "The server didn't answer";
    return;
  }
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

const more = async () => {
  if (loading) return;
  const mine = ++seq;
  loading = true;
  const r = await api(
    "GET",
    `${path}${qs({ range, cursor: next, limit: 100, only: "events", ...narrow })}`,
  );
  if (mine !== seq) return;
  loading = false;
  if (!r?.events)
    return toast(r?.error || "Couldn't load older events", "error");
  rows = [...rows, ...r.events.events];
  next = r.events.next;
};
</script>

{#if facets}
<div class="flex flex-wrap items-center gap-2">
  <Select size="sm" bind:value={event} options={eventOptions} aria-label="Event type" class="max-sm:flex-1" />
  <Select size="sm" bind:value={outcome} options={outcomeOptions} aria-label="Outcome" class="max-sm:flex-1" />
  <label class="flex h-8 cursor-pointer items-center gap-2 px-1 text-[13px] max-sm:basis-full" title="New device, country, network or operating system, or impossible travel">
    <Checkbox bind:checked={changes} label="Only changes" />
    Only changes
  </label>
  {#if active}
    <Button size="sm" variant="ghost" onclick={clear}>Clear filters</Button>
    <Button size="sm" variant="ghost" class="ms-auto" onclick={() => drill([...explore, ...narrowFilters, `range:${range}`])}>Open these in Events</Button>
  {/if}
</div>
{/if}

{#if rows.length}
  <div onpointerenter={warmDrawer} onfocusin={warmDrawer}>
  <ProfileSessions
    {rows}
    by={sessionBy}
    {siteKey}
    ruled={!!facets}
    onolder={next ? more : null}
    busy={loading}
    onopen={openEvent}
  />
  </div>
{:else if failed}
  <div class="flex flex-wrap items-center gap-3 border-t border-border py-4 text-[13px] text-muted-foreground" role="alert">
    <p>Couldn't load these events. {failed.replace(/\.+$/, "")}.</p>
    <Button size="sm" onclick={reload}>Try again</Button>
  </div>
{:else if filtered || active}
  <div class="border-t border-border">
    <Empty art="search" variant="filtered">
      No events match these filters.
      {#snippet action()}<Button size="sm" onclick={clear}>Clear filters</Button>{/snippet}
    </Empty>
  </div>
{:else}
  <div class={facets ? "border-t border-border" : ""}><Empty art="events" variant="filtered" title={range === "all" ? "No events yet" : "No events in this range"}>{range === "all" ? "" : "Pick a longer range to see older ones."}</Empty></div>
{/if}

{#if Drawer}
  <Drawer
    bind:open={drawerOpen}
    id={drawerId}
    {preview}
    {siteKey}
    onopen={(id) => (drawerId = id)}
    onfilter={(f) => {
      drawerOpen = false;
      drill([f, `range:${range}`]);
    }}
  />
{/if}
