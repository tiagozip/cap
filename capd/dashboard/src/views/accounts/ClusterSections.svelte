<script>
import { pawName } from "../../../../src/policy/pawname.js";
import Icon from "../../components/Icon.svelte";
import { SlidingTabs } from "../../components/ui/index.js";
import { ago } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { nf } from "../../lib/locale.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import Aside from "./Aside.svelte";
import Avatar from "./Avatar.svelte";
import BarChart from "./BarChart.svelte";
import { blockSummary } from "./blocking.svelte.js";
import ClusterMatrix from "./ClusterMatrix.svelte";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import {
  deviceName,
  fillBins,
  foldAt,
  scoresVary,
  userName,
} from "./profile.js";
import Section from "./Section.svelte";

let { data, details } = $props();

const { siteKey } = app.key;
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
const SHOWN = 7;
let showAll = $state(false);
let listTab = $state("users");
let focus = $state(null);
const listTabs = $derived(
  [
    { id: "users", text: "Users", count: data.size },
    { id: "devices", text: "Devices", count: data.nodes.devices.length },
    { id: "ips", text: "IPs", count: data.nodes.ips.length },
    { id: "emails", text: "Emails", count: data.nodes.emails.length },
  ].filter((t) => t.id === "users" || t.count),
);
const listShown = $derived(
  listTabs.some((t) => t.id === listTab) ? listTab : "users",
);
const ranked = $derived(
  data.nodes.users.toSorted(
    (a, b) => (b.peak ?? 0) - (a.peak ?? 0) || (b.last ?? 0) - (a.last ?? 0),
  ),
);
const listAll = $derived(
  listShown === "users"
    ? ranked
    : listShown === "devices"
      ? data.nodes.devices
      : listShown === "ips"
        ? data.nodes.ips
        : data.nodes.emails,
);
const listRows = $derived(
  showAll ? listAll : listAll.slice(0, foldAt(listAll.length, SHOWN)),
);
const userRings = $derived(
  listShown === "users" && scoresVary(listRows.map((u) => u.scores)),
);
const pointAt = (e) => {
  if (e.pointerType === "touch") return;
  const li = e.target.closest("li");
  const row = li && listRows[[...li.parentElement.children].indexOf(li)];
  focus = !row
    ? null
    : listShown === "users"
      ? { account: row.account }
      : {
          hub:
            listShown === "devices"
              ? `device:${row.fp}`
              : listShown === "ips"
                ? `ip:${row.ip}`
                : `${row.kind}:${row.value}`,
        };
};
const bins = $derived(
  fillBins(
    data.timeline,
    data.range,
    PARTS.map(([k]) => k),
  ),
);
</script>

{#snippet tabLabel(tab)}{tab.text}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{nf.format(tab.count)}</span>{/snippet}

{#snippet blockMark(b)}
  {#if b}
    <span class="flex shrink-0 items-center {b.action === 'challenge' ? 'text-warning-ink' : 'text-destructive'}" title={blockSummary(b)}>
      <Icon name={b.action === "challenge" ? "passcode" : "ban"} size={13} />
      <span class="sr-only">{blockSummary(b)}</span>
    </span>
  {/if}
{/snippet}

<div class="flex min-w-0 flex-col">
  <Section title="What links them">
    <ClusterMatrix cluster={data} {siteKey} {focus} />
  </Section>
  <Section title="Signups and logins">
    <BarChart {bins} bucket={data.range.bucket} parts={PARTS} stacked={false} height={120} label="Signups, successful logins and failed logins by the users in this cluster" />
  </Section>
</div>

<Aside label="About this cluster">
{@render details()}
<Section title={listTabs.find((t) => t.id === listShown)?.text}>
  {#snippet tabs()}
    <SlidingTabs label="List" tabs={listTabs.map((t) => ({ ...t, label: tabLabel }))} flat value={listShown} onChange={(v) => { listTab = v; showAll = false; }} pillClass="rounded-lg bg-muted" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 -my-1 self-center flex-wrap" />
  {/snippet}
  <div data-unroll role="presentation" onpointerover={pointAt} onpointerleave={() => (focus = null)} class="-my-1.5 flex min-w-0 flex-col [&_li>span>a]:min-h-6 [&_li>span>a]:leading-6">
    {#if listShown === "users"}
      <EntityList size={listRows.length} more={listAll.length - listRows.length} onmore={() => (showAll = true)}>
        {#each listRows as u (u.account)}
          <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account)} title="{userName(u.label, u.account)}, {u.account}" secondary={[u.signup ? `Signed up ${ago(u.signup)}` : u.new ? `New, first seen ${ago(u.first)}` : `Seen ${ago(u.last)}`, u.events && `${nf.format(u.events)} ${u.events === 1 ? "event" : "events"}`].filter(Boolean).join(", ")} scores={userRings ? u.scores : null}>
            {#snippet lead()}<Avatar text={u.label} account={u.account} />{/snippet}
            {#snippet end()}{@render blockMark(u.block)}{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
    {:else if listShown === "devices"}
      <EntityList size={listRows.length} more={listAll.length - listRows.length} onmore={() => (showAll = true)} empty="No device ties these users together.">
        {#each listRows as d (d.fp)}
          <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Device {d.fp}, {deviceName(d)}" secondary={d.last ? ago(d.last) : ""} meta="{nf.format(d.accounts)} {d.accounts === 1 ? 'user' : 'users'}">
            {#snippet lead()}<DeviceIcon device={d} />{/snippet}
            {#snippet end()}{@render blockMark(d.block)}{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
    {:else if listShown === "ips"}
      <EntityList size={listRows.length} more={listAll.length - listRows.length} onmore={() => (showAll = true)} empty="No IP ties these users together within a few hours.">
        {#each listRows as i (i.ip)}
          {@const kinds = [...new Set([...i.kinds, ...(i.hosting && !i.kinds.length ? ["datacenter"] : [])])].map((k) => KINDS[k])}
          <EntityRow href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(i.ip)}`)} primary={i.ip} meta="{nf.format(i.accounts)} {i.accounts === 1 ? 'user' : 'users'}">
            {#snippet sub()}{[i.org || (i.asn ? `AS${i.asn}` : null), i.country ? countryName(i.country) || i.country : null].filter(Boolean).join(", ")}{#if kinds.length}, <span class="text-warning-ink">{kinds.join(", ")}</span>{/if}{/snippet}
            {#snippet end()}{@render blockMark(i.block)}{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
    {:else}
      <EntityList size={listRows.length} more={listAll.length - listRows.length} onmore={() => (showAll = true)}>
        {#each listRows as e (`${e.kind}:${e.value}`)}
          <EntityRow primary={e.value} title={e.value} secondary={e.kind === "pattern" ? "Same pattern, signed up together" : "Aliases of one mailbox"} meta="{nf.format(e.accounts)} {e.accounts === 1 ? 'user' : 'users'}" />
        {/each}
      </EntityList>
    {/if}
  </div>
</Section>
</Aside>
