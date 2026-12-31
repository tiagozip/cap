<script>
import { botName, namedBotId } from "../../../../src/policy/bots.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Button, Icon } from "../../components/cap/index.js";
import { agentName, catalog } from "../../lib/catalog.svelte.js";
import { latency } from "../../lib/format.js";
import { pageHref } from "../../lib/state.svelte.js";
import { entityHover } from "../../views/accounts/entity/hover.svelte.js";
import { guiseName } from "../../views/bots/bots.js";
import Creature from "../../views/bots/Creature.svelte";
import { isFlagged } from "../../views/events/labels.js";
import { ruleDraft } from "../../views/rules/draft.svelte.js";
import Dial from "./Dial.svelte";
import Panel from "./Panel.svelte";
import SignalRow from "./SignalRow.svelte";
import { LINK } from "./styles.js";

let {
  event: e,
  siteKey,
  story = null,
  timedOut = false,
  fix = null,
  bot = null,
  botHeld = false,
  scores = [],
  line = null,
  signals = [],
  metrics = [],
  onfilter,
  buttons,
} = $props();

const range = $derived(Date.now() - e.ts > 6 * 86_400_000 ? "range=90d&" : "");
const botHref = $derived(pageHref(`/keys/${siteKey}/bots?${range}bot=${bot}`));
const rank = (s) => {
  if (s.strength === "strong" || s.w >= 40 || namedBotId([s.id])) return 0;
  if (s.w >= 15) return 1;
  return s.w == null && s.strength !== "weak" ? 2 : 3;
};
const evidence = $derived(signals.toSorted((a, b) => rank(a) - rank(b)));
const confidence = $derived(
  [
    e.agent_confidence &&
      `${e.agent_confidence.charAt(0).toUpperCase()}${e.agent_confidence.slice(1)} confidence`,
    e.agent_verified && "signature verified",
  ]
    .filter(Boolean)
    .join(", "),
);
const COLORS = {
  block: "var(--destructive)",
  flagged: "var(--warning)",
};
const ringColor = $derived(
  COLORS[isFlagged(e) ? "flagged" : e.outcome] ?? "var(--chart-plain)",
);
const strong = (s) => rank(s) === 0;
const headline = $derived(
  timedOut
    ? "Nobody solved this challenge within 15 minutes."
    : !story && bot
      ? `This is ${botName(bot)}.`
      : !story && e.agent
        ? `This is ${agentName(e.agent)}.`
        : !story && e.type === "redeem" && e.outcome === "pass" && e.solve_ms
          ? `Solved in ${latency(e.solve_ms)}`
          : "",
);
</script>

{#snippet toRule(id, name)}<a class={LINK} href={pageHref(`/keys/${siteKey}/protection`)} {@attach entityHover("rule", id, { siteKey })} onclick={() => (ruleDraft.edit = id)}>{name}</a>{/snippet}

{#snippet ring([name, about, value], size)}
  <span class="flex shrink-0 flex-col items-center gap-1.5" title={line && name === "Bot" ? `${about}. Blocks at ${line}.` : about}>
    <Dial parts={[{ id: name, share: value, color: ringColor }]} text={value} {size} stroke={6} mark={name === "Bot" ? line : null} label="{name} risk {value} of 100{line && name === 'Bot' ? `, blocks at ${line}` : ''}" />
    <span class="text-xs text-muted-foreground" aria-hidden="true">{name} risk</span>
  </span>
{/snippet}

{#snippet title()}
  {#if headline}{headline}{:else if story}{story.before}{#if story.rule}{@render toRule(story.rule, story.label)}{:else if story.to}<a class={LINK} href={pageHref(`/keys/${siteKey}/${story.to.tab}?${story.to.query}`)}>{story.label}</a>{/if}{story.after ?? ""}{/if}
{/snippet}

<section aria-label="Decision">
  <div class="flex items-center gap-4">
    {#if scores.length === 1}{@render ring(scores[0], 76)}{/if}
    <div class="min-w-0 flex-1">
      {#if headline || story}<p class="text-base leading-6 font-medium text-pretty">{@render title()}</p>{/if}
      <div class="flex flex-wrap items-center gap-x-1 gap-y-2 not-first:mt-3">
        {#if fix}<Button needs="rules" size="sm" title={fix.title} aria-busy={fix.busy} onclick={fix.run}>{fix.text}</Button>{/if}
        {@render buttons?.()}
      </div>
    </div>
  </div>
  {#if scores.length > 1}
    <div class="mt-5 flex gap-8">{#each scores as s (s[0])}{@render ring(s, 64)}{/each}</div>
  {/if}
  {#if bot || e.agent || evidence.length || metrics.length}
    <div class="mt-5"><Panel title="Signals" flush>
    <ul>
      {#if bot}
        <li class="grid min-h-12 px-2 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3">
          <Creature id={bot} size={28} blocked={botHeld} />
          <span class="min-w-0">
            <a class="font-medium {LINK}" href={botHref} {@attach entityHover("bot", bot, { siteKey })}>{botName(bot)}</a>
            <span class="block truncate text-muted-foreground">Claimed to be {guiseName(e)}</span>
          </span>
          {#if botHeld}<span class="flex items-center gap-1 font-medium text-destructive"><Icon name="ban" size={13} />Blocked</span>{/if}
        </li>
      {:else if e.agent}
        <SignalRow id="agent:{e.agent}" {siteKey} title={agentName(e.agent)} sub={confidence} strong {onfilter}>
          {#snippet mark()}<AgentIcon id={e.agent} size={24} />{/snippet}
        </SignalRow>
      {/if}
      {#each evidence as s (s.id)}
        <SignalRow id={s.id} {siteKey} title={s.text} sub={s.detail ? `${s.detail.charAt(0).toUpperCase()}${s.detail.slice(1)}` : ""} {onfilter}>
          {#snippet mark()}
            {#if s.w != null}<Dial parts={[{ id: s.id, share: s.w, color: ringColor }]} text={s.w} size={28} label="Adds up to {s.w} risk" />{:else}<span class="grid size-7 place-items-center rounded-full {strong(s) ? 'bg-destructive/12 text-destructive' : 'bg-muted text-muted-foreground'}"><Icon name={s.id.startsWith("rule:") ? "rules" : strong(s) ? "alert" : "flag"} size={14} /></span>{/if}
          {/snippet}
        </SignalRow>
      {/each}
      {#each metrics as m (m.id)}
        <li class="grid min-h-10 px-2 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3">
          <span class="flex justify-center"><span class="grid size-7 place-items-center rounded-full bg-muted text-muted-foreground"><Icon name="activity" size={14} /></span></span>
          <a class="min-w-0 text-pretty {LINK}" href={pageHref(`/keys/${siteKey}/metrics`)}>{catalog.fields[`metric:${m.metric}`]?.label ?? m.metric}</a>
          <span class="font-medium tabular-nums">{m.value}</span>
        </li>
      {/each}
    </ul>
    </Panel></div>
  {/if}
</section>
