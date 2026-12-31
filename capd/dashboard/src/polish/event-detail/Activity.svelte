<script>
import { Icon, More } from "../../components/cap/index.js";
import { ago, compact, latency } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { groupSolves } from "../../views/events/labels.js";
import Dial from "./Dial.svelte";
import { readyOnRest } from "./known.js";
import { groupDecision, titleOf } from "./outcome.js";
import Panel from "./Panel.svelte";

let {
  event: e,
  siteKey,
  steps = [],
  related = [],
  ctx = null,
  onopen,
  onfilter,
} = $props();

const SHOWN = 6;
const BUSY = 20;
const DAY = 86_400_000;
const KINDS = [
  ["blocked", "Blocked", "var(--destructive)"],
  ["failed", "Failed", "var(--faint-foreground)"],
  ["flagged", "Flagged", "var(--warning)"],
  ["allowed", "Allowed", "var(--chart-plain)"],
];
const RISK = { Blocked: "var(--destructive)", Flagged: "var(--warning)" };

const seen = $derived(ctx?.activity);
const groups = $derived.by(() => {
  const mine = new Set([e.id, ...steps.map((x) => x.id)]);
  return groupSolves(
    (seen?.events ?? related)
      .filter((x) => !mine.has(x.id))
      .toSorted((a, b) => b.ts - a.ts),
  );
});
let all = $derived(e.id === "");
const site = $derived(e.origin ?? steps.find((x) => x.origin)?.origin);
const noteOf = (g) => {
  const x = g.events.find((y) => y.solve_ms != null);
  const away =
    g.client.origin && g.client.origin !== site ? `on ${g.client.origin}` : "";
  return [x?.outcome === "pass" && `in ${latency(x.solve_ms)}`, away]
    .filter(Boolean)
    .join(" ");
};
const nameOf = (g) =>
  g.timedOut
    ? "Challenge expired"
    : g.events.length > 1
      ? g.title
      : titleOf(g.main);

const daily = $derived(seen?.chart.step === DAY);
const tick = $derived(
  new Intl.DateTimeFormat(
    locale,
    daily
      ? { month: "short", day: "numeric", timeZone: "UTC" }
      : { hour: "numeric" },
  ),
);
const buckets = $derived(
  (seen?.chart.buckets ?? []).map((b) => ({
    ...b,
    total: KINDS.reduce((n, [id]) => n + b[id], 0),
  })),
);
const busiest = $derived(Math.max(...buckets.map((b) => b.total), 4));
const kinds = $derived(KINDS.filter(([id]) => buckets.some((b) => b[id])));
const figures = $derived(
  ctx?.ip
    ? [
        ["First seen", ago(ctx.ip.first)],
        ["Attempts, 24 hours", compact(seen?.day ?? 0)],
        [
          ctx.ip.visitors === 1 ? "Device" : "Devices",
          compact(ctx.ip.visitors),
        ],
        ctx.ip.avgSolve && ["Average solve", latency(ctx.ip.avgSolve)],
      ].filter(Boolean)
    : [],
);
const tipOf = (b) =>
  `${tick.format(new Date(b.b))}: ${
    KINDS.filter(([id]) => b[id])
      .map(([id, name]) => `${b[id]} ${name.toLowerCase()}`)
      .join(", ") || "nothing"
  }`;
</script>

{#snippet viewAll()}
  <button type="button" class="trail touch flex h-8 cursor-pointer items-center gap-1 rounded-[calc(var(--radius)-4px)] px-2.5 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover" onclick={() => onfilter(`ip:${e.ip}`)}>View all<Icon name="right" size={13} /></button>
{/snippet}

{#if figures.length || groups.length}
  <Panel title="Activity from this IP" flush aside={e.ip ? viewAll : undefined}>
    <div class="space-y-3 p-2">
      {#if figures.length}
        <dl class="flex flex-wrap justify-between gap-x-6 gap-y-3">
          {#each figures as [name, value] (name)}
            <div class="flex min-w-0 flex-col-reverse"><dt class="text-xs text-muted-foreground">{name}</dt><dd class="truncate text-base leading-6 font-semibold tabular-nums">{value}</dd></div>
          {/each}
        </dl>
      {/if}
      {#if seen?.chart.total >= BUSY}
        <div role="img" aria-label="{seen.chart.total} attempts in the {daily ? '30 days' : '24 hours'} up to this event">
          <div class="flex h-16 items-end gap-0.5">
            {#each buckets as b (b.b)}
              <span class="flex h-full flex-1 flex-col justify-end gap-px" title={tipOf(b)}>
                {#each KINDS as [id, , color] (id)}{#if b[id]}<span class="min-h-0.5 rounded-[2px]" style:height="{(b[id] / busiest) * 100}%" style:background={color}></span>{/if}{/each}
                {#if !b.total}<span class="h-0.5 rounded-[2px] bg-border"></span>{/if}
              </span>
            {/each}
          </div>
          <div class="mt-1.5 flex items-center justify-between gap-3 text-xs text-muted-foreground tabular-nums">
            <span>{tick.format(new Date(buckets[0].b))}</span>
            {#if kinds.length > 1}<span class="flex gap-3">{#each kinds as [id, name, color] (id)}<span class="flex items-center gap-1.5"><span class="size-2 rounded-[2px]" style:background={color}></span>{name}</span>{/each}</span>{/if}
            <span>{tick.format(new Date(buckets.at(-1).b))}</span>
          </div>
        </div>
      {/if}
    </div>
    {#if groups.length}
      <div class="mx-2 border-t border-border"></div>
      <More class="mt-1.5" more={!all && groups.length > SHOWN} label="Show {groups.length - SHOWN} more" onmore={() => (all = true)}>
        <ul>
          {#each all ? groups : groups.slice(0, SHOWN) as g (g.id)}
            {@const d = groupDecision(g)}
            {@const score = g.events.find((x) => x.score != null)?.score}
            <li>
              <button type="button" class="trail flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius)-4px)] px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/6" {@attach readyOnRest(siteKey, g.main.id)} onclick={() => onopen(g.main.id, g)}>
                <Icon name={d[2] ?? "minus"} size={14} class="shrink-0 {d[0] === 'Allowed' ? 'text-muted-foreground' : d[1]}" />
                <span class="min-w-0 flex-1 truncate">{nameOf(g)}<span class="sr-only">, {d[0]}</span>{#if noteOf(g)}{" "}<span class="text-muted-foreground">{noteOf(g)}</span>{/if}</span>
                <span class="shrink-0 text-muted-foreground tabular-nums">{ago(g.ts)}</span>
                <span class="flex w-10 shrink-0 items-center justify-end gap-1.5 tabular-nums">{#if score != null}<span title="Bot risk">{Math.round(score * 100)}</span><Dial parts={[{ id: "risk", share: Math.round(score * 100), color: RISK[d[0]] ?? "var(--chart-plain)" }]} size={14} stroke={2.5} />{/if}</span>
              </button>
            </li>
          {/each}
        </ul>
      </More>
    {/if}
  </Panel>
{/if}
