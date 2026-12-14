<script>
import { ago } from "../../../lib/format.js";
import { countryName, flagUrl } from "../../../lib/geo.js";
import { actionName, POLICY } from "../../explore/fields.js";

let { events } = $props();

const place = (e) =>
  [e.city, e.country && (countryName(e.country) || e.country)]
    .filter(Boolean)
    .join(", ");

const rows = $derived.by(() => {
  const out = [];
  for (const e of events ?? []) {
    const prev = out.at(-1);
    if (
      prev &&
      prev.e.event_action === e.event_action &&
      prev.e.event_outcome === e.event_outcome &&
      place(prev.e) === place(e) &&
      (prev.e.org || prev.e.ip) === (e.org || e.ip)
    )
      prev.n += 1;
    else out.push({ e, n: 1 });
  }
  return out;
});

const located = $derived((events ?? []).some((e) => place(e)));
</script>

<div class="@container">
<table class="w-full table-fixed text-[13px]">
  <thead class="text-xs text-muted-foreground">
    <tr class="border-b border-border">
      <th class="w-16 py-1.5 text-start font-normal">When</th>
      <th class="py-1.5 text-start font-normal">Event</th>
      {#if located}<th class="hidden w-40 py-1.5 text-start font-normal @md:table-cell">Location</th>{/if}
      <th class="hidden w-32 py-1.5 text-start font-normal @2xl:table-cell">Network</th>
      <th class="w-24 py-1.5 text-end font-normal">Outcome</th>
    </tr>
  </thead>
  <tbody>
    {#each rows as { e, n }, i (i)}
      <tr class="border-b border-border/60 last:border-0">
        <td class="py-2 text-muted-foreground tabular-nums" title={new Date(e.ts).toLocaleString()}>{ago(e.ts)}</td>
        <td class="py-2 pe-3 text-pretty">{actionName(e.event_action)}{#if n > 1}<span class="text-muted-foreground tabular-nums">, {n} times</span>{/if}</td>
        {#if located}<td class="hidden py-2 pe-3 @md:table-cell">
          <span class="flex min-w-0 items-center gap-2">
            {#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />{/if}
            {#if place(e)}<span class="truncate" title={place(e)}>{place(e)}</span>{:else}<span class="text-muted-foreground">Unknown</span>{/if}
          </span>
        </td>{/if}
        <td class="hidden truncate py-2 pe-3 text-muted-foreground @2xl:table-cell" title={e.org}>{e.org || e.ip || ""}</td>
        <td class="py-2 text-end {POLICY[e.event_outcome]?.[1] ?? 'text-muted-foreground'}">{POLICY[e.event_outcome]?.[0] ?? ""}</td>
      </tr>
    {/each}
  </tbody>
</table>
</div>
