<script module>
import { nf } from "../../lib/locale.js";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
export const TOP_DIMS = [
  ["ip", "IP addresses"],
  ["fp", "Devices"],
  ["asn_org", "Networks"],
  ["city", "Cities"],
  ["origin", "Websites"],
  ["browser", "Browsers"],
  ["os", "Systems"],
  ["reason", "Why solves failed"],
  ["flag", "Risk signals"],
];
</script>

<script>
import { compact } from "../../lib/format.js";
import { flagUrl } from "../../lib/geo.js";
import { FILTER_LABELS, filterValueLabel } from "../../views/events/labels.js";
import NetworkLogo from "../../views/events/NetworkLogo.svelte";

let { data, dims = TOP_DIMS, limit = 8, onpick } = $props();

const flagOf = (field, r) =>
  flagUrl(field === "city" ? r.label : field === "country" ? r.value : "");
const pick = (field, r, hide) =>
  onpick(
    hide
      ? [`-${field}:${r.value}`]
      : [
          `${field}:${r.value}`,
          ...(field === "city" && r.label ? [`country:${r.label}`] : []),
        ],
  );
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const all = $derived(
  dims.map(([field, title]) => {
    const list = (data?.[field] ?? [])
      .filter((r) => r.value !== "" && r.value != null)
      .slice(0, limit);
    return {
      field,
      title,
      list,
      blocks:
        list.some((r) => r.blocked) && list.some((r) => r.blocked < r.n),
    };
  }),
);
const filled = $derived(all.filter((s) => s.list.length));
const sections = $derived(filled.length ? filled : all.slice(0, 3));
</script>

<div class="@container"><div class="grid gap-x-6 gap-y-7 @2xl:grid-cols-2 @4xl:grid-cols-3">
  {#each sections as s (s.field)}
    {@const top = Math.max(1, ...s.list.map((r) => r.n))}
    <section class="min-w-0" aria-label={s.title}>
      <h2 class="mb-1.5 flex px-2 text-xs font-medium text-muted-foreground">
        <span class="me-auto">{s.title}</span>
        {#if s.blocks}<span class="w-16 text-end">Blocked</span>{/if}
        <span class="w-12 text-end">Events</span>
      </h2>
      <ul class="flex flex-col gap-0.5">
        {#each s.list as r (`${r.value}|${r.label ?? ""}`)}
          {@const label = filterValueLabel(s.field, String(r.value))}
          {@const blocked = pct(r.blocked ?? 0, r.n)}
          <li>
            <button
              type="button"
              class="trail relative flex h-8 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
              title={["ip", "fp", "asn_org"].includes(s.field) ? undefined : `Show only events where ${FILTER_LABELS[s.field] ?? s.field} is ${label}. Shift-click to hide them instead.`}
              onclick={(e) => pick(s.field, r, e.shiftKey || e.altKey)}
            >
              <span class="absolute inset-y-0 start-0 rounded-md bg-foreground/[0.06]" style:width="{Math.max(1.5, (r.n / top) * 100)}%" aria-hidden="true"></span>
              {#if flagOf(s.field, r)}
                <img src={flagOf(s.field, r)} alt="" class="relative h-3.5 w-[18px] shrink-0 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="18" height="14" />
              {/if}
              {#if s.field === "asn_org" && r.label}
                <NetworkLogo asn={r.label} />
              {/if}
              <span class="relative min-w-0 truncate {s.field === 'ip' ? 'font-mono text-xs' : ''}" {@attach s.field === "asn_org" ? entityHover("network", r.label, { known: { org: r.value } }) : entityHover({ ip: "ip", fp: "device" }[s.field], r.value)}>{label}</span>
              <span class="relative ms-auto flex shrink-0 items-center">
                {#if s.blocks}
                  <span class="w-16 text-end text-xs tabular-nums {blocked >= 50 ? 'font-medium text-destructive' : 'text-muted-foreground'}" title={r.blocked ? `${nf.format(r.blocked)} blocked` : undefined}>{blocked ? `${blocked}%` : r.blocked ? "<1%" : ""}</span>
                {/if}
                <span class="w-12 text-end font-medium tabular-nums">{compact(r.n)}</span>
              </span>
            </button>
          </li>
        {:else}
          <li class="flex h-8 items-center justify-between px-2 text-sm text-muted-foreground">None yet<span class="tabular-nums" aria-hidden="true">0</span></li>
        {/each}
      </ul>
    </section>
  {/each}
</div></div>
