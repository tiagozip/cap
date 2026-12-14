<script>
import { pawName } from "../../../../src/policy/pawname.js";
import Icon from "../../components/Icon.svelte";
import { countryName } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { deviceName } from "./profile.js";

let { cluster, siteKey } = $props();

const ROWS = 10;
const nf = new Intl.NumberFormat();
const FLAGGED = {
  datacenter: "datacenter",
  vpn: "VPN",
  tor: "Tor",
  proxy: "proxy",
};

let allRows = $state(false);

const hubs = $derived(
  [
    ...cluster.nodes.devices.map((d) => ({
      id: `device:${d.fp}`,
      kind: "device",
      device: d,
      label: pawName(d.fp),
      sub: deviceName(d),
      href: pageHref(`/keys/${siteKey}/devices/${d.fp}`),
      accounts: d.accounts,
      block: d.block,
    })),
    ...cluster.nodes.ips.map((i) => {
      const kinds = [
        ...new Set([
          ...i.kinds,
          ...(i.hosting && !i.kinds.length ? ["datacenter"] : []),
        ]),
      ].map((k) => FLAGGED[k]);
      return {
        id: `ip:${i.ip}`,
        kind: "ip",
        label: i.ip,
        sub: [
          i.org || (i.asn ? `AS${i.asn}` : null),
          i.country ? countryName(i.country) || i.country : null,
        ]
          .filter(Boolean)
          .join(", "),
        flagged: kinds.length ? kinds.join(", ") : null,
        href: pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(i.ip)}`),
        accounts: i.accounts,
        block: i.block,
      };
    }),
    ...cluster.nodes.emails.map((e) => ({
      id: `${e.kind}:${e.value}`,
      kind: "email",
      label: e.value,
      sub:
        e.kind === "pattern" ? "Same email pattern" : "Aliases of one mailbox",
      href: null,
      accounts: e.accounts,
    })),
  ].sort((a, b) => b.accounts - a.accounts),
);

const total = $derived(Math.max(1, cluster.nodes.users.length));
const rows = $derived(allRows ? hubs : hubs.slice(0, ROWS));
</script>

<div class="flex min-w-0 flex-col">
  <ul class="flex min-w-0 flex-col" aria-label="Devices, IPs and emails shared by these accounts">
    {#each rows as h (h.id)}
      <li class="row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-2 sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)_auto]">
        <span class="flex min-w-0 items-center gap-2.5">
          {#if h.kind === "device"}
            <DeviceIcon device={h.device} />
          {:else}
            <span class="grid size-6 shrink-0 place-items-center rounded-md bg-foreground/8 text-muted-foreground" aria-hidden="true"><Icon name={h.kind === "ip" ? "globe" : "inbox"} size={13} /></span>
          {/if}
          <span class="flex min-w-0 flex-col leading-tight">
            {#if h.href}
              <a href={h.href} class="truncate rounded-sm text-[13px] font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" title={h.label}>{h.label}</a>
            {:else}
              <span class="truncate text-[13px] font-medium" title={h.label}>{h.label}</span>
            {/if}
            <span class="truncate text-xs text-muted-foreground" title={[h.flagged, h.sub].filter(Boolean).join(", ")}>{#if h.flagged}<span class="text-warning-ink">{h.flagged}</span>{#if h.sub}{", "}{/if}{/if}{h.sub}</span>
          </span>
        </span>
        <span class="col-span-full row-start-2 h-1.5 min-w-0 overflow-hidden rounded-full bg-foreground/8 sm:col-span-1 sm:col-start-2 sm:row-start-1" aria-hidden="true">
          <span class="block h-full rounded-full bg-foreground/45" style:width="{Math.min(100, (h.accounts / total) * 100)}%"></span>
        </span>
        <span class="text-end text-xs whitespace-nowrap text-muted-foreground tabular-nums">{nf.format(h.accounts)} {h.accounts === 1 ? "account" : "accounts"}</span>
      </li>
    {/each}
  </ul>
  {#if hubs.length > ROWS}
    <button type="button" class="mt-2 cursor-pointer self-start rounded-sm text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onclick={() => (allRows = !allRows)}>{allRows ? "Show fewer" : `Show all ${nf.format(hubs.length)}`}</button>
  {/if}
</div>

<style>
  .row + .row {
    border-top: 1px solid color-mix(in oklab, var(--border) 60%, transparent);
  }
</style>
