<script>
import { Button, Drawer } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { CopyButton } from "../../components/ui/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { reasonLabel } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, openEvents } from "../../lib/state.svelte.js";
import AsnIcon from "../activity/AsnIcon.svelte";
import AccountListDialog from "./AccountListDialog.svelte";
import ActivityChart from "./ActivityChart.svelte";

let { target = $bindable(null), range, onaccount } = $props();

const siteKey = app.key.siteKey;
let open = $state(false);
let data = $state(null);
let failed = $state(null);
let trail = $state([]);
let listing = $state(false);

const keyOf = (t) => (t ? (t.ip ?? `AS${t.asn}`) : "");

$effect(() => {
  const t = target;
  if (!t) {
    open = false;
    return;
  }
  open = true;
  data = null;
  failed = null;
  api(
    "GET",
    `/keys/${siteKey}/accounts/network${qs(t.ip ? { ip: t.ip, range } : { asn: t.asn, range })}`,
  ).then((r) => {
    if (keyOf(target) !== keyOf(t)) return;
    if (r?.error) failed = r.error;
    else data = r;
  });
});

$effect(() => {
  if (data?.accounts.length)
    wantLabels(
      siteKey,
      data.accounts.map((a) => a.v),
    );
});

const network = $derived(
  target?.asn
    ? data?.networks[0]
    : data?.networks.length === 1
      ? data.networks[0]
      : null,
);
const orgName = $derived(network?.label || target?.label || "");
const title = $derived(
  target?.ip ?? (orgName || (target ? `AS${target.asn}` : "Network")),
);
const description = $derived.by(() => {
  if (!target) return "";
  const where = network?.country ? countryName(network.country) : "";
  if (target.ip)
    return (
      [
        orgName,
        network?.v && orgName !== `AS${network.v}` ? `AS${network.v}` : "",
        where,
      ]
        .filter(Boolean)
        .join(", ") || "IP address"
    );
  return [title === `AS${target.asn}` ? "" : `AS${target.asn}`, where]
    .filter(Boolean)
    .join(", ");
});
const scope = $derived(target?.ip ? `ip:${target.ip}` : `asn:${target?.asn}`);
const what = $derived(target?.ip ? "IP" : "network");
const totals = $derived(data?.totals);
const failRate = $derived(
  totals && totals.failed + totals.succeeded
    ? Math.round((totals.failed / (totals.failed + totals.succeeded)) * 100)
    : null,
);
const gotIn = $derived(
  data?.accounts.filter((a) => (a.allowed || a.stepups) && !a.unknown).length ??
    0,
);
const facts = $derived(
  totals
    ? [
        [
          "Accounts tried",
          compact(totals.accounts),
          totals.accounts > 1 ? "text-destructive" : "",
        ],
        ["Attempts", compact(totals.attempts), ""],
        [
          "Signups",
          compact(totals.signups),
          totals.signups > 1 ? "text-warning-ink" : "",
        ],
        [
          "Failed logins",
          failRate == null
            ? compact(totals.failed)
            : `${compact(totals.failed)}, ${failRate}%`,
          totals.failed ? "text-destructive" : "",
        ],
        ["Right password", compact(totals.succeeded), ""],
        [
          "Logged in",
          compact(totals.allowed + totals.stepups),
          (totals.allowed || totals.stepups) && totals.failed
            ? "text-warning-ink"
            : "",
        ],
        ["Asked for a code", compact(totals.challenged), ""],
        ["Denied by a rule", compact(totals.blocked), ""],
        [
          "Unknown accounts",
          compact(totals.unknown),
          totals.unknown ? "text-destructive" : "",
        ],
        ["Last seen", totals.last ? ago(totals.last) : "Never", ""],
      ]
    : [],
);

const pivot = (next) => {
  trail = [...trail, target];
  target = next;
};
const back = () => {
  target = trail.at(-1);
  trail = trail.slice(0, -1);
};
const events = (extra = []) =>
  openEvents(["type:account", scope, ...extra, `range:${range}`]);
const outcomeText = (a) =>
  [
    (a.allowed || a.stepups) && [
      `${compact(a.allowed + a.stepups)} logged in`,
      a.failed ? "text-warning-ink" : "text-success-ink",
    ],
    a.succeeded > a.allowed && [
      `${compact(a.succeeded - a.allowed)} right password`,
      "text-muted-foreground",
    ],
    a.failed && [`${compact(a.failed)} failed`, "text-destructive"],
    a.signups && [
      a.signups === 1 ? "Signed up" : `${compact(a.signups)} signups`,
      "text-muted-foreground",
    ],
    a.unknown && ["Unknown account", "text-muted-foreground"],
    a.challenged && [
      `${compact(a.challenged)} asked for a code`,
      "text-muted-foreground",
    ],
    a.stepups && [
      `${compact(a.stepups)} passed a code`,
      "text-muted-foreground",
    ],
    a.blocked && [`${compact(a.blocked)} denied`, "text-muted-foreground"],
  ].filter(Boolean);
const rowClass =
  "trail flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover";
</script>

<Drawer
  bind:open
  {title}
  {description}
  onclose={() => {
    target = null;
    trail = [];
  }}
>
  {#snippet lead()}
    {#if network?.v}<span class="flex size-5 shrink-0 items-center justify-center"><AsnIcon asn={network.v} /></span>{/if}
  {/snippet}
  {#snippet actions()}
    {#if target}<CopyButton text={target.ip ?? String(target.asn)} label="Copy {target.ip ? 'IP' : 'ASN'}" copiedLabel="Copied {target.ip ? 'IP' : 'ASN'}" />{/if}
  {/snippet}
  {#if trail.length}
    <Button variant="ghost" size="sm" class="-mt-2 mb-3 ps-1.5" onclick={back}>
      <Icon name="left" size={14} />Back to {keyOf(trail.at(-1))}
    </Button>
  {/if}
  {#if failed}
    <p class="text-sm text-muted-foreground">{failed}</p>
  {:else}
    <div class="flex flex-col gap-8">
      <dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
        {#each facts as [label, value, tone] (label)}
          <div class="flex flex-col gap-0.5">
            <dt class="text-muted-foreground">{label}</dt>
            <dd class="tabular-nums {tone}">{value}</dd>
          </div>
        {:else}
          {#each Array(6) as _, i (i)}
            <div class="h-10 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
          {/each}
        {/each}
      </dl>

      {#if data && gotIn && totals.accounts > 1}
        <p class="flex gap-2.5 text-sm text-pretty" role="status">
          <Icon name="info" size={16} class="mt-0.5 shrink-0 text-warning-ink" />
          <span>{gotIn === 1 ? "1 account" : `${compact(gotIn)} accounts`} logged in from this {what} while it was trying others. They're listed first, so check them before anything else.</span>
        </p>
      {/if}

      {#if data}
        <section class="flex flex-col gap-2" aria-labelledby="netChart">
          <h3 id="netChart" class="text-sm font-medium">Over time</h3>
          <ActivityChart series={data.series} range={data.range} label="Attempts, failures and step-ups from this {what}" />
        </section>
      {/if}

      <section class="flex flex-col gap-2" aria-labelledby="netAccounts">
        <h3 id="netAccounts" class="text-sm font-medium">Accounts tried</h3>
        {#if data?.accounts.length}
          <ul class="-mx-2 flex flex-col">
            {#each data.accounts as a (a.v)}
              {@const name = accountLabels[a.v]}
              <li>
                <button type="button" class={rowClass} onclick={() => onaccount?.(a.v)}>
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="truncate" title="{name ?? 'Unknown user'}, {a.v}">{name ?? "Unknown user"}</span>
                    <span class="flex flex-wrap gap-x-3 text-xs tabular-nums">
                      {#each outcomeText(a) as [text, tone] (text)}<span class={tone}>{text}</span>{/each}
                    </span>
                  </span>
                </button>
              </li>
            {/each}
          </ul>
          {#if totals.accounts > data.accounts.length}
            <p class="text-xs text-muted-foreground tabular-nums">Showing {data.accounts.length} of {compact(totals.accounts)} accounts</p>
          {/if}
        {:else if data}
          <p class="text-sm text-muted-foreground">No account events from this {what} in the range.</p>
        {:else}
          <div class="h-24 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
        {/if}
      </section>

      {#if data?.reasons.length}
        <section class="flex flex-col gap-2" aria-labelledby="netReasons">
          <h3 id="netReasons" class="text-sm font-medium">Built-in reasons that fired</h3>
          <ul class="-mx-2 flex flex-col">
            {#each data.reasons as r (r.v)}
              <li>
                <button type="button" class={rowClass} onclick={() => events([`flag:account:${r.v}`])}>
                  <span class="min-w-0 flex-1 truncate" title={reasonLabel(r.v)}>{reasonLabel(r.v)}</span>
                  <span class="tabular-nums">{compact(r.n)}</span>
                  <span class="w-24 text-end text-muted-foreground tabular-nums">{compact(r.accounts)} {r.accounts === 1 ? "account" : "accounts"}</span>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if target?.asn && data?.ips.length}
        <section class="flex flex-col gap-2" aria-labelledby="netIps">
          <h3 id="netIps" class="text-sm font-medium">IPs on this network</h3>
          <ul class="-mx-2 flex flex-col">
            {#each data.ips as ip (ip.v)}
              <li>
                <button type="button" class={rowClass} onclick={() => pivot({ ip: ip.v })}>
                  <span class="min-w-0 flex-1 truncate tabular-nums" title={ip.v}>{ip.v}</span>
                  <span class="w-24 text-end tabular-nums">{compact(ip.accounts)} {ip.accounts === 1 ? "account" : "accounts"}</span>
                  <span class="w-20 text-end tabular-nums {ip.failed ? 'text-destructive' : 'text-muted-foreground'}">{compact(ip.failed)} failed</span>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if data && (data.countries.length || (target?.ip && data.networks.length))}
        <section class="flex flex-col gap-2" aria-labelledby="netWhere">
          <h3 id="netWhere" class="text-sm font-medium">{target?.ip ? "Countries and networks" : "Countries"}</h3>
          <ul class="-mx-2 flex flex-col">
            {#each data.countries as c (c.v)}
              <li>
                <button type="button" class={rowClass} onclick={() => events([`country:${c.v}`])}>
                  <img src={flagUrl(c.v)} alt="" class="h-3 w-4 shrink-0 rounded-[2px]" />
                  <span class="min-w-0 flex-1 truncate">{countryName(c.v) || c.v}</span>
                  <span class="tabular-nums">{compact(c.n)}</span>
                  <span class="w-20 text-end tabular-nums {c.failed ? 'text-destructive' : 'text-muted-foreground'}">{compact(c.failed)} failed</span>
                </button>
              </li>
            {/each}
            {#if target?.ip}
              {#each data.networks as n (n.v)}
                <li>
                  <button type="button" class={rowClass} onclick={() => pivot({ asn: n.v, label: n.label })}>
                    <span class="flex w-[18px] shrink-0 items-center justify-center"><AsnIcon asn={n.v} /></span>
                    <span class="min-w-0 flex-1 truncate" title="{n.label || 'Unknown network'}, AS{n.v}">{n.label || `AS${n.v}`}</span>
                    <span class="text-muted-foreground">Investigate network</span>
                  </button>
                </li>
              {/each}
            {/if}
          </ul>
        </section>
      {/if}

      {#if data?.agents.length}
        <section class="flex flex-col gap-2" aria-labelledby="netAgents">
          <h3 id="netAgents" class="text-sm font-medium">User agents</h3>
          <ul class="flex flex-col">
            {#each data.agents as u (`${u.v}|${u.browser}|${u.os}`)}
              <li class="flex items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate" title={u.v || undefined}>{u.browser ? `${u.browser}${u.os ? ` on ${u.os}` : ""}` : "Unknown browser"}</span>
                  {#if u.v}<span class="truncate text-xs text-faint-foreground" title={u.v}>{u.v}</span>{/if}
                </span>
                <span class="tabular-nums">{compact(u.n)}</span>
                <span class="w-24 text-end text-muted-foreground tabular-nums">{compact(u.accounts)} {u.accounts === 1 ? "account" : "accounts"}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button onclick={() => (listing = true)} disabled={!target}>Add {what} to a list</Button>
        <Button onclick={() => events()}>Show events</Button>
      </div>
    </div>
  {/if}
</Drawer>

{#if listing && target}
  <AccountListDialog
    kind={target.ip ? "ip" : "asn"}
    value={target.ip ?? target.asn}
    name={target.ip ?? (orgName ? `${orgName}, AS${target.asn}` : `AS${target.asn}`)}
    onclose={() => (listing = false)}
  />
{/if}
