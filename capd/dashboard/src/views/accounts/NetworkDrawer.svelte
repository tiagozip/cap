<script>
import { Button, Drawer } from "../../components/cap/index.js";
import { CopyButton } from "../../components/ui/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import AsnIcon from "../activity/AsnIcon.svelte";
import { signalName } from "../explore/fields.js";
import AccountListDialog from "./AccountListDialog.svelte";
import ActivityChart from "./ActivityChart.svelte";
import Avatar from "./Avatar.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import { keep, recall } from "./place.js";
import { drill, foldAt, plural, userName } from "./profile.js";

let { target = $bindable(null), range } = $props();

const siteKey = app.key.siteKey;
let open = $state(false);
let data = $state(null);
let failed = $state(null);
let listing = $state(false);
let retries = $state(0);
let allUsers = $state(false);

$effect(() => {
  const t = target;
  retries;
  if (!t) {
    open = false;
    return;
  }
  open = true;
  const key = `network|${siteKey}|${t.asn}|${range}`;
  data = recall(key);
  failed = null;
  allUsers = false;
  let stale = false;
  api(
    "GET",
    `/keys/${siteKey}/accounts/network${qs({ asn: t.asn, range })}`,
  ).then((r) => {
    if (stale) return;
    if (!r || r.error) failed = r?.error ?? "The server didn't answer";
    else {
      data = r;
      keep(key, r);
    }
  });
  return () => {
    stale = true;
  };
});

$effect(() => {
  if (data?.accounts.length)
    wantLabels(
      siteKey,
      data.accounts.map((a) => a.v),
    );
});

const network = $derived(data?.networks[0]);
const orgName = $derived(network?.label || target?.label || "");
const title = $derived(orgName || (target ? `AS${target.asn}` : "Network"));
const description = $derived(
  [
    orgName && target && `AS${target.asn}`,
    network?.country && countryName(network.country),
  ]
    .filter(Boolean)
    .join(", "),
);
const totals = $derived(data?.totals);
const facts = $derived([
  ["Attempts", totals && compact(totals.attempts)],
  ["Failed", totals && compact(totals.failed)],
  ["Logged in", totals && compact(totals.allowed + totals.stepups)],
  ["Asked for a code", totals && compact(totals.challenged)],
  ["Blocked", totals && compact(totals.blocked)],
  ["Last seen", totals && (totals.last ? ago(totals.last) : "Never")],
]);

const events = (extra = []) =>
  drill(["type:account", `asn:${target.asn}`, ...extra, `range:${range}`]);
const outcomeText = (a) =>
  [
    (a.allowed || a.stepups) && `${compact(a.allowed + a.stepups)} logged in`,
    a.failed && `${compact(a.failed)} failed`,
    a.signups && plural(a.signups, "signup"),
    a.challenged && `${compact(a.challenged)} asked for a code`,
    a.blocked && `${compact(a.blocked)} blocked`,
  ]
    .filter(Boolean)
    .join(", ");
</script>

<Drawer
  bind:open
  {title}
  {description}
  onclose={() => {
    target = null;
  }}
>
  {#snippet lead()}
    {#if target}<span class="flex size-5 shrink-0 items-center justify-center"><AsnIcon asn={target.asn} /></span>{/if}
  {/snippet}
  {#snippet actions()}
    {#if target}<CopyButton text={String(target.asn)} label="Copy ASN" copiedLabel="Copied ASN" />{/if}
  {/snippet}
  {#if failed}
    <div class="flex flex-col items-start gap-3 text-sm text-muted-foreground" role="status">
      <p class="text-pretty">Couldn't load this network. {failed.replace(/\.+$/, "")}.</p>
      <Button size="sm" onclick={() => retries++}>Try again</Button>
    </div>
  {:else}
    <div class="flex flex-col gap-8">
      <dl class="grid grid-cols-3 gap-x-6 gap-y-3 text-[13px]">
        {#each facts as [label, value] (label)}
          <div class="flex flex-col gap-0.5">
            <dt class="text-muted-foreground">{label}</dt>
            <dd class="min-h-5 font-medium tabular-nums">{value}</dd>
          </div>
        {/each}
      </dl>

      {#if data}
        <ActivityChart series={data.series} range={data.range} label="Attempts, failures and codes passed on this network" onpick={(from, to) => drill(["type:account", `asn:${target.asn}`, `window:${from}-${to}`])} />
      {/if}

      <section class="flex flex-col gap-2" aria-labelledby="netAccounts">
        <h3 id="netAccounts" class="text-sm font-medium">Users{#if totals}<span class="ms-2 font-normal text-muted-foreground tabular-nums">{compact(totals.accounts)}</span>{/if}</h3>
        {#if data}
          <EntityList size={data.accounts.length} more={allUsers ? 0 : data.accounts.length - foldAt(data.accounts.length, 8)} onmore={() => (allUsers = true)} empty="No account events from this network in this range.">
            {#each allUsers ? data.accounts : data.accounts.slice(0, foldAt(data.accounts.length, 8)) as a (a.v)}
              {@const name = userName(accountLabels[a.v], a.v)}
              <EntityRow href={pageHref(`/keys/${siteKey}/users/${a.v}`)} primary={name} title="{name}, {a.v}" secondary={outcomeText(a)}>
                {#snippet lead()}<Avatar text={accountLabels[a.v]} account={a.v} />{/snippet}
              </EntityRow>
            {/each}
          </EntityList>
          {#if allUsers && totals.accounts > data.accounts.length}
            <p class="text-xs text-muted-foreground tabular-nums">Showing {data.accounts.length} of {compact(totals.accounts)} users</p>
          {/if}
        {:else}
          <div class="h-24" aria-busy="true"></div>
        {/if}
      </section>

      {#if data?.ips.length}
        <section class="flex flex-col gap-2" aria-labelledby="netIps">
          <h3 id="netIps" class="text-sm font-medium">IPs{#if totals.ips}<span class="ms-2 font-normal text-muted-foreground tabular-nums">{compact(totals.ips)}</span>{/if}</h3>
          <EntityList size={data.ips.length}>
            {#each data.ips as ip (ip.v)}
              <EntityRow href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(ip.v)}`)} primary={ip.v} meta="{plural(ip.accounts, 'user')}, {compact(ip.failed)} failed" />
            {/each}
          </EntityList>
        </section>
      {/if}

      {#if data?.reasons.length}
        <section class="flex flex-col gap-2" aria-labelledby="netReasons">
          <h3 id="netReasons" class="text-sm font-medium">Signals</h3>
          <EntityList size={data.reasons.length}>
            {#each data.reasons as r (r.v)}
              <EntityRow onclick={() => events([`flag:account:${r.v}`])} primary={signalName(`account:${r.v}`)} meta={plural(r.accounts, "user")} unit="events" count={r.n} />
            {/each}
          </EntityList>
        </section>
      {/if}

      {#if data?.countries.length > 1}
        <section class="flex flex-col gap-2" aria-labelledby="netWhere">
          <h3 id="netWhere" class="text-sm font-medium">Countries</h3>
          <EntityList size={data.countries.length}>
            {#each data.countries as c (c.v)}
              <EntityRow onclick={() => events([`country:${c.v}`])} primary={countryName(c.v) || c.v} meta="{compact(c.failed)} failed" unit="events" count={c.n}>
                {#snippet lead()}<span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(c.v)}<img src={flagUrl(c.v)} alt="" width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>{/snippet}
              </EntityRow>
            {/each}
          </EntityList>
        </section>
      {/if}

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button needs="rules" onclick={() => (listing = true)} disabled={!target}>Add network to a list</Button>
        <Button onclick={() => events()} disabled={!target}>Open in Events</Button>
      </div>
    </div>
  {/if}
</Drawer>

{#if listing && target}
  <AccountListDialog
    kind="asn"
    value={target.asn}
    name={orgName ? `${orgName}, AS${target.asn}` : `AS${target.asn}`}
    onclose={() => (listing = false)}
  />
{/if}
