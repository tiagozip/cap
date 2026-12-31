<script>
import { untrack } from "svelte";
import { pawName } from "../../../../src/policy/pawname.js";
import { Button, Empty, RangePicker } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { liftToasts } from "../../components/ui/toast.svelte.js";
import { accountPeople, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { ruleLabel } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { ANSWERS } from "../explore/fields.js";
import UserPanels from "../panels/UserPanels.svelte";
import AccountListDialog from "./AccountListDialog.svelte";
import ActivityChart from "./ActivityChart.svelte";
import Aside from "./Aside.svelte";
import { forgetAnswers, recall as recallAnswer } from "./answers.js";
import { blockOf, openBlock } from "./blocking.svelte.js";
import { clusterName } from "./clusters.js";
import EntityHeader from "./entity/EntityHeader.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import { lazy } from "./lazy.js";
import NetworkDrawer from "./NetworkDrawer.svelte";
import ProfileActions from "./ProfileActions.svelte";
import ProfileActivity from "./ProfileActivity.svelte";
import ProfileDevices from "./ProfileDevices.svelte";
import ProfileEvents from "./ProfileEvents.svelte";
import ProfileFacts from "./ProfileFacts.svelte";
import ProfileIps from "./ProfileIps.svelte";
import ProfileUsers from "./ProfileUsers.svelte";
import { early, history, holdPlace, keep, recall } from "./place.js";
import {
  deviceName,
  drill,
  foldAt,
  KINDS,
  profilePath,
  RANGES,
  SCORES,
  userDetail,
  userName,
} from "./profile.js";
import ScoreStory from "./ScoreStory.svelte";
import Section from "./Section.svelte";
import { forgetAll, forgetOne } from "./trust.js";
import UserTraits from "./UserTraits.svelte";

let {
  kind,
  id,
  range,
  onrange,
  top,
  lead,
  back,
  seed = null,
  reasons = null,
  decide = null,
  keys = false,
  bar = true,
  settle = 0,
  onerased,
} = $props();

const { siteKey } = app.key;
const { tab, all, gone, idLabel, art } = $derived(KINDS[kind]);
const LIST_KINDS = { user: "account", device: "visitor", ip: "ip" };
const GONE = {
  user: [
    "Cap doesn't know this user",
    "It may have been deleted, or it expired after 180 days without logins.",
  ],
  device: ["No events from this device"],
  ip: ["No events from this IP"],
  cluster: [
    "Cluster not found in this range",
    "Its users may no longer share a device, IP or email.",
  ],
};
const path = $derived(profilePath(kind, id));
const reach = $derived(kind === "cluster" ? range : "all");
const cached = () =>
  recall(`${path}|${reach}`) ??
  (kind === "cluster" ? recallAnswer(`${path}${qs({ range: reach })}`) : null);

let data = $state.raw(untrack(cached));
let held = $state(untrack(() => reach));
let past = $state.raw(untrack(() => recall(`${path}|${reach}|history`)));
let graph = $state.raw(null);
let graphRange = $state("all");
let missing = $state(false);
let failed = $state(null);
let focusEvent = $state(null);
let listing = $state(false);
let network = $state(null);
let networked = $state(false);
let ClusterSections = $state.raw(null);
let allSignals = $state(false);

const loadSections = lazy(() => import("./ClusterSections.svelte"));
$effect(() => {
  if (kind !== "cluster" || ClusterSections) return;
  loadSections().then(
    (View) => {
      ClusterSections = View;
    },
    () => toast("Couldn't load this cluster", "error"),
  );
});

let seq = 0;
let entered = null;
const load = async () => {
  const asked = ++seq;
  const want = reach;
  const key = `${path}|${want}`;
  const first = entered !== key;
  entered = key;
  if (!first) forgetAnswers();
  const known = cached();
  if (known) {
    data = known;
    held = want;
    past = recall(`${key}|history`) ?? past;
  } else if (settle) {
    await new Promise((resolve) => setTimeout(resolve, settle));
    if (asked !== seq) return;
  }
  const read = async () =>
    (first && (await early(key))) ||
    api("GET", `${path}${qs({ range: want })}`);
  const asking =
    kind === "cluster"
      ? null
      : (first && early(`${key}|history`)) || history(path, want);
  const r = await read();
  const h = await Promise.race([
    asking,
    new Promise((resolve) => setTimeout(resolve, 250)),
  ]);
  if (asked !== seq) return;
  past = h ?? recall(`${key}|history`);
  asking?.then((late) => {
    if (asked === seq) past = late;
  });
  missing = r?.error === gone;
  failed = null;
  if (r && !r.error) {
    keep(key, r);
    data = r;
    held = want;
    if (kind === "cluster")
      wantLabels(siteKey, r.sample?.map((s) => s.account) ?? []);
    return;
  }
  if (missing) keep(key, null);
  else failed = r?.error ?? "The server didn't answer";
  if (missing || held !== want) data = null;
  if (data) toast(failed, "error");
};

$effect(() => {
  reach;
  untrack(load);
  return () => seq++;
});

const setGraphRange = async (next) => {
  graphRange = next;
  const found = next === "all" ? null : await history(path, next);
  if (graphRange === next) graph = found;
};
const lived = $derived.by(() => {
  if (graph) return graph.series;
  const points = past?.series.points;
  if (!points) return null;
  const first = points.findIndex((p) =>
    Object.values(p.parts).some((n) => n > 0),
  );
  const from = Math.max(0, Math.min(first - 1, points.length - FEWEST_BARS));
  return { ...past.series, points: points.slice(from) };
});

const label = $derived(data?.label ?? seed?.label);
const known = $derived(data || seed || accountPeople[id.slice(0, 16)]);
const title = $derived.by(() => {
  if (kind === "device") return pawName(id);
  if (kind === "ip") return id;
  if (kind === "cluster") return data ? clusterName(data) : "Cluster";
  return known ? userName(label, id, data?.name ?? seed?.name) : "User";
});
const block = $derived.by(() => {
  if (!data) return seed?.block ?? null;
  if (kind !== "cluster") return blockOf(siteKey, data, { kind, value: id });
  const [first, ...rest] = data.nodes.users.map((u) => u.block);
  return first && rest.every((b) => b?.action === first.action) ? first : null;
});
const explore = $derived.by(() => {
  if (kind === "user") return ["type:account", `account:${id}`];
  if (kind === "device") return [`fp:${id}`];
  if (kind === "ip") return [`ip:${id}`];
  const { devices = [], ips = [] } = data?.nodes ?? {};
  return [
    "type:account",
    devices.length
      ? `fp:${devices.map((d) => d.fp).join(",")}`
      : `ip:${ips.map((i) => i.ip).join(",")}`,
  ];
});
const users = $derived(data?.accounts ?? []);
const devices = $derived(
  (kind === "user" ? data?.linked.devices : data?.devices) ?? [],
);
const ips = $derived((kind === "user" ? data?.linked.ips : data?.ips) ?? []);
const moment = $derived.by(() => {
  const has = (when, least) =>
    SCORES.some(([s]) => {
      const m = data?.explain?.[s]?.[when];
      return m?.factors?.length && m.value >= least;
    });
  return !has("latest", Number.NEGATIVE_INFINITY) && has("peak", 40)
    ? "peak"
    : "latest";
});
const scored = $derived(
  SCORES.some(
    ([s]) => data?.scores?.[s]?.latest != null || data?.explain?.[s]?.peak,
  ),
);
const signals = $derived((!data?.explain && data?.signals) || []);
const signalsShown = $derived(
  allSignals ? signals.length : foldAt(signals.length, 6),
);
const trust = $derived(data?.trust ?? { networks: [], browsers: [] });
const FEWEST_BARS = 30;
const PAGE = "grid";
const SPLIT =
  "@min-[50rem]:grid-cols-[minmax(0,1fr)_18rem] @min-[50rem]:[&>:first-child]:pe-6 @min-[50rem]:[&>:last-child]:border-s @min-[50rem]:[&>:last-child]:ps-6 @5xl:grid-cols-[minmax(0,1fr)_22rem]";
const COLUMN = "flex min-w-0 flex-col";

const startBlock = (action, targets = [{ kind, value: id }], name = title) =>
  openBlock({ siteKey, action, targets, name, onapplied: load });
const investigate = () => {
  networked = true;
  network = { asn: data.network.asn, label: data.network.org };
};
const revoke = async (what, item, name) => {
  if (await forgetOne(siteKey, id, title, what, item, name)) load();
};
</script>

{#snippet facts(children)}
  <ProfileFacts {kind} {id} {data} name={title} {siteKey} range={held} {block} note={reasons?.note} onblock={startBlock} onchange={load} onnetwork={investigate} {children} />
{/snippet}

{#snippet details()}
  <Section title="Details">{@render facts()}</Section>
{/snippet}

{#snippet rules()}
  {#if past?.rows.length}
    <Section title="Rules">
      <EntityList size={past.rows.length}>
        {#each past.rows as r (r.value)}
          <EntityRow wrap primary={ruleLabel(r.value)} hover={["rule", r.value]} unit="events" count={r.events}>
            {#snippet sub()}<span class={ANSWERS[r.outcome]?.[1]}>{ANSWERS[r.outcome]?.[0]}</span>, {ago(r.last)}{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
    </Section>
  {/if}
{/snippet}

{#snippet activity()}
  {#if past || data.activity.series.length}
    {@const pick = (from, to) => drill([...explore, `window:${from}-${to}`])}
    <Section title="Activity">
      {#snippet aside()}{#if past}<RangePicker class="-me-3" value={graphRange} ranges={RANGES} dates onchange={setGraphRange} />{/if}{/snippet}
      {#if lived}<ProfileActivity series={lived} name={title} onpick={pick} />{:else}<ActivityChart series={data.activity.series} range={data.activity.range} label="Attempts, failures and codes passed for {title}" onpick={pick} />{/if}
    </Section>
  {/if}
{/snippet}

{#snippet sessions()}
  <Section title="Sessions">
    {#snippet aside()}<Button size="sm" variant="ghost" class="-me-3 pe-2" onclick={() => drill([...explore, `range:${held}`])}>Open in Events<Icon name="right" size={13} /></Button>{/snippet}
    <ProfileEvents {siteKey} {path} range={held} page={data.events} facets={data.facets} {explore} sessionBy={kind === "user" ? "fp" : "account"} bind:focus={focusEvent} />
  </Section>
{/snippet}

{#snippet actions()}
  <ProfileActions {siteKey} {kind} {id} name={title} {data} {block} explore={[...explore, `range:${held}`]} {decide} {keys} href={top ? null : pageHref(path)} onchange={load} onlist={() => (listing = true)} onnetwork={investigate} {onerased} />
{/snippet}

{@render top?.(title)}

<div class="@container flex min-w-0 flex-col {top ? '' : 'min-h-full'}">
  <div class="sticky z-20 border-b border-border bg-background {top ? 'top-12 before:absolute before:inset-x-0 before:bottom-full before:h-11 before:bg-background md:top-11' : 'top-0'}">
    <div class="mx-auto flex w-full max-w-7xl min-w-0 flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3 md:px-5">
      {@render back?.()}
      <EntityHeader {title} {id} {idLabel} subtitle={kind === "user" ? userDetail(label, id, data?.name ?? seed?.name) : null} href={top ? null : pageHref(path)} avatar={kind === "user" ? (label ?? null) : undefined} avatarSrc={data?.avatar ?? seed?.avatar} icon={{ device: "monitor", ip: "globe", cluster: "affiliate" }[kind]} device={data?.device ?? seed?.device} />
      {#if top && !missing}
        <div class="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1 @xl:gap-1.5">{@render actions()}</div>
      {/if}
    </div>
  </div>

  <div class="mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col gap-4 px-4 pt-1 md:px-5 {top ? 'pb-16' : 'pb-8'}">
    {#if missing}
      {@const [heading, text] = GONE[kind]}
      <Empty {art} title={heading}>
        {text}
        {#snippet action()}{#if kind === "cluster" && range !== "all"}<Button onclick={() => onrange("all")}>Show all time</Button>{:else}<Button href={pageHref(`/keys/${siteKey}/${tab}`)}>Show {all.replace("A", "a")}</Button>{/if}{/snippet}
      </Empty>
    {:else if failed && !data}
      <Empty art="offline" title="Couldn't load {title}">
        {failed}
        {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
      </Empty>
    {:else if data}
      {#if scored}
        <section class="py-4" aria-label="Scores">
          <ScoreStory explain={data.explain} scores={data.scores} kind={kind === "user" ? "user" : "device"} {moment} onopen={(event) => (focusEvent = event)} />
        </section>
      {/if}

      {#if kind === "cluster"}
        {#if ClusterSections}<div class="{PAGE} {SPLIT}"><ClusterSections {data} {details} /></div>{/if}
      {:else}
        <div {@attach top && holdPlace} class="{PAGE} {SPLIT}">
          <div class="{COLUMN}">
          {#if decide}{@render sessions()}{@render activity()}{:else}{@render activity()}{@render sessions()}{/if}
          {#if signals.length}
            <Section title="Signals" count={signals.length}>
              <EntityList size={signals.length} more={signals.length - signalsShown} onmore={() => (allSignals = true)}>
                {#each signals.slice(0, signalsShown) as sig (sig.flag)}
                  <EntityRow wrap primary={sig.name} title="Show events from {id} with {sig.name}" onclick={() => drill([...explore, `flag:${sig.flag}`, `range:${held}`])} meta={[`${compact(sig.users)} ${sig.users === 1 ? "user" : "users"}`, sig.last && ago(sig.last)].filter(Boolean).join(", ")} unit="events" count={sig.events} />
                {/each}
              </EntityList>
            </Section>
          {/if}
            {#if kind === "ip" && devices.length}
              <Section title="Devices" count={data.totals.devices}>
                <ProfileDevices {devices} total={data.totals.devices} {explore} range={held} onchange={load} />
              </Section>
            {:else if ips.length}
              <Section title="IPs" count={data.totals.ips}><ProfileIps {ips} trusted={trust.networks} /></Section>
            {/if}
            {#if kind === "user"}<UserPanels {siteKey} account={id} place={decide ? "review" : "profile"} />{/if}
          </div>
          <Aside label="About this {kind === 'ip' ? 'IP' : kind}">
            {#if kind === "user"}
              <UserTraits profile={data} {facts} />
              {@render rules()}
              {#if devices.length}
                <Section title="Devices" count={data.totals.devices}>
                  <ProfileDevices {devices} total={data.totals.devices} user={{ account: id, name: title, browsers: trust.browsers }} {explore} range={held} onchange={load} />
                </Section>
              {/if}
              {#if trust.networks.length + trust.browsers.length}
                <Section title="Trusted" count={trust.networks.length + trust.browsers.length}>
                  {#snippet aside()}<Button needs="accounts" size="sm" variant="danger-ghost" class="-me-2.5" onclick={async () => (await forgetAll(siteKey, id, title)) && load()}>Revoke all</Button>{/snippet}
                  <EntityList size={1}>
                    {#each trust.networks as n (n.id)}
                      {@const name = `AS${n.asn}, ${countryName(n.country) || "unknown country"}`}
                      <EntityRow primary={name} secondary="Network" meta={n.at ? ago(n.at) : null}>
                        {#snippet end()}<Button needs="accounts" size="sm" variant="ghost" onclick={() => revoke("network", n, name)} aria-label="Revoke {name}">Revoke</Button>{/snippet}
                      </EntityRow>
                    {/each}
                    {#each trust.browsers as b (b.id)}
                      {@const device = devices.find((d) => d.fp === b.fp)}
                      {@const name = b.fp ? pawName(b.fp) : "Unknown browser"}
                      <EntityRow href={b.fp ? pageHref(profilePath("device", b.fp)) : null} primary={name} title={b.fp ? `Device ${b.fp}` : `Browser ${b.id}`} secondary={device ? deviceName(device) : "Browser"} meta={b.at ? ago(b.at) : null}>
                        {#snippet end()}<Button needs="accounts" size="sm" variant="ghost" onclick={() => revoke("browser", b, name)} aria-label="Revoke {name}">Revoke</Button>{/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                </Section>
              {/if}
            {:else}
              {@render details()}
              {@render rules()}
              {#if users.length}
            <Section title="Users" count={data.totals.accounts}>
              <ProfileUsers {users} total={data.totals.accounts} device={kind === "device" ? title : null} {explore} range={held} onchange={load} />
            </Section>
              {/if}
            {/if}
          </Aside>
        </div>
      {/if}
    {/if}
  </div>

  {#if !top && bar && (!missing || decide)}
    <div class="sticky bottom-0 z-20 border-t border-border bg-background" {@attach liftToasts}>
      {@render lead?.()}
      <div class="mx-auto w-full max-w-7xl px-4 py-2.5 md:px-5">{@render actions()}</div>
    </div>
  {/if}
</div>

{#if listing}
  <AccountListDialog kind={LIST_KINDS[kind]} value={id} name={title} onLists={data?.lists ?? []} onclose={() => (listing = false)} onadded={load} />
{/if}
{#if networked}<NetworkDrawer bind:target={network} range={held} />{/if}
