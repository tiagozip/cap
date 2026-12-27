<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { More } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { ruleLabel } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import { readyOnRest } from "../../polish/event-detail/known.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import NetworkLogo from "../events/NetworkLogo.svelte";
import {
  ANSWERS,
  CHANGE_FLAGS,
  eventName,
  isSignal,
  signalName,
} from "../explore/fields.js";
import Avatar from "./Avatar.svelte";
import { entityHover } from "./entity/hover.svelte.js";
import { rowPress } from "./entity/row-press.js";
import Pawprint from "./Pawprint.svelte";
import {
  clock,
  describeEvents,
  deviceName,
  foldAt,
  lengthText,
  scoresVary,
  sessionsOf,
  shortWhen,
  userDetail,
  userName,
} from "./profile.js";
import TopRisk from "./TopRisk.svelte";

let {
  rows,
  by = "fp",
  siteKey,
  onopen,
  ruled = true,
  onolder = null,
  busy = false,
} = $props();

let opened = $state(new Set());
let everything = $state(false);
const LIMIT = 8;

const sessions = $derived(
  sessionsOf(rows, by).map((s) => {
    const list = s.events;
    const first = list.at(-1);
    const count = (fn) => list.filter(fn).length;
    const ips = [...new Set(list.map((e) => e.ip).filter(Boolean))];
    const signals = new Map();
    for (const e of list)
      for (const f of e.flags ?? [])
        if (isSignal(f)) signals.set(f, (signals.get(f) ?? 0) + 1);
    const changes = CHANGE_FLAGS.filter((f) => first.flags?.includes(f));
    const max = (k) => {
      const v = list.map((e) => e[k]).filter((x) => x != null);
      return v.length ? Math.max(...v) : null;
    };
    const bots = list.map((e) => e.score).filter((x) => x != null);
    return {
      ...s,
      first,
      latest: list[0],
      what: describeEvents(list),
      challenged: count((e) => e.outcome === "challenge"),
      denied: count((e) => e.outcome === "block"),
      succeeded: count((e) => String(e.action).includes(":succeeded")),
      ips,
      changes,
      signals: [...signals]
        .filter(([f]) => !changes.includes(f))
        .sort((a, b) => b[1] - a[1])
        .map(([f]) => f),
      ato: max("risk_ato"),
      abuse: max("risk_abuse"),
      bot: bots.length ? Math.round(Math.max(...bots) * 100) : null,
    };
  }),
);

const shown = $derived(
  everything ? sessions : sessions.slice(0, foldAt(sessions.length, LIMIT)),
);
const folded = $derived(shown.length < sessions.length);
const more = () => {
  const wasFolded = folded;
  everything = true;
  if (!wasFolded) onolder();
};
const keep = $derived({
  where: new Set(shown.flatMap((s) => s.ips)).size > 1,
  signals: shown.some((s) => s.changes.length + s.signals.length),
  risk: scoresVary(shown),
  who: by !== "fp" || shown.some((s) => s.first.fp),
});

const cols = $derived(
  [
    "1.5rem",
    "10.5rem",
    "minmax(0,15rem)",
    keep.who && "minmax(0,1fr)",
    keep.where && "minmax(0,1fr)",
    keep.signals && "minmax(0,1fr)",
    keep.risk && "auto",
  ]
    .filter(Boolean)
    .join(" "),
);
const midCols = $derived(
  [
    "1.5rem",
    "8rem",
    "minmax(0,1fr)",
    keep.who && "minmax(0,1fr)",
    keep.where && "minmax(0,1fr)",
    keep.risk && "auto",
  ]
    .filter(Boolean)
    .join(" "),
);
const tightCols = $derived(
  ["1.5rem", "7rem", "minmax(0,1fr)", "minmax(0,1.3fr)", keep.risk && "auto"]
    .filter(Boolean)
    .join(" "),
);

const toggle = (id) => {
  const next = new Set(opened);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  opened = next;
};

const place = (e) =>
  e.country
    ? [e.city, countryName(e.country) || e.country].filter(Boolean).join(", ")
    : "Unknown location";

const labelOf = (e) => e.label ?? accountLabels[e.account];
</script>

{#snippet ipText(ips)}
  {#if ips.length === 1}
    <a href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(ips[0])}`)} class="shrink-0 rounded-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline" {@attach entityHover("ip", ips[0], { siteKey })}>{ips[0]}</a>
  {:else}
    <span class="shrink-0 tabular-nums" title={ips.join(", ")}>{ips.length} IPs</span>
  {/if}
{/snippet}

{#snippet connection(e, ips)}
  <span class="flex min-w-0 flex-col @max-3xl:flex-row @max-3xl:flex-wrap @max-3xl:items-center @max-3xl:gap-x-3">
    {#if e.country}
      <span class="flex min-w-0 items-center gap-1.5 text-[13px]">
        {#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-3 w-4 shrink-0 rounded-[2px]" />{/if}
        <span class="truncate" title={place(e)}>{place(e)}</span>
      </span>
    {/if}
    <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {#if e.asn}<NetworkLogo asn={e.asn} />{/if}
      {#if e.asn_org}<span class="truncate @max-4xl:hidden" {@attach entityHover("network", e.asn, { siteKey, known: { org: e.asn_org, country: e.country } })}>{e.asn_org}</span>{/if}
      {@render ipText(ips)}
    </span>
  </span>
{/snippet}

{#snippet who(e)}
  {#if by === "fp"}
    <Pawprint device={e} href={pageHref(`/keys/${siteKey}/devices/${e.fp}`)} />
  {:else if !e.account}
    <span class="text-[13px] text-muted-foreground">No account</span>
  {:else}
    <a href={pageHref(`/keys/${siteKey}/users/${e.account}`)} class="flex min-w-0 items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:[&_.name]:underline">
      <Avatar text={labelOf(e)} account={e.account} />
      <span class="flex min-w-0 flex-col">
        <span class="name truncate text-[13px]" {@attach entityHover("user", e.account, { siteKey })}>{userName(labelOf(e), e.account)}</span>
        {#if userDetail(labelOf(e), e.account)}<span class="truncate text-xs text-muted-foreground @max-3xl:hidden">{userDetail(labelOf(e), e.account)}</span>{/if}
      </span>
    </a>
  {/if}
{/snippet}

<More more={folded || !!onolder} label={folded ? `Show all ${sessions.length} sessions` : "Load older events"} {busy} roll={folded} onmore={more}>
<ol class="@container flex flex-col" aria-label="Sessions, newest first">
  {#each shown as s (s.id)}
    {@const open = opened.has(s.id)}
    {@const names = [...s.changes, ...s.signals].map(signalName)}
    <li class="border-t border-border/60 {ruled ? 'first:border-border' : 'first:border-t-0'}">
      <div {@attach rowPress} class="session grid cursor-pointer grid-cols-(--cols) items-center gap-x-4 py-2.5 @max-3xl:items-start @max-3xl:gap-y-1 @max-4xl:grid-cols-(--mid) @max-3xl:grid-cols-(--tight) @max-md:grid-cols-[1.5rem_minmax(0,1fr)] @max-md:items-start @max-md:gap-y-0.5" style:--cols={cols} style:--mid={midCols} style:--tight={tightCols}>
        <button type="button" data-open class="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-expanded={open} aria-controls="session-{s.id}" aria-label="{open ? 'Hide' : 'Show'} the {s.events.length} events in this session" onclick={() => toggle(s.id)}>
          <Icon name="right" size={14} class="chevron {open ? 'rotate-90' : ''}" />
        </button>
        <span class="flex min-w-0 flex-col @max-3xl:row-span-2 @max-md:row-span-1 @max-md:col-start-2 @max-md:flex-row @max-md:gap-1.5">
          <span class="text-[13px] tabular-nums">{shortWhen.format(s.from)}</span>
          <span class="text-xs text-muted-foreground tabular-nums">{s.to - s.from < 60_000 ? "" : `${lengthText(s.to - s.from)}`}</span>
        </span>
        <button type="button" class="flex min-w-0 cursor-pointer flex-col rounded-sm text-start outline-none @max-3xl:row-span-2 @max-md:row-span-1 @max-md:col-start-2 focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={open} aria-controls="session-{s.id}" onclick={() => toggle(s.id)}>
          <span class="truncate text-[13px] first-letter:uppercase">{s.what}</span>
          <span class="line-clamp-2 text-xs text-pretty text-muted-foreground tabular-nums">
            {#if s.denied}<span class="text-destructive">{compact(s.denied)} of {compact(s.events.length)} {s.events.length === 1 ? "event" : "events"} blocked</span>{/if}{#if s.denied && s.challenged}{", "}{/if}{#if s.challenged}<span class="text-warning-ink">{compact(s.challenged)} asked for a code</span>{/if}{#if !s.denied && !s.challenged}All allowed{/if}{#if s.succeeded && (s.denied || s.challenged)}{`, ${compact(s.succeeded)} allowed`}{/if}
          </span>
        </button>
        {#if keep.who}<span class="min-w-0 text-sm @max-3xl:col-start-4 @max-3xl:row-start-1 @max-md:col-start-2 @max-md:row-start-auto">{@render who(s.first)}</span>{/if}
        {#if keep.where}<span class="min-w-0 @max-3xl:col-start-4 @max-3xl:row-start-2 @max-md:col-start-2 @max-md:row-start-auto">{@render connection(s.first, s.ips)}</span>{/if}
        {#if keep.signals}<span class="flex min-w-0 flex-col text-xs text-muted-foreground @max-4xl:hidden" title={names.join(", ")}>
          {#if names.length}
            <span class="truncate {s.changes.length ? 'text-warning-ink' : 'text-foreground'}">{names[0]}</span>
            {#if names.length === 2}<span class="truncate {s.changes.length > 1 ? 'text-warning-ink' : 'text-foreground'}">{names[1]}</span>
            {:else if names.length > 2}<span class="tabular-nums">and {names.length - 1} more</span>{/if}
          {:else}<span class="text-faint-foreground">No signals</span>{/if}
        </span>{/if}
        {#if keep.risk}<span class="flex items-center justify-end @max-3xl:row-span-2 @max-3xl:col-start-5 @max-3xl:row-start-1 @max-md:hidden">
          <TopRisk scores={{ ato: s.ato, abuse: s.abuse, bot: s.bot }} class="@max-3xl:w-auto" label="@max-3xl:sr-only" />
        </span>{/if}
      </div>
      <Unfold {open} id="session-{s.id}">
        <ul class="mb-2 ms-10 flex flex-col border-s border-border ps-3 max-sm:ms-3">
          {#each s.events as e (e.id)}
            {@const [word, tone] = ANSWERS[e.outcome] ?? ["", ""]}
            <li>
              <button type="button" class="trail -mx-2 grid w-[calc(100%+1rem)] cursor-pointer grid-cols-[4.25rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-4 rounded-md px-2 py-1.5 text-start text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring @max-2xl:grid-cols-[4.25rem_minmax(0,1fr)_auto] [@media(hover:hover)]:hover:bg-nav-hover" title="Open this event" {@attach readyOnRest(siteKey, e.id)} onclick={() => onopen(e.id)}>
                <span class="whitespace-nowrap text-muted-foreground tabular-nums">{clock.format(e.ts)}</span>
                <span class="truncate">{eventName(e)}</span>
                <span class="truncate text-xs @max-2xl:hidden" title={e.rule ? `${word} by ${ruleLabel(e.rule)}` : word}><span class={tone}>{word}</span>{#if e.rule}<span class="text-muted-foreground">{" "}by {ruleLabel(e.rule)}</span>{/if}</span>
                <span class="truncate text-xs text-muted-foreground tabular-nums @max-2xl:hidden">{by === "fp" ? e.ip : `${e.fp ? pawName(e.fp) : deviceName(e)}, ${e.ip}`}</span>
                <TopRisk scores={{ ato: e.risk_ato, abuse: e.risk_abuse, bot: e.score == null ? null : Math.round(e.score * 100) }} class="max-sm:w-auto" label="max-sm:hidden" />
              </button>
            </li>
          {/each}
        </ul>
      </Unfold>
    </li>
  {/each}
</ol>
</More>

<style>
  .session {
    position: relative;
    isolation: isolate;
  }

  .session::before {
    position: absolute;
    inset: 0 -0.5rem;
    z-index: -1;
    border-radius: 0.375rem;
    background: var(--nav-hover);
    opacity: 0;
    content: "";
    transition: opacity var(--speed-highlight-out) var(--ease-out-quad);
  }

  @media (hover: hover) {
    .session:hover::before {
      opacity: 1;
      transition-duration: var(--speed-highlight-in);
    }
  }
</style>
