<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { Icon } from "../../components/cap/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import Avatar from "../../views/accounts/Avatar.svelte";
import DeviceIcon from "../../views/accounts/DeviceIcon.svelte";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
import { eventMap } from "../../views/events/event-map.svelte.js";
import NetworkLogo from "../../views/events/NetworkLogo.svelte";
import Dial from "./Dial.svelte";
import EntityMenu from "./EntityMenu.svelte";
import EventMap from "./EventMap.svelte";
import { historyPair, historyParts } from "./history.js";
import Panel from "./Panel.svelte";

let {
  event: e,
  siteKey,
  account = null,
  people = false,
  ctx = null,
  kinds = [],
  blocks,
  onfilter,
  onlist,
} = $props();

const RELAYS = {
  tor: "Tor",
  vpn: "VPN",
  proxy: "Proxy",
  datacenter: "Data center",
};
const relay = $derived(kinds.map((k) => RELAYS[k]).filter(Boolean));
const page = (kind, id) =>
  people
    ? pageHref(`/keys/${siteKey}/${kind}/${encodeURIComponent(id)}`)
    : null;
const place = $derived(
  [e.city, countryName(e.country) || e.country].filter(Boolean).join(", "),
);
const client = $derived(
  [e.browser, e.os, e.platform].filter(Boolean).join(", "),
);
const targets = $derived({
  user: account && {
    type: "user",
    value: account,
    name: accountLabels[account] ?? "this user",
  },
  device: e.fp && { type: "device", value: e.fp, name: pawName(e.fp) },
  ip: e.ip && { type: "ip", value: e.ip, name: e.ip },
  asn: e.asn && {
    type: "asn",
    value: String(e.asn),
    name: e.asn_org || `AS${e.asn}`,
  },
  country: e.country && {
    type: "country",
    value: e.country,
    name: countryName(e.country) || e.country,
  },
});
const past = (x) =>
  x && {
    text: historyPair(
      x,
      x === ctx.network ? ctx.window.networkFrom : ctx.window.from,
      ctx.window.to,
    ),
    parts: historyParts(x),
  };
const network = $derived(
  [e.asn_org && e.asn && `AS${e.asn}`, ...relay].filter(Boolean).join(", "),
);
let mapFailed = $state("");
const mapped = $derived(
  eventMap() !== false &&
    e.lat != null &&
    e.lon != null &&
    mapFailed !== `${e.lat},${e.lon}`,
);
const common = (target) => ({
  blocked: blocks.has(target),
  ontoggle: () => blocks.toggle(siteKey, target),
  onblock: (span) => blocks.toggle(siteKey, target, span),
  onfilter,
});
</script>

{#snippet row(kind, target, icon, name, about, seen, menu, hover)}
  {@const until = target && blocks.until(target)}
  <li>
    <EntityMenu name={kind} {...menu}>
      {#snippet label(props)}
        <button {...props} type="button" class="trail grid min-h-13 w-full cursor-pointer grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-[calc(var(--radius)-4px)] p-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/6 [@media(hover:hover)]:hover:bg-foreground/6" {@attach hover}>
          <span class="grid size-10 place-items-center rounded-[calc(var(--radius)-8px)] {mapped ? 'bg-background' : 'bg-muted'}" aria-hidden="true">{@render icon()}</span>
          <span class="min-w-0">
            <span class="sr-only">{kind}</span>
            <span class="block truncate font-medium tabular-nums">{name}</span>
            {#if about}<span class="block truncate text-muted-foreground">{about}</span>{/if}
          </span>
          {#if target && blocks.has(target)}
            <span class="text-end text-muted-foreground tabular-nums">
              <span class="flex items-center justify-end gap-1 font-medium text-destructive"><Icon name="ban" size={13} />Blocked</span>
              {#if until}<span class="block">{until}</span>{/if}
            </span>
          {:else if seen}
            <span class="flex items-center gap-3 text-end text-muted-foreground tabular-nums">
              <span>
                <span class="block"><span class="font-medium text-foreground">{seen.text[0]}</span><span class="max-sm:hidden">{" "}{seen.text[1]}</span></span>
                {#if seen.text[2]}<span class="block">{seen.text[2]}</span>{/if}
              </span>
              {#if seen.parts.length}<Dial parts={seen.parts} size={30} stroke={5} />{/if}
            </span>
          {/if}
        </button>
      {/snippet}
    </EntityMenu>
  </li>
{/snippet}

{#snippet flag()}{#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-[15px] w-5 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="20" height="15" />{:else}<Icon name="globe" size={18} />{/if}{/snippet}
{#snippet userIcon()}<Avatar text={accountLabels[account]} {account} />{/snippet}
{#snippet deviceIcon()}<DeviceIcon device={e} centered tip={false} />{/snippet}
{#snippet networkIcon()}{#if e.asn}<NetworkLogo asn={e.asn} />{:else}<Icon name="globe" size={18} />{/if}{/snippet}

{#snippet map()}
  <div class="relative h-44 overflow-hidden rounded-lg bg-[rgb(242,243,240)] dark:bg-[rgb(12,12,12)]"><EventMap event={e} onfail={() => (mapFailed = `${e.lat},${e.lon}`)} /></div>
{/snippet}

<Panel title={mapped ? "" : "Visitor"} label="Visitor" flush top={mapped ? map : undefined}>
  <ul>
    {#if targets.user}
      {@render row("User", targets.user, userIcon, accountLabels[account] ?? "Unknown user", "", null, { ...common(targets.user), text: account, copyLabel: "Copy user ID", noun: "user", href: page("users", account), filter: `account:${account}` }, entityHover("user", account, { siteKey }))}
    {/if}
    {#if targets.device}
      {@render row("Device", targets.device, deviceIcon, targets.device.name, [e.browser, e.os].filter(Boolean).join(", "), past(ctx?.visitor), { ...common(targets.device), text: e.fp, copyLabel: "Copy device ID", noun: "device", href: page("devices", e.fp), filter: `fp:${e.fp}`, onlist: e.ip ? () => onlist("visitor") : undefined }, entityHover("device", e.fp, { siteKey, known: e }))}
    {:else if client}
      {@render row("Browser", null, deviceIcon, client, "", null, { text: e.ua, copyLabel: "Copy user agent", noun: "browser", filter: e.browser ? `browser:${e.browser}` : null, onfilter })}
    {/if}
    {#if targets.ip}
      {@render row("IP", targets.ip, flag, e.ip, place, past(ctx?.ip), { ...common(targets.ip), text: e.ip, noun: "IP", href: page("ips", e.ip), filter: `ip:${e.ip}`, hint: "F", onlist: () => onlist("ip"), listHint: "A" }, entityHover("ip", e.ip, { siteKey, known: { country: e.country, city: e.city, asn: e.asn, org: e.asn_org } }))}
    {:else if e.country}
      {@render row("Location", targets.country, flag, place, "", null, { ...common(targets.country), noun: "country", filter: `country:${e.country}` })}
    {/if}
    {#if targets.asn}
      {@render row("Network", targets.asn, networkIcon, e.asn_org || `AS${e.asn}`, network, past(ctx?.network), { ...common(targets.asn), text: `AS${e.asn}`, copyLabel: "Copy AS number", noun: "network", filter: `asn:${e.asn}`, onlist: e.ip ? () => onlist("asn") : undefined }, entityHover("network", e.asn, { siteKey, known: { org: e.asn_org, country: e.country } }))}
    {:else if e.asn_org}
      {@render row("Network", null, networkIcon, e.asn_org, "", null, { text: e.asn_org, copyLabel: "Copy name", noun: "network", filter: `asn_org:${e.asn_org}`, onfilter })}
    {/if}
  </ul>
</Panel>
