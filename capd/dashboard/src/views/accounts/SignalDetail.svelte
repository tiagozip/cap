<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { SlidingTabs } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import { ACTION_LABELS } from "../rules/rules.js";
import ActionsChart from "./ActionsChart.svelte";
import Avatar from "./Avatar.svelte";
import { openBlock } from "./blocking.svelte.js";
import CustomSignalEditor from "./CustomSignalEditor.svelte";
import { loadCustomSignals } from "./custom-signals.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityHeader from "./entity/EntityHeader.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import InsightCard from "./InsightCard.svelte";
import IpRows from "./IpRows.svelte";
import ProfileEvents from "./ProfileEvents.svelte";
import {
  changeOf,
  deviceName,
  drill,
  RANGES,
  topScore,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import SignalTuning from "./SignalTuning.svelte";

const siteKey = app.key.siteKey;
const name = app.route.id;
const path = `/keys/${siteKey}/signals/${encodeURIComponent(name)}`;
const nf = new Intl.NumberFormat();

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let data = $state(null);
let missing = $state(false);
let failed = $state(null);
let loading = $state(false);
let quality = $state(null);
let editing = $state(null);
let loadSeq = 0;

const load = async () => {
  const asked = ++loadSeq;
  loading = true;
  const r = await api("GET", `${path}${qs({ range })}`);
  if (asked !== loadSeq) return;
  loading = false;
  if (r?.flag) {
    data = r;
    missing = false;
    failed = null;
  } else if (r?.error === "Signal not found") missing = true;
  else failed = r?.error ?? "Couldn't load this signal";
};

$effect(() => {
  range;
  data = null;
  failed = null;
  load();
});

let without = $state(null);
$effect(() => {
  const r = range;
  without = null;
  api("GET", `${path}/backtest${qs({ range: r, off: "true" })}`).then((res) => {
    if (res?.risky && r === range) without = res;
  });
});

$effect(() => {
  api("GET", `/keys/${siteKey}/review/quality`).then((r) => {
    if (r && !r.error) quality = r;
  });
});

const review = $derived(data && quality?.signals?.[data.flag]);
const reviewedN = $derived((review?.fraud ?? 0) + (review?.legit ?? 0));
const custom = $derived(data?.custom ?? null);

const createRule = () => {
  ruleDraft.rule = {
    name: `${data.name} detected`.slice(0, 80),
    enabled: true,
    match: "all",
    action: "challenge",
    conditions: [
      data.kind === "signal"
        ? { field: "account_signal", op: "has", value: data.id }
        : { field: "flag", op: "has", value: data.flag },
    ],
  };
  go(`/keys/${siteKey}/rules`);
};

const blockAll = (entity) =>
  openBlock({
    siteKey,
    action: "block",
    entity,
    filter: {
      $and: [
        { field: "type", op: "eq", value: "account" },
        { field: "flag", op: "eq", value: data.flag },
      ],
    },
    range,
    note: `Fired ${data.name}`,
    onapplied: load,
  });

const editCustom = async () => {
  const [res] = await Promise.all([api("GET", "/lists"), loadCatalog()]);
  if (!Array.isArray(res))
    return toast(res?.error || "Couldn't load lists for this signal", "error");
  editing = res.filter((l) => !l.id.startsWith("blk_"));
};

async function saveCustom(draft) {
  const res = await api(
    "PUT",
    `/keys/${siteKey}/custom-signals/${custom.id}`,
    draft,
  );
  if (!res?.success) return res ?? { error: "Couldn't save this signal" };
  editing = null;
  toast("Signal saved");
  await loadCustomSignals(siteKey);
  load();
  return res;
}

async function removeCustom() {
  const ok = await confirm({
    title: `Delete ${custom.name}?`,
    message:
      "New events stop getting this signal and rules that check it stop matching. Past events keep it.",
    confirmText: "Delete signal",
    danger: true,
  });
  if (!ok) return;
  const res = await api(
    "DELETE",
    `/keys/${siteKey}/custom-signals/${custom.id}`,
  );
  if (!res?.success) return toast(res?.error || "Couldn't delete it", "error");
  toast("Signal deleted");
  await loadCustomSignals(siteKey);
  go(`/keys/${siteKey}/signals`);
}

const rangeLong = $derived(RANGES.find((r) => r.id === range)?.long);
const rangeFilter = $derived(`range:${range}`);
const explore = () => drill([`flag:${data.flag}`, rangeFilter]);
const signalHref = (s) => pageHref(`/keys/${siteKey}/signals/${s.id}`);
const SHOWN = 8;
let whoTab = $state("users");
let whoAll = $state(false);
let relTab = $state("rules");
let relatedAll = $state(false);
$effect(() => {
  relTab;
  relatedAll = false;
});
const scrollTo = (id) =>
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
const jump = (id) => {
  if (id !== "signalEvents") {
    if (!whoTabs.some((t) => t.id === id)) return;
    whoTab = id;
    whoAll = false;
    id = "signalWho";
  }
  scrollTo(id);
};

const fired = $derived(data?.totals.events ?? 0);
const change = $derived(
  data?.totals.previous
    ? changeOf(data.totals.events, data.totals.previous, true)
    : null,
);
const weights = $derived(
  data
    ? [
        ["Takeover", data.weights.takeover],
        ["Abuse", data.weights.abuse],
        ["Bot", data.weights.bot],
      ]
    : [],
);
const effect = $derived.by(() => {
  if (!data) return "";
  const raised = weights.filter(([label, w]) => w && label !== "Bot");
  if (!raised.length && data.weights.bot)
    return `It raises the bot score on top of the widget's own reading. It doesn't change takeover or abuse.`;
  if (!raised.length)
    return data.turnsOn
      ? `It doesn't change a score itself. It turns on ${data.turnsOn.name}, which does.`
      : "It doesn't change a score. Rules can still match on it.";
  const [label, w] = raised.reduce((a, b) => (b[1] > a[1] ? b : a));
  return `On its own it sets ${label.toLowerCase()} to ${w}.`;
});
const stats = $derived.by(() => {
  if (!data) return [];
  const t = data.totals;
  const items = [
    {
      label: "Events",
      value: fired,
      title: change ? `${change.text} on the period before` : undefined,
      onclick: fired ? () => jump("signalEvents") : null,
    },
    {
      label: "Users",
      value: t.users,
      onclick: t.users ? () => jump("users") : null,
    },
    ...(t.devices
      ? [{ label: "Devices", value: t.devices, onclick: () => jump("devices") }]
      : []),
    {
      label: "IPs",
      value: t.ips,
      onclick: t.ips ? () => jump("ips") : null,
    },
    { label: "Denied", value: t.denied ?? 0, tone: "text-destructive" },
    {
      label: "Asked for a code",
      value: t.challenged ?? 0,
      tone: "text-warning-ink",
    },
  ];
  if (without?.accounts)
    items.push({
      label: "Risky only because of it",
      value: without.risky.removed,
      tone: "text-destructive",
      title: `Without it, ${nf.format(without.risky.removed)} of ${nf.format(without.accounts)} accounts would score below ${without.threshold}`,
    });
  if (reviewedN)
    items.push({
      label: "Marked fraud",
      value: `${Math.round((review.fraud / reviewedN) * 100)}%`,
      title: `${nf.format(review.fraud)} fraud and ${nf.format(review.legit)} legit in the last 90 days`,
    });
  return items;
});
const share = (n) => {
  const p = (n / Math.max(fired, 1)) * 100;
  return p >= 1 ? `${Math.round(p)}%` : "<1%";
};
const outcome = (u) =>
  u.blocked
    ? ["Denied", "text-destructive"]
    : u.challenged
      ? ["Asked for a code", "text-warning-ink"]
      : u.failed
        ? [`${compact(u.failed)} failed`, "text-destructive"]
        : ["Allowed", "text-muted-foreground"];
const matchedText = (p) =>
  [
    p.denied && `${compact(p.denied)} denied`,
    p.challenged && `${compact(p.challenged)} asked for a code`,
  ]
    .filter(Boolean)
    .join(", ") || null;
const ringsVary = (list) => {
  const tops = list.map((x) => topScore(x.scores)[1] ?? 0);
  return tops.length > 1 && Math.max(...tops) - Math.min(...tops) >= 10;
};
const whoTabs = $derived(
  data
    ? [
        { id: "users", text: "Users", count: data.totals.users },
        { id: "devices", text: "Devices", count: data.totals.devices },
        { id: "ips", text: "IPs", count: data.totals.ips },
        { id: "countries", text: "Countries", count: data.countries.length },
        { id: "networks", text: "Networks", count: data.networks.length },
      ].filter((t) => t.id === "users" || t.count)
    : [],
);
const whoLists = $derived(
  data
    ? {
        users: data.users,
        devices: data.devices,
        ips: data.ips,
        countries: data.countries,
        networks: data.networks,
      }
    : {},
);
const whoLoaded = $derived(whoLists[whoTab]?.length ?? 0);
const whoTotal = $derived(
  Math.max(whoTabs.find((t) => t.id === whoTab)?.count ?? 0, whoLoaded),
);
const whoFolds = $derived(whoLoaded > SHOWN + 2);
const whoRows = $derived(
  whoAll || !whoFolds
    ? (whoLists[whoTab] ?? [])
    : (whoLists[whoTab] ?? []).slice(0, SHOWN),
);
const relTabs = $derived(
  data
    ? [
        [
          "rules",
          "Rules",
          data.policies.using.length + data.policies.matched.length,
        ],
        ["together", "Seen with", data.together.length],
        ["turnedOnBy", "Turned on by", data.turnedOnBy.length],
        ["eventTypes", "Event types", data.eventTypes.length],
      ]
        .filter(([id, , n]) => n || id === "rules")
        .map(([id, text, count]) => ({ id, text, count }))
    : [],
);
const relShown = $derived(
  relTabs.some((t) => t.id === relTab) ? relTab : relTabs[0]?.id,
);
const userRings = $derived(ringsVary(data?.users ?? []));
const userOutcomes = $derived(
  new Set((whoTab === "users" ? whoRows : []).map((u) => outcome(u)[0])).size >
    1,
);
const deviceRings = $derived(ringsVary(data?.devices ?? []));
</script>

<PageHeader title={data?.name ?? "Signal"} back={{ href: pageHref(`/keys/${siteKey}/signals`), label: "All signals" }}>
  {#snippet meta()}
    {#if data?.override?.off || custom?.enabled === false}<span class="text-muted-foreground max-sm:hidden" role="status">Turned off</span>{/if}
  {/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
    {#if data}
      <Menu width="w-64">
        {#snippet trigger(props)}
          <Button {...props} size="md" class="pe-3 max-sm:px-2 @max-2xl/header:px-2" aria-label="Actions"><span class="max-sm:hidden @max-2xl/header:hidden">Actions</span><Icon name="down" size={14} class="text-muted-foreground max-sm:hidden @max-2xl/header:hidden" /><Icon name="more" size={16} class="hidden max-sm:block @max-2xl/header:block" /></Button>
        {/snippet}
        <MenuItem icon="plus" onselect={createRule}>Create a rule</MenuItem>
        <MenuItem icon="events" disabled={!fired} onselect={explore}>Open in Explore</MenuItem>
        {#if custom}
          <MenuSeparator />
          <MenuItem icon="edit" onselect={editCustom}>Edit signal</MenuItem>
          <MenuItem icon="trash" danger onselect={removeCustom}>Delete signal</MenuItem>
        {/if}
        <MenuSeparator />
        <MenuLabel>Block everyone it fired on</MenuLabel>
        <MenuItem disabled={!fired} onselect={() => blockAll("user")}>Block users</MenuItem>
        <MenuItem disabled={!fired} onselect={() => blockAll("device")}>Block devices</MenuItem>
        <MenuItem disabled={!fired} onselect={() => blockAll("ip")}>Block IPs</MenuItem>
      </Menu>
    {/if}
  {/snippet}
</PageHeader>

{#snippet tabLabel(tab)}{tab.text}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{compact(tab.count)}</span>{/snippet}

{#snippet tabStrip(list, set, value)}
  <SlidingTabs label="List" tabs={list.map((t) => ({ ...t, label: tabLabel }))} flat {value} onChange={set} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center max-w-[calc(100%+0.5rem)] gap-x-1 overflow-x-auto [scrollbar-width:none]" />
{/snippet}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if missing}
    <Empty art="signals" title="Cap doesn't have this signal">
      "{name}" isn't a signal or account reason Cap knows about.
      {#snippet action()}<Button href={pageHref(`/keys/${siteKey}/signals`)}>Show all signals</Button>{/snippet}
    </Empty>
  {:else if failed && !data}
    <Empty art="offline" title="Couldn't load this signal">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex flex-col gap-4 transition-opacity duration-200 {loading && data ? 'opacity-60' : ''}">
      {#if data}
        <div class="[&_.text-xl]:whitespace-normal [&_.text-xl]:wrap-anywhere [&_.text-xl]:overflow-visible">
        <EntityHeader title={data.name} id={data.id} idLabel="Signal ID" icon="activity" rings={[["ato", "Avg takeover"], ["abuse", "Avg abuse"], ["bot", "Avg bot"]]} scores={fired ? data.average : {}} reasons={{ ato: "Average takeover score on events with it", abuse: "Average abuse score on events with it", bot: "Average bot score on events with it" }}>
          {#snippet meta()}
            <p class="max-w-2xl text-[13px] text-pretty text-muted-foreground">{data.description ?? "Cap doesn't have a description for this signal."}</p>
            {#if data.turnsOn}
              <p class="text-[13px] text-muted-foreground">Turns on <a href={signalHref(data.turnsOn)} class="text-foreground underline decoration-border underline-offset-4 outline-none focus-visible:decoration-foreground [@media(hover:hover)]:hover:decoration-foreground">{data.turnsOn.name}</a></p>
            {/if}
          {/snippet}
        </EntityHeader>
        </div>
        <StatStrip items={stats} />
      {:else}
        <div class="h-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
      {/if}
    </header>

    {#if data}
      <div class="grid items-start gap-4 transition-opacity duration-200 xl:grid-cols-[minmax(0,1fr)_22rem] {loading ? 'opacity-60' : ''}">
        <div class="flex min-w-0 flex-col gap-4">
          <InsightCard title="Trend">
            {#if fired}
              <ActionsChart series={data.series} range={data.range} height={132} onpick={(from, to) => drill([`flag:${data.flag}`, `window:${from}-${to}`])} />
            {:else}
              <Empty art="signals" title="Not seen in {rangeLong}">
                Account events show up here once this signal fires.
                {#snippet action()}{#if range !== "90d"}<Button size="sm" onclick={() => (range = "90d")}>Show the past 90 days</Button>{/if}{/snippet}
              </Empty>
            {/if}
          </InsightCard>

          {#if fired}
            <InsightCard id="signalWho" title={whoTabs.find((t) => t.id === whoTab)?.text}>
              {#snippet tabs()}{@render tabStrip(whoTabs, (v) => { whoTab = v; whoAll = false; }, whoTab)}{/snippet}
              <div class="-my-1.5 flex min-w-0 flex-col">
                {#if whoTab === "users"}
                  <EntityList size={whoRows.length} empty="These events didn't name a user.">
                    {#each whoRows as u (u.account)}
                      {@const [word, tone] = outcome(u)}
                      <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account)} title="{userName(u.label, u.account)}, {u.account}" scores={userRings ? u.scores : null}>
                        {#snippet lead()}<Avatar text={u.label} account={u.account} />{/snippet}
                        {#snippet end()}
                          {#if userOutcomes}<span class="w-28 shrink-0 text-end text-xs whitespace-nowrap max-sm:w-auto {tone}">{word}</span>{/if}
                          <span class="w-14 shrink-0 text-end text-xs text-muted-foreground tabular-nums max-sm:hidden" title={new Date(u.last).toLocaleString()}>{ago(u.last)}</span>
                          <span class="w-20 shrink-0 text-end text-xs text-muted-foreground tabular-nums">{nf.format(u.n)} {u.n === 1 ? "event" : "events"}</span>
                        {/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else if whoTab === "devices"}
                  <EntityList size={whoRows.length} empty="These events didn't carry a pawprint.">
                    {#each whoRows as d (d.fp)}
                      <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Pawprint {d.fp}, {deviceName(d)}" secondary="{compact(d.users)} {d.users === 1 ? 'user' : 'users'}, {ago(d.last)}" meta="{nf.format(d.n)} {d.n === 1 ? 'event' : 'events'}" scores={deviceRings ? d.scores : null}>
                        {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else if whoTab === "ips"}
                  <IpRows ips={whoRows} />
                {:else if whoTab === "countries"}
                  <EntityList size={whoRows.length} empty="These events didn't carry a location.">
                    {#each whoRows as c (c.v)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `country:${c.v}`, rangeFilter])} primary={countryName(c.v) || c.v} secondary="{compact(c.users)} {c.users === 1 ? 'user' : 'users'}" meta="{compact(c.n)} events">
                        {#snippet lead()}
                          <span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(c.v)}<img src={flagUrl(c.v)} alt="" width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>
                        {/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else}
                  <EntityList size={whoRows.length} empty="These events didn't carry a network.">
                    {#each whoRows as n (n.asn)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `asn:${n.asn}`, rangeFilter])} primary={n.org ?? `AS${n.asn}`} secondary={[n.org && `AS${n.asn}`, n.country && (countryName(n.country) || n.country), `${compact(n.users)} ${n.users === 1 ? "user" : "users"}`].filter(Boolean).join(", ")} meta="{compact(n.n)} events" />
                    {/each}
                  </EntityList>
                {/if}
                {#if whoFolds || whoTotal > whoLoaded}
                  <div class="mt-1 mb-1.5 -ms-2 flex flex-wrap items-center gap-1">
                    {#if whoFolds}
                      <Button size="sm" variant="ghost" onclick={() => (whoAll = !whoAll)}>{whoAll ? "Show fewer" : `Show ${nf.format(whoLoaded - SHOWN)} more`}</Button>
                    {/if}
                    {#if whoTotal > whoLoaded}
                      <Button size="sm" variant="ghost" class="pe-2" onclick={explore}>See all {nf.format(whoTotal)} in Explore<Icon name="right" size={13} /></Button>
                    {/if}
                  </div>
                {/if}
              </div>
            </InsightCard>
          {/if}
        </div>

        <aside class="grid min-w-0 items-start gap-4 min-[1000px]:grid-cols-2 min-[1000px]:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-1 xl:[&>*:last-child:nth-child(odd)]:col-span-1" aria-label="Weights, rules and related signals">
          <InsightCard title="Score weights">
            {#if data.tunable}
              {#key data.override}
                <SignalTuning {siteKey} signal={data} {range} {rangeLong} onsaved={load} />
              {/key}
            {:else if custom}
              <StatStrip items={[{ label: "Takeover", value: data.weights.takeover ?? 0 }, { label: "Abuse", value: data.weights.abuse ?? 0 }]} />
              {#if custom.enabled === false}<p class="text-xs text-muted-foreground">Turned off</p>{/if}
              <Button size="sm" class="self-start" onclick={editCustom}>Edit weights</Button>
            {:else}
              <p class="text-[13px] text-pretty text-muted-foreground">{effect}</p>
            {/if}
            {#if data.weights.bot && !data.tunable}
              <div class="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-[13px]" title="Raises the bot score on top of the widget's own reading">
                <span>Bot</span>
                <span class="font-medium tabular-nums">+{data.weights.bot}</span>
              </div>
            {/if}
          </InsightCard>

          <InsightCard title={relTabs.find((t) => t.id === relShown)?.text} class="[&_li_a]:whitespace-normal [&_li_a]:overflow-visible [&_li_button]:whitespace-normal [&_li_button]:overflow-visible">
              {#snippet tabs()}{@render tabStrip(relTabs, (v) => (relTab = v), relShown)}{/snippet}
              <div class="-my-1.5 flex min-w-0 flex-col">
                {#if relShown === "rules"}
                  <h3 class="pt-1.5 text-xs text-muted-foreground">Rules that check it</h3>
                  {#if data.policies.using.length}
                    <EntityList size={data.policies.using.length}>
                      {#each data.policies.using as p (p.id)}
                        <EntityRow href={pageHref(`/keys/${siteKey}/rules`)} primary={p.name} title={p.name} secondary="{ACTION_LABELS[p.action] ?? p.action}{p.enabled ? '' : ', turned off'}" meta={p.events ? `matched ${compact(p.events)}` : "no matches"} />
                      {/each}
                    </EntityList>
                    <Button size="sm" class="mt-2 self-start sm:hidden" onclick={createRule}>Create a rule</Button>
                  {:else}
                    <div class="flex min-h-11 items-center justify-between gap-3">
                      <p class="text-[13px] text-faint-foreground">None</p>
                      <Button size="sm" onclick={createRule}>Create a rule</Button>
                    </div>
                  {/if}
                  {#if data.policies.matched.length}
                    <h3 class="border-t border-border pt-3 text-xs text-muted-foreground">Rules that matched with it</h3>
                    <EntityList size={data.policies.matched.length}>
                      {#each data.policies.matched as p (p.id)}
                        <EntityRow onclick={() => drill([`flag:${data.flag}`, `rule:${p.id}`, rangeFilter])} primary={p.removed ? `${p.name}, removed` : p.name} title={p.name} secondary={matchedText(p)} meta="{share(p.n)} of events" />
                      {/each}
                    </EntityList>
                  {/if}
                {:else if relShown === "together"}
                  <EntityList size={data.together.length} more={relatedAll ? 0 : data.together.length - SHOWN} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.together : data.together.slice(0, SHOWN)) as s (s.flag)}
                      <EntityRow href={signalHref(s)} primary={s.name} title="{nf.format(s.events)} of {nf.format(fired)} events also had {s.name}" meta="{share(s.events)} of events" />
                    {/each}
                  </EntityList>
                {:else if relShown === "turnedOnBy"}
                  <EntityList size={data.turnedOnBy.length} more={relatedAll ? 0 : data.turnedOnBy.length - SHOWN} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.turnedOnBy : data.turnedOnBy.slice(0, SHOWN)) as s (s.flag)}
                      <EntityRow href={signalHref(s)} primary={s.name} title={s.description ? `${s.name}: ${s.description}` : s.name} meta="{compact(s.events)} events" />
                    {/each}
                  </EntityList>
                {:else}
                  <EntityList size={data.eventTypes.length} more={relatedAll ? 0 : data.eventTypes.length - SHOWN} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.eventTypes : data.eventTypes.slice(0, SHOWN)) as t (t.event)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `action:${t.event}`, rangeFilter])} primary={t.name} meta="{compact(t.n)} events" />
                    {/each}
                  </EntityList>
                {/if}
              </div>
            </InsightCard>
        </aside>
      </div>

      {#if editing}
        <CustomSignalEditor signal={custom} lists={editing} known={[]} onsave={saveCustom} onclose={() => (editing = null)} />
      {/if}

      {#if fired}
        <InsightCard id="signalEvents" title="All events" count={fired}>
          {#snippet aside()}
            <Button size="sm" variant="ghost" class="-me-2 pe-2" onclick={explore}>Open in Explore<Icon name="right" size={13} /></Button>
          {/snippet}
          <ProfileEvents {siteKey} {path} {range} page={data.events} />
        </InsightCard>
      {/if}
    {/if}
  {/if}
</div>
