<script>
import { countryName, flagUrl } from "../../lib/geo.js";
import { device } from "../../polish/instance-settings/device.js";
import { actorUser, entryName, fieldName, valueText } from "./history.js";

let { detail, from, actor } = $props();

const user = $derived(actorUser(actor));

const flag = $derived(flagUrl(from?.country));
const place = $derived(
  [from?.city, from?.country && countryName(from.country)]
    .filter(Boolean)
    .join(", "),
);
const network = $derived(
  [from?.org, from?.asn && `AS${from.asn}`]
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .join(", "),
);
</script>

<dl class="grid sm:grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 sm:gap-y-1.5 max-sm:[&>dd]:mb-1.5 text-xs [overflow-wrap:anywhere]">
  {#each detail.changes ?? [] as c (c.field)}
    <dt class="text-muted-foreground">{fieldName(c.field)}</dt>
    <dd class="[overflow-wrap:anywhere] tabular-nums">{valueText(c.from)} to {valueText(c.to)}</dd>
  {/each}
  {#each detail.added ?? [] as name (name)}
    <dt class="text-muted-foreground">Added</dt>
    <dd>{name}</dd>
  {/each}
  {#each detail.removed ?? [] as name (name)}
    <dt class="text-muted-foreground">Removed</dt>
    <dd>{name}</dd>
  {/each}
  {#each detail.changed ?? [] as r (r.name)}
    <dt class="text-muted-foreground">Changed</dt>
    <dd>{r.name}{#if r.fields?.length}<span class="text-muted-foreground">, {r.fields.join(", ")}</span>{/if}</dd>
  {/each}
  {#each detail.sample ?? [] as s, i (i)}
    <dt class="text-muted-foreground">{i ? "" : "Entries"}</dt>
    <dd class="[overflow-wrap:anywhere]">{entryName(s)}</dd>
  {/each}
  {#if detail.note}
    <dt class="text-muted-foreground">Note</dt>
    <dd>{detail.note}</dd>
  {/if}
  {#if detail.reason}
    <dt class="text-muted-foreground">Reason</dt>
    <dd>{detail.reason}</dd>
  {/if}
  {#if detail.twoFactor}
    <dt class="text-muted-foreground">Two-factor code</dt>
    <dd>Accepted</dd>
  {/if}
  {#if detail.tries}
    <dt class="text-muted-foreground">Failed attempts</dt>
    <dd class="tabular-nums">{detail.tries} from this IP within 10 minutes</dd>
  {/if}
  {#if user}
    <dt class="text-muted-foreground">User</dt>
    <dd>{user}</dd>
  {/if}
  {#if actor?.via}
    <dt class="text-muted-foreground">Signed in with</dt>
    <dd>{actor.via}</dd>
  {/if}
  {#if from?.ip}
    <dt class="text-muted-foreground">IP address</dt>
    <dd class="tabular-nums">{from.ip}</dd>
  {/if}
  {#if place}
    <dt class="text-muted-foreground">Location</dt>
    <dd>{#if flag}<img src={flag} alt="" width="16" height="12" class="me-1.5 inline-block h-3 w-4 rounded-[2px] object-cover align-[-1px]" />{/if}{place}</dd>
  {/if}
  {#if network}
    <dt class="text-muted-foreground">Network</dt>
    <dd>{network}</dd>
  {/if}
  {#if from && device(from)}
    <dt class="text-muted-foreground">Browser</dt>
    <dd>{device(from).name}</dd>
  {/if}
  {#if from?.ua}
    <dt class="text-muted-foreground">User agent</dt>
    <dd>{from.ua}</dd>
  {/if}
</dl>
