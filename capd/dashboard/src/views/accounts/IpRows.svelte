<script>
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import NetworkLogo from "../events/NetworkLogo.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import { foldAt, plural } from "./profile.js";

let { ips = [], limit = 0, more = 0, onmore } = $props();
let all = $state(false);
const shown = $derived(
  limit && !all ? ips.slice(0, foldAt(ips.length, limit)) : ips,
);

const orgOf = (ip) => ip.org || (ip.asn ? `AS${ip.asn}` : null);
const countryOf = (ip) => countryName(ip.country) || ip.country;
</script>

<EntityList size={ips.length} more={more || ips.length - shown.length} onmore={onmore ?? (() => (all = true))} empty="No IPs in this range. Pick a longer range to see older ones.">
  {#each shown as ip (ip.ip)}
    {@const lists = ip.lists?.map((l) => l.name).join(", ")}
    <EntityRow href={pageHref(`/keys/${app.key.siteKey}/ips/${encodeURIComponent(ip.ip)}`)} primary={ip.ip} title="Open {ip.ip}" meta={`${ip.failed ? `${compact(ip.failed)} of ${compact(ip.n)} failed` : plural(ip.n, "event")}`}>
      {#snippet lead()}<span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(ip.country)}<img src={flagUrl(ip.country)} alt={countryOf(ip)} title={countryOf(ip)} width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>{/snippet}
      {#snippet sub()}
        <span class="flex min-w-0 items-center gap-1.5">
          {#if ip.asn}<NetworkLogo asn={ip.asn} />{/if}
          <span class="truncate" title={ip.asn ? `${orgOf(ip)}, AS${ip.asn}` : undefined}>{[orgOf(ip), ago(ip.last), lists && `on ${lists}`].filter(Boolean).join(", ")}</span>
        </span>
      {/snippet}
    </EntityRow>
  {/each}
</EntityList>
