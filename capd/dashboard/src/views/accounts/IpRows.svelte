<script>
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import { plural } from "./profile.js";

let { ips = [], limit = 0, onmore = null } = $props();

const shown = $derived(limit ? ips.slice(0, limit) : ips);
const one = (fn) => {
  const set = new Set(shown.map(fn));
  return set.size === 1 ? [...set][0] : null;
};
const placeOf = (ip) =>
  [
    ip.org || (ip.asn ? `AS${ip.asn}` : null),
    ip.country && (countryName(ip.country) || ip.country),
  ]
    .filter(Boolean)
    .join(", ");
const shared = $derived(shown.length > 1 ? one(placeOf) : null);
const flagged = $derived(shown.some((ip) => flagUrl(ip.country)));
</script>

{#if shared}
  <p class="-mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
    {#if flagUrl(shown[0].country)}<img src={flagUrl(shown[0].country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
    <span class="truncate" title={shared}>All on {shared}</span>
  </p>
{/if}
<EntityList size={shown.length} more={limit && onmore ? ips.length - shown.length : 0} {onmore} empty="No IPs in this range. Pick a longer range to see older ones.">
  {#each shown as ip (ip.ip)}
    {@const lists = ip.lists?.map((l) => l.name).join(", ")}
    {@const second = [!shared && placeOf(ip), ip.failed && `${compact(ip.failed)} failed`, lists && `on ${lists}`].filter(Boolean).join(", ")}
    <EntityRow href={pageHref(`/keys/${app.key.siteKey}/ips/${encodeURIComponent(ip.ip)}`)} primary={ip.ip} title="Open {ip.ip}" secondary={second} meta={`${plural(ip.n, "event")}, ${ago(ip.last)}`}>
      {#snippet lead()}
        {#if !shared && flagged}<span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(ip.country)}<img src={flagUrl(ip.country)} alt="" width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>{/if}
      {/snippet}
    </EntityRow>
  {/each}
</EntityList>
