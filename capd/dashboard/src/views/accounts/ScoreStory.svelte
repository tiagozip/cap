<script>
import Icon from "../../components/Icon.svelte";
import { fullFmt } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { actionName, POLICY, signalName } from "../explore/fields.js";
import { SCORE_MEANINGS, SCORES, scoreTone } from "./profile.js";

let {
  explain,
  scores,
  kind = "user",
  rules = {},
  rangeLong,
  onopen,
} = $props();

const LIMIT = 6;

const place = (m) =>
  [m.city, m.country && (countryName(m.country) || m.country)]
    .filter(Boolean)
    .join(", ");

const shortFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const evidence = (m) => {
  const where = [place(m), m.org].filter(Boolean).join(", ");
  const answer = POLICY[m.outcome];
  return [
    m.action && ["Event", actionName(m.action)],
    where && ["From", where],
    answer && [
      "Decision",
      answer[0],
      answer[1],
      m.rule && (rules[m.rule] ?? m.rule),
    ],
  ].filter(Boolean);
};

const moment = $derived(
  SCORES.every(([id]) => !explain?.[id]?.latest?.factors?.length) &&
    SCORES.some(
      ([id]) =>
        explain?.[id]?.peak?.factors?.length && explain[id].peak.value >= 40,
    )
    ? "peak"
    : "latest",
);

const rows = $derived.by(() => {
  const byFlag = new Map();
  for (const [id] of SCORES)
    for (const f of explain?.[id]?.[moment]?.factors ?? []) {
      const row = byFlag.get(f.flag) ?? { flag: f.flag, weights: {}, top: 0 };
      row.weights[id] = f.weight;
      row.top = Math.max(row.top, f.weight);
      byFlag.set(f.flag, row);
    }
  return [...byFlag.values()].sort((a, b) => b.top - a.top);
});

const newest = $derived(
  SCORES.map(([id]) => explain?.[id]?.latest)
    .filter(Boolean)
    .sort((a, b) => b.ts - a.ts)[0],
);
const source = $derived(
  moment === "peak" ? (explain.account_takeover?.peak ?? newest) : newest,
);

const quietBot = $derived(
  !!explain?.bot?.latest && !explain.bot.latest.factors.length,
);

const proof = $derived(SCORES.some(([id]) => explain?.[id]?.latest?.proof));

const peaks = $derived(
  moment === "latest"
    ? SCORES.flatMap(([id, label]) => {
        const pair = explain?.[id] ?? {};
        return pair.peak && pair.latest && pair.peak.value > pair.latest.value
          ? [{ id, label, value: pair.peak.value, at: pair.peak }]
          : [];
      })
    : [],
);

let expanded = $state(false);
const shown = $derived(expanded ? rows : rows.slice(0, LIMIT));
</script>

{#snippet when(m)}
  <button type="button" class="inline-flex h-6 cursor-pointer items-center rounded-sm tabular-nums underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground" title="Open this event, {fullFmt.format(new Date(m.ts))}" onclick={() => onopen(m.source ?? m.id)}>{shortFmt.format(new Date(m.ts))}</button>
{/snippet}

<div class="flex flex-col gap-3">
  {#if rows.length}
    <table class="w-full text-[13px]">
      <caption class="sr-only">Signals behind each score, with their weight from 0 to 100</caption>
      <thead>
        <tr class="text-xs text-muted-foreground">
          <th scope="col" class="pb-1.5 text-left font-normal">Signal</th>
          {#each SCORES as [id, label] (id)}
            {@const value = moment === "peak" ? (explain?.[id]?.peak?.value ?? null) : (scores?.[id]?.latest ?? explain?.[id]?.latest?.value ?? null)}
            <th id="why-{id}" scope="col" class="w-14 scroll-mt-20 pb-1.5 text-right font-normal sm:w-24" title={SCORE_MEANINGS[kind][id]}><span class="max-sm:block">{label}</span> <span class="tabular-nums {scoreTone(value)}">{value ?? ""}</span></th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each shown as row (row.flag)}
          <tr class="border-t border-border/60">
            <td class="py-1.5 pr-3"><a href={pageHref(`/keys/${app.key.siteKey}/signals/${row.flag.slice(row.flag.indexOf(':') + 1)}`)} class="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" title="Open {signalName(row.flag)}">{signalName(row.flag)}</a></td>
            {#each SCORES as [id] (id)}
              <td class="py-1.5 text-right tabular-nums {row.weights[id] == null ? 'text-faint-foreground' : ''}">{row.weights[id] ?? "0"}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if rows.length > LIMIT}
      <button type="button" class="-mt-1 flex h-7 items-center gap-1 self-start rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>{expanded ? "Show fewer" : `Show all ${rows.length}`}<Icon name={expanded ? "up" : "down"} size={12} /></button>
    {/if}
  {:else}
    <p id="why-account_takeover" class="scroll-mt-20 text-[13px] text-muted-foreground">No signal fired on the latest event{rangeLong ? ` in ${rangeLong}` : ""}.</p>
  {/if}

  {#if source || peaks.length || quietBot || proof}
    <dl class="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-[13px]">
      {#if source}
        <dt class="text-muted-foreground">{moment === "peak" ? "Riskiest event" : "Latest event"}</dt>
        <dd class="min-w-0">{@render when(source)}</dd>
        {#each evidence(source) as [label, value, tone, rule] (label)}
          <dt class="text-muted-foreground">{label}</dt>
          <dd class="min-w-0 text-pretty"><span class={tone ?? ""}>{value}</span>{#if rule}{" by the rule "}<a href={pageHref(`/keys/${app.key.siteKey}/rules`)} class="rounded-sm underline decoration-current/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-current" title="Open rules">{rule}</a>{/if}</dd>
        {/each}
      {/if}
      {#each peaks as p (p.id)}
        <dt class="text-muted-foreground">{p.label} peak</dt>
        <dd class="min-w-0"><span class="font-medium tabular-nums {scoreTone(p.value)}">{p.value}</span><span class="text-muted-foreground">,</span>{" "}{@render when(p.at)}</dd>
      {/each}
      {#if quietBot}
        <dt class="text-muted-foreground">Bot score</dt>
        <dd class="min-w-0 text-muted-foreground">From the widget's check of the browser</dd>
      {/if}
      {#if proof}
        <dt class="text-muted-foreground">Owner proof</dt>
        <dd class="min-w-0 text-muted-foreground">Code passed, takeover cut to a quarter</dd>
      {/if}
    </dl>
  {/if}
</div>
