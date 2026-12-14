<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { SlidingTabs } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import Avatar from "./Avatar.svelte";
import BarChart from "./BarChart.svelte";
import { blockSummary, openBlock } from "./blocking.svelte.js";
import ClusterMatrix from "./ClusterMatrix.svelte";
import { clusterName, clusterTargets, targetSummary } from "./clusters.js";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityHeader from "./entity/EntityHeader.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import InsightCard from "./InsightCard.svelte";
import {
  deviceName,
  fillBins,
  fullDate,
  RANGES,
  scoreWord,
  topScore,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";

const KINDS = {
  datacenter: "Datacenter",
  vpn: "VPN",
  tor: "Tor",
  proxy: "Proxy",
};
const PARTS = [
  ["signups", "Signups", "var(--violet)"],
  ["logins", "Successful logins", "var(--chart-3)"],
  ["failed", "Failed logins", "var(--destructive)"],
];
const nf = new Intl.NumberFormat();
const siteKey = app.key.siteKey;
const id = app.route.id;

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let data = $state(null);
let missing = $state(false);
let failed = $state(null);
let loading = $state(false);
let request = 0;

const load = async () => {
  const current = ++request;
  loading = true;
  const r = await api(
    "GET",
    `/keys/${siteKey}/clusters/${encodeURIComponent(id)}${qs({ range })}`,
  );
  if (current !== request) return;
  loading = false;
  if (r?.id) {
    data = r;
    missing = false;
    failed = null;
  } else if (r?.error === "Cluster not found") missing = true;
  else failed = r?.error ?? "Couldn't load this cluster";
};

$effect(() => {
  range;
  load();
});

const long = $derived(RANGES.find((r) => r.id === range)?.long);
const startBlock = (action) =>
  openBlock({
    siteKey,
    action,
    targets: clusterTargets(data),
    name: "this cluster",
    summary: targetSummary(data),
    onapplied: load,
  });

const stats = $derived.by(() => {
  if (!data) return [];
  return [
    { label: "Accounts", value: data.size },
    {
      label: "Risky",
      value: data.risky,
      tone: "text-destructive",
      title: "Accounts with a peak score of 70 or more",
    },
    {
      label: "New",
      value: data.fresh,
      title: "Accounts first seen in this range",
    },

    ...(data.infra
      ? [
          {
            label: "Flagged IPs",
            value: data.infra,
            tone: "text-warning-ink",
            title: "Datacenter, VPN, Tor or proxy IPs",
          },
        ]
      : []),
    ...(data.burst >= 3
      ? [
          {
            label: "Signup burst",
            value: data.burst,
            title: "Signups within one hour",
          },
        ]
      : []),
    {
      label: "First seen",
      value: data.formed ? ago(data.formed) : null,
      title: data.formed ? fullDate(data.formed) : undefined,
    },
    { label: "Last active", value: data.last ? ago(data.last) : null },
  ];
});
const SHOWN = 8;
let showAll = $state(false);
let listTab = $state("accounts");
const listTabs = $derived(
  data
    ? [
        { id: "accounts", text: "Accounts", count: data.size },
        { id: "devices", text: "Devices", count: data.nodes.devices.length },
        { id: "ips", text: "IPs", count: data.nodes.ips.length },
        { id: "emails", text: "Emails", count: data.nodes.emails.length },
      ].filter((t) => t.id === "accounts" || t.count)
    : [],
);
const listShown = $derived(
  listTabs.some((t) => t.id === listTab) ? listTab : "accounts",
);
const userRings = $derived.by(() => {
  const tops = (data?.nodes.users ?? []).map((u) => topScore(u.scores)[1] ?? 0);
  return tops.length > 1 && Math.max(...tops) - Math.min(...tops) >= 10;
});
const ranked = $derived(
  data
    ? data.nodes.users.toSorted(
        (a, b) =>
          (b.peak ?? 0) - (a.peak ?? 0) || (b.last ?? 0) - (a.last ?? 0),
      )
    : [],
);
const listAll = $derived(
  !data
    ? []
    : listShown === "accounts"
      ? ranked
      : listShown === "devices"
        ? data.nodes.devices
        : listShown === "ips"
          ? data.nodes.ips
          : data.nodes.emails,
);
const listRows = $derived(showAll ? listAll : listAll.slice(0, SHOWN));
const bins = $derived(
  data
    ? fillBins(
        data.timeline,
        data.range,
        PARTS.map(([k]) => k),
      )
    : [],
);
</script>

{#snippet tabLabel(tab)}{tab.text}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{nf.format(tab.count)}</span>{/snippet}

{#snippet blockMark(b)}
  {#if b}
    <span class="flex shrink-0 items-center {b.action === 'challenge' ? 'text-warning-ink' : 'text-destructive'}" title={blockSummary(b)}>
      <Icon name={b.action === "challenge" ? "shield" : "ban"} size={13} />
      <span class="sr-only">{blockSummary(b)}</span>
    </span>
  {/if}
{/snippet}

<PageHeader title="Cluster" back={{ href: pageHref(`/keys/${siteKey}/clusters`), label: "All clusters" }}>
  {#snippet meta()}
    {#if data?.ring && !missing}
      <span class="hidden items-center gap-1.5 whitespace-nowrap text-destructive lg:flex"><Icon name="alert" size={14} />Likely ring</span>
    {/if}
  {/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
    <Menu width="w-48">
      {#snippet trigger(props)}
        <Button {...props} size="md" class="pe-2.5 max-sm:px-2 @max-2xl/header:px-2" aria-label="Actions" disabled={!data || missing || !!failed || loading}>
          <span class="max-sm:hidden @max-2xl/header:hidden">Actions</span> <Icon name="down" size={14} class="text-muted-foreground max-sm:hidden @max-2xl/header:hidden" />
          <Icon name="more" size={16} class="hidden max-sm:block @max-2xl/header:block" />
        </Button>
      {/snippet}
      <MenuItem icon="shield" onselect={() => startBlock("challenge")}>Ask for a code</MenuItem>
      <MenuItem icon="ban" danger onselect={() => startBlock("block")}>Block cluster</MenuItem>
    </Menu>
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if missing}
    <Empty art="people" title="Cluster not found in {long}">
      This cluster may no longer have shared devices, IPs or email links in this range.
      {#snippet action()}{#if range !== "90d"}<Button onclick={() => (range = "90d")}>Show the past 90 days</Button>{:else}<Button href={pageHref(`/keys/${siteKey}/clusters`)}>Show all clusters</Button>{/if}{/snippet}
    </Empty>
  {:else if failed}
    <Empty art="offline" title="Couldn't load this cluster">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex flex-col gap-4 motion-safe:transition-opacity motion-safe:duration-200 {loading && data ? 'opacity-60' : ''}">
      {#if data}
        <EntityHeader title={clusterName(data)} id={data.id} idLabel="Cluster ID" icon="affiliate" rings={[["score", "Risk"]]} scores={{ score: data.score }}>
          {#snippet meta()}
            <p class="text-[13px] {data.ring ? 'text-destructive lg:hidden' : 'text-muted-foreground'}">{data.ring ? "Likely ring" : data.score == null ? "No score yet" : `${scoreWord(data.score)} risk`}</p>
          {/snippet}
        </EntityHeader>
        <StatStrip items={stats} />
      {:else}
        <div class="h-28 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
      {/if}
    </header>

    {#if data}
      <div class="grid items-start gap-4 motion-safe:transition-opacity motion-safe:duration-200 xl:grid-cols-[minmax(0,1fr)_22rem] {loading ? 'opacity-60' : ''}">
        <div class="flex min-w-0 flex-col gap-4">
          <InsightCard title="What links them">
            <ClusterMatrix cluster={data} {siteKey} />
          </InsightCard>
          <InsightCard title="Signups and logins">
            <BarChart {bins} bucket={data.range.bucket} parts={PARTS} stacked={false} height={120} label="Signups, successful logins and failed logins by the accounts in this cluster" />
          </InsightCard>
        </div>

        <InsightCard title={listTabs.find((t) => t.id === listShown)?.text}>
          {#snippet tabs()}
            <SlidingTabs label="List" tabs={listTabs.map((t) => ({ ...t, label: tabLabel }))} flat value={listShown} onChange={(v) => { listTab = v; showAll = false; }} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center flex-wrap" />
          {/snippet}
          <div class="-my-1.5 flex min-w-0 flex-col [&_li>span>a]:min-h-6 [&_li>span>a]:leading-6">
            {#if listShown === "accounts"}
              <EntityList size={listRows.length}>
                {#each listRows as u (u.account)}
                  <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account)} title="{userName(u.label, u.account)}, {u.account}" secondary={[u.signup ? `Signed up ${ago(u.signup)}` : u.new ? `New, first seen ${ago(u.first)}` : `Seen ${ago(u.last)}`, u.events && `${nf.format(u.events)} ${u.events === 1 ? "event" : "events"}`].filter(Boolean).join(", ")} scores={userRings ? u.scores : null}>
                    {#snippet lead()}<Avatar text={u.label} account={u.account} />{/snippet}
                    {#snippet end()}{@render blockMark(u.block)}{/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            {:else if listShown === "devices"}
              <EntityList size={listRows.length} empty="No device ties these accounts together.">
                {#each listRows as d (d.fp)}
                  <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Pawprint {d.fp}, {deviceName(d)}" secondary={d.last ? ago(d.last) : ""} meta="{nf.format(d.accounts)} {d.accounts === 1 ? 'account' : 'accounts'}">
                    {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                    {#snippet end()}{@render blockMark(d.block)}{/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            {:else if listShown === "ips"}
              <EntityList size={listRows.length} empty="No IP ties these accounts together within a few hours.">
                {#each listRows as i (i.ip)}
                  {@const kinds = [...new Set([...i.kinds, ...(i.hosting && !i.kinds.length ? ["datacenter"] : [])])].map((k) => KINDS[k])}
                  <EntityRow href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(i.ip)}`)} primary={i.ip} meta="{nf.format(i.accounts)} {i.accounts === 1 ? 'account' : 'accounts'}">
                    {#snippet sub()}{[i.org || (i.asn ? `AS${i.asn}` : null), i.country ? countryName(i.country) || i.country : null].filter(Boolean).join(", ")}{#if kinds.length}, <span class="text-warning-ink">{kinds.join(", ")}</span>{/if}{/snippet}
                    {#snippet end()}{@render blockMark(i.block)}{/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            {:else}
              <EntityList size={listRows.length}>
                {#each listRows as e (`${e.kind}:${e.value}`)}
                  <EntityRow primary={e.value} title={e.value} secondary={e.kind === "pattern" ? "Same pattern, signed up together" : "Aliases of one mailbox"} meta="{nf.format(e.accounts)} {e.accounts === 1 ? 'account' : 'accounts'}" />
                {/each}
              </EntityList>
            {/if}
            {#if listAll.length > SHOWN}
              <Button size="sm" variant="ghost" class="mt-1 mb-1.5 -ms-2 self-start" onclick={() => (showAll = !showAll)}>{showAll ? "Show fewer" : `Show ${nf.format(listAll.length - SHOWN)} more`}</Button>
            {/if}
          </div>
        </InsightCard>
      </div>
    {/if}
  {/if}
</div>
