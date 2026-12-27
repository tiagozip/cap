<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { ago, compact } from "../../lib/format.js";
import { entityHover } from "../accounts/entity/hover.svelte.js";

let { rows, href } = $props();

const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-x-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4rem_4.5rem_4.5rem_8rem_3.5rem_5rem]";
const bad = (r) => (r.n ? Math.min(1, (r.flagged + r.blocked) / r.n) : 0);
const percent = (s) => (s && s < 0.01 ? "<1%" : `${Math.round(s * 100)}%`);
</script>

{#if !rows.length}
  <p class="m-auto max-w-72 py-8 text-center text-sm text-balance text-muted-foreground">No browser showed up from three or more IP addresses in this period.</p>
{:else}
  <div class="@container -mt-1.5 flex flex-col">
    <div class="{COLUMNS} min-h-7 border-b border-border text-xs text-muted-foreground *:text-end" aria-hidden="true">
      <span class="text-start!">Browser</span>
      <span class="text-start! @max-2xl:hidden">Client</span>
      <span>IPs</span>
      <span class="@max-2xl:hidden">Networks</span>
      <span class="@max-2xl:hidden">Countries</span>
      <span class="@max-2xl:hidden">Flagged or blocked</span>
      <span>Events</span>
      <span class="@max-2xl:hidden">Last seen</span>
    </div>
    <ul class="flex flex-col divide-y divide-border/60">
      {#each rows as r, i (i)}
        {@const share = bad(r)}
        <li>
          <a
            href={href([`fp:${r.fp}`])}
            class="trail touch {COLUMNS} -mx-2 min-h-9 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
          >
            <span class="truncate" {@attach entityHover("device", r.fp, { known: { browser: r.browser, os: r.os } })}>{pawName(r.fp)}</span>
            <span class="truncate text-muted-foreground @max-2xl:hidden">{r.browser || "Unknown"} on {r.os || "unknown"}</span>
            <span class="text-end font-medium tabular-nums">{r.ips}<span class="sr-only"> IPs</span></span>
            <span class="text-end text-muted-foreground tabular-nums @max-2xl:hidden">{r.networks}<span class="sr-only"> networks</span></span>
            <span class="text-end text-muted-foreground tabular-nums @max-2xl:hidden">{r.countries}<span class="sr-only"> countries</span></span>
            <span class="text-end tabular-nums @max-2xl:hidden {share >= 0.25 ? 'font-medium text-destructive' : 'text-muted-foreground'}">{percent(share)}<span class="sr-only"> flagged or blocked</span></span>
            <span class="text-end font-medium tabular-nums">{compact(r.n)}<span class="sr-only"> events</span></span>
            <span class="text-end text-muted-foreground tabular-nums @max-2xl:hidden">{ago(r.last)}</span>
          </a>
        </li>
      {/each}
    </ul>
  </div>
{/if}
