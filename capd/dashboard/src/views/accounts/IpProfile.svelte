<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { api, qs } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import ActivityChart from "./ActivityChart.svelte";
import Avatar from "./Avatar.svelte";
import BlockActions from "./BlockActions.svelte";
import BlockStatus from "./BlockStatus.svelte";
import { blockOf, isKeyList, openBlock } from "./blocking.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import ListMembership from "./ListMembership.svelte";
import NetworkDrawer from "./NetworkDrawer.svelte";
import ProfileEvents from "./ProfileEvents.svelte";
import ProfileSummary from "./ProfileSummary.svelte";
import { deviceName, drill, openUser, RANGES, userName } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import ScoreStory from "./ScoreStory.svelte";
import Section from "./Section.svelte";

const OUTCOMES = {
  denied: ["Denied", "text-destructive"],
  challenged: ["Asked for a code", "text-warning-ink"],
  failed: ["Failed", "text-destructive"],
  succeeded: ["Logged in", "text-muted-foreground"],
  checked: ["Checked", "text-muted-foreground"],
};

const siteKey = app.key.siteKey;
const ip = app.route.id;
const path = `/keys/${siteKey}/ips/${encodeURIComponent(ip)}`;

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let data = $state(null);
let missing = $state(false);
let failed = $state(null);
let loading = $state(false);
let investigating = $state(null);
let listing = $state(false);
let focusEvent = $state(null);
let rules = $state({});
let suggested = $state([]);

const load = async () => {
  loading = true;
  const r = await api("GET", `${path}${qs({ range })}`);
  loading = false;
  if (r?.ip) {
    data = r;
    missing = false;
  } else if (r?.error === "IP not found") missing = true;
  else failed = r?.error ?? "Couldn't load this IP";
};

$effect(() => {
  range;
  load();
});

const rangeFilter = $derived(`range:${range}`);
const rangeLong = $derived(RANGES.find((r) => r.id === range)?.long);
const block = $derived(data ? blockOf(siteKey, data) : null);
const picks = $derived(block ? [] : suggested.filter((x) => x.menu));
const blockTarget = { kind: "ip", value: ip };
const startBlock = (action, targets = [blockTarget], name = ip) =>
  openBlock({
    siteKey,
    action,
    targets,
    name,
    onapplied: load,
  });
const why = (id) => jump(`why-${id}`);
const jump = (id) =>
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });

const network = $derived(data?.network);
const org = $derived(
  network?.org || (network?.asn ? `AS${network.asn}` : "an unknown network"),
);
const place = $derived(
  network?.country
    ? [network.city, countryName(network.country) || network.country]
        .filter(Boolean)
        .join(", ")
    : null,
);
let allUsers = $state(false);
let allSignals = $state(false);
</script>

<PageHeader title={ip} back={{ href: pageHref(`/keys/${siteKey}/ips`), label: "All IPs" }}>
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
    <Menu width="w-64">
      {#snippet trigger(props)}
        <Button {...props} size="md" class="pe-3 max-sm:px-2 @max-2xl/header:px-2" aria-label="Actions" disabled={!data}>
          <span class="max-sm:hidden @max-2xl/header:hidden">Actions</span>
          <Icon name="down" size={14} class="text-muted-foreground max-sm:hidden @max-2xl/header:hidden" />
          <Icon name="more" size={16} class="hidden max-sm:block @max-2xl/header:block" />
        </Button>
      {/snippet}
      {#each picks as s (s.menu)}
        <MenuItem icon={s.danger ? "ban" : "shield"} danger={s.danger} hint={s.hint} onselect={s.run}>{s.menu}</MenuItem>
      {/each}
      {#if picks.length}<MenuSeparator />{/if}
      <BlockActions {siteKey} {block} target={blockTarget} name={ip} onchange={load} />
      <MenuSeparator />
      <MenuItem icon="list" onselect={() => (listing = true)}>Add to list</MenuItem>
      {#if network?.asn}<MenuItem icon="globe" onselect={() => (investigating = { asn: network.asn, label: network.org })}>Investigate AS{network.asn}</MenuItem>{/if}
      <MenuItem icon="events" onselect={() => drill([`ip:${ip}`, rangeFilter])}>Open in Explore</MenuItem>
    </Menu>
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if missing}
    <Empty art="location" title="No events from this IP">
      Cap hasn't seen it in {rangeLong}.
      {#snippet action()}<Button onclick={() => (range = "90d")}>Show the past 90 days</Button>{/snippet}
    </Empty>
  {:else if failed && !data}
    <Empty art="offline" title="Couldn't load this IP">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex flex-col gap-3 transition-opacity duration-200 {loading && data ? 'opacity-60' : ''}">
      {#if data}
        <ProfileSummary bind:suggested kind="ip" {data} name={ip} icon="globe" copy={ip} {siteKey} {range} {rangeLong} {block} onblock={startBlock} onjump={(id) => (data.explain ? why(id) : jump("ipSignals"))}>
          {#snippet meta()}
            <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              {#if network.asn}
                <button type="button" class="flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline" title="Open AS{network.asn}" onclick={() => (investigating = { asn: network.asn, label: network.org })}><Icon name="server" size={14} class="shrink-0" /><span class="truncate">{org === `AS${network.asn}` ? org : `${org}, AS${network.asn}`}</span></button>
              {/if}
              {#if place}
                <span class="flex min-w-0 items-center gap-1.5">
                  {#if flagUrl(network.country)}<img src={flagUrl(network.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px]" />{/if}
                  <span class="truncate">{place}</span>
                </span>
              {/if}
            </span>
            <ListMembership lists={data.lists.filter((l) => !isKeyList(siteKey, l.id))} kind="ip" value={ip} name={ip} bind:adding={listing} onchange={load} />
          {/snippet}
          {#snippet status()}
            <BlockStatus {block} />
          {/snippet}
        </ProfileSummary>

      {:else}
        <div class="h-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
      {/if}
    </header>

    {#if data}
      <Section id="ipEvents" title="Sessions">
        {#snippet aside()}
          <Button size="sm" variant="ghost" class="pe-2" onclick={() => drill([`ip:${ip}`, rangeFilter])}>Open in Explore<Icon name="right" size={13} /></Button>
        {/snippet}
        <ProfileEvents {siteKey} {path} {range} page={data.events} explore={[`ip:${ip}`]} sessionBy="account" bind:focus={focusEvent} bind:rules />
      </Section>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="flex min-w-0 flex-col gap-4 transition-opacity duration-200 {loading ? 'opacity-60' : ''}">
          {#if data.explain}
            <Section id="ipWhy" title="Why these scores">
              <ScoreStory explain={data.explain} scores={data.scores} kind="device" {rules} {rangeLong} onopen={(id) => (focusEvent = id)} />
            </Section>
          {/if}

          <div class="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Activity">
            <ActivityChart series={data.activity.series} range={data.activity.range} label="Attempts, failures and codes passed from this IP" onpick={(from, to) => drill([`ip:${ip}`, `window:${from}-${to}`])} />
          </Section>

          <Section id="ipSignals" title="Signals" count={data.signals.length}>
            <EntityList size={data.signals.length} more={allSignals ? 0 : data.signals.length - 6} onmore={() => (allSignals = true)} empty="No signals fired on this IP in {rangeLong}.">
              {#each allSignals ? data.signals : data.signals.slice(0, 6) as sig (sig.flag)}
                <EntityRow wrap primary={sig.name} title="Show events from {ip} with {sig.name}" onclick={() => drill([`ip:${ip}`, `flag:${sig.flag}`, rangeFilter])} meta={[`${compact(sig.users)} ${sig.users === 1 ? "user" : "users"}`, sig.last && ago(sig.last)].filter(Boolean).join(", ")} unit="events" count={sig.events} />
              {/each}
            </EntityList>
          </Section>
          </div>

          {#if data.totals.devices}
          <Section id="ipDevices" title="Devices" count={data.totals.devices}>
            <EntityList size={data.devices.length} empty="No devices in this range. Devices show up once the widget runs on the login page.">
              {#each data.devices as d (d.fp)}
                {@const lists = d.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
                <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Pawprint {d.fp}, {deviceName(d)}" secondary={[d.failed && `${compact(d.failed)} failed`, lists && `on ${lists}`, "score on this IP"].filter(Boolean).join(", ")} meta={ago(d.last)} unit="events" count={d.n} scores={d.scores}>
                  {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          </Section>
          {/if}
        </div>

        <aside class="flex min-w-0 flex-col gap-4" aria-label="Users on this IP">
          <Section id="ipUsers" title="Users on this IP" count={data.accounts.length}>
            <EntityList size={data.accounts.length} more={allUsers ? 0 : data.accounts.length - 12} onmore={() => (allUsers = true)} empty="No account events from this IP in {rangeLong}. It has only solved challenges so far.">
              {#each allUsers ? data.accounts : data.accounts.slice(0, 12) as a (a.account)}
                {@const [word, tone] = OUTCOMES[a.outcome] ?? OUTCOMES.checked}
                {@const lists = a.lists.filter((l) => !isKeyList(siteKey, l.id)).map((l) => l.name).join(", ")}
                <EntityRow href={pageHref(`/keys/${siteKey}/users/${a.account}`)} primary={userName(a.label, a.account, a.name)} title="{userName(a.label, a.account, a.name)}, {a.account}" scores={a.scores}>
                  {#snippet lead()}<Avatar text={a.label} account={a.account} src={a.avatar} />{/snippet}
                  {#snippet sub()}<span class={tone}>{word}</span>, {ago(a.last)}{#if a.trusted}, trusts this network{/if}{#if lists}, on {lists}{/if}{/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          </Section>
        </aside>
      </div>

    {/if}
  {/if}
</div>

<NetworkDrawer bind:target={investigating} {range} onaccount={openUser} />
