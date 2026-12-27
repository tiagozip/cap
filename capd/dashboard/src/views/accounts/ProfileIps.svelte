<script>
import { More } from "../../components/cap/index.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import NetworkLogo from "../events/NetworkLogo.svelte";
import { entityHover } from "./entity/hover.svelte.js";
import { rowPress } from "./entity/row-press.js";
import { foldAt, fullDate } from "./profile.js";

let { ips, trusted = [] } = $props();

const { siteKey } = app.key;
let all = $state(false);
const ranked = $derived(ips.toSorted((a, b) => b.n - a.n || b.last - a.last));
const shown = $derived(all ? ranked : ranked.slice(0, foldAt(ips.length, 6)));
const placeOf = (ip) => countryName(ip.country) || ip.country;
const under = (ip) =>
  [
    ip.org || (ip.asn && `AS${ip.asn}`),
    trusted.some((n) => n.asn === ip.asn && n.country === ip.country) &&
      "trusted",
    ip.lists?.length && `on ${ip.lists.map((l) => l.name).join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
</script>

<More more={shown.length < ips.length} label="Show {ips.length - shown.length} more" onmore={() => (all = true)}>
  <table class="w-full table-fixed text-[13px] tabular-nums">
    <thead>
      <tr class="text-xs text-muted-foreground [&>th]:pb-1.5 [&>th]:text-end [&>th]:font-normal">
        <th scope="col" class="text-start!">IP</th>
        <th scope="col" class="w-14">Events</th>
        <th scope="col" class="w-14">Failed</th>
        <th scope="col" class="w-24 @max-md:hidden">First seen</th>
        <th scope="col" class="w-20">Last seen</th>
      </tr>
    </thead>
    <tbody>
      {#each shown as ip (ip.ip)}
        <tr {@attach rowPress} class="cursor-pointer border-t border-border/60 [&>td]:py-2 [&>td]:text-end [@media(hover:hover)]:hover:bg-nav-hover">
          <td class="text-start!">
            <span class="flex min-w-0 items-center gap-3">
              <span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(ip.country)}<img src={flagUrl(ip.country)} alt={placeOf(ip)} title={placeOf(ip)} width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>
              <span class="flex min-w-0 flex-col">
                <a href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(ip.ip)}`)} data-open class="truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring" {@attach entityHover("ip", ip.ip, { siteKey })}>{ip.ip}</a>
                <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {#if ip.asn}<NetworkLogo asn={ip.asn} />{/if}
                  <span class="truncate" title={under(ip)}>{under(ip)}</span>
                </span>
              </span>
            </span>
          </td>
          <td>{compact(ip.n)}</td>
          <td class={ip.failed ? "" : "text-faint-foreground"}>{compact(ip.failed ?? 0)}</td>
          <td class="text-muted-foreground @max-md:hidden">{ip.first ? fullDate(ip.first) : ""}</td>
          <td class="text-muted-foreground">{ago(ip.last)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</More>
