<script>
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";

let { locations = [], countries = [], onpick } = $props();

const worldMap = import("../activity/WorldMap.svelte");

const values = $derived(Object.fromEntries(countries.map((c) => [c.v, c.n])));
const points = $derived(
  locations.map((l) => ({
    lat: l.lat,
    lon: l.lon,
    n: l.n,
    country: l.country,
    name: l.city || l.country,
  })),
);
const places = $derived(
  countries.map((c) => ({
    ...c,
    cities: locations
      .filter((l) => l.country === c.v && l.city)
      .map((l) => l.city),
  })),
);
</script>

{#if !countries.length && !locations.length}
  <p class="py-8 text-center text-sm text-muted-foreground">No locations in this range. They show up once Cap can place the IPs, through GeoIP headers or a database.</p>
{:else}
  <div class="@container"><div class="grid items-start gap-x-8 gap-y-4 {countries.length > 1 ? '@2xl:grid-cols-[minmax(0,1fr)_15rem]' : ''}">
    {#if countries.length > 1}<div class="min-w-0">
      {#await worldMap then { default: WorldMap }}
        <WorldMap {values} {points} describe={(code) => `${compact(values[code] ?? 0)} events`} onpick={onpick} />
      {/await}
    </div>{/if}
    <ul class="flex flex-col {countries.length > 1 ? '' : 'max-w-md'}" aria-label="Countries, most events first">
      {#each places as p (p.v)}
        {@const sub = [p.cities.join(", "), p.last ? ago(p.last) : ""].filter(Boolean).join(", ")}
        <li>
          <button type="button" class="trail -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover" title="Show events from {countryName(p.v) || p.v} in Explore" onclick={() => onpick(p.v)}>
            {#if flagUrl(p.v)}<img src={flagUrl(p.v)} alt="" class="h-3 w-4 shrink-0 rounded-[2px]" />{/if}
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-[13px]">{countryName(p.v) || p.v}</span>
              {#if sub}<span class="truncate text-xs text-muted-foreground" title={p.cities.join(", ")}>{sub}</span>{/if}
            </span>
            <span class="flex shrink-0 flex-col items-end text-[13px] tabular-nums">
              <span>{compact(p.n)}</span>
              {#if p.failed}<span class="text-xs text-destructive">{compact(p.failed)} failed</span>{/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </div></div>
{/if}
