<script>
import { Icon, Tag } from "../../components/cap/index.js";
import { compact } from "../../lib/format.js";
import { whenNear } from "../../lib/near.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import Creature from "../bots/Creature.svelte";
import Choice from "./Choice.svelte";
import { eventsHref } from "./details/details.svelte.js";
import { tapHint, weekHint } from "./hint.svelte.js";
import RowMenu from "./RowMenu.svelte";
import TimeLeft from "./TimeLeft.svelte";
import ToolBadge from "./ToolBadge.svelte";

let { row, settings, hidden = false, eager = false, move } = $props();
let reached = $state(false);
const drawn = $derived(reached || eager);
let expanded = $state(false);
const panel = $props.id();
const events = $derived(eventsHref(row));
const about = $derived(
  `${row.estimated ? "Estimated matches" : "Matches"} in the past 7 days`,
);
const week = $derived(weekHint(about, row.week));
</script>

<li id="row-{row.id}" transition:move {hidden} class="relative -mx-2 px-2 [contain-intrinsic-size:auto_51px] {eager ? '' : '[content-visibility:auto]'}" {@attach !reached && whenNear(() => (reached = true))}>
{#if drawn}
<div class="flex min-h-12 items-center gap-x-3 gap-y-2 py-2 max-[52rem]:flex-wrap max-[52rem]:gap-x-2">
  <div class="flex min-w-0 flex-1 {row.note || row.pieces || row.misfire ? 'items-start' : 'items-center'} gap-2.5 text-sm max-[52rem]:basis-full">
    {#if row.bot}
      <span class="flex shrink-0"><Creature id={row.bot} size={20} /></span>
    {/if}
    <div class="flex min-w-0 flex-col gap-0.5" title={(row.tip ?? row.hover) || undefined}>
      <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
        {#if row.agent}
          <ToolBadge name={row.title} agent={row.agent} strong />
        {:else if row.settings}
          <button type="button" class="flex cursor-pointer items-center gap-1.5 rounded-sm text-start font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={expanded} aria-controls={panel} onclick={() => (expanded = !expanded)}>{row.title}<Icon name="down" size={14} class="text-muted-foreground chevron {expanded ? 'rotate-180' : ''}" /></button>
        {:else if row.href}
          <a href={pageHref(row.href)} class="rounded-sm font-medium text-pretty outline-none [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{row.title}</a>
        {:else if row.open}
          <button type="button" class="cursor-pointer rounded-sm text-start font-medium text-pretty outline-none [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onpointerenter={row.warm} onclick={row.open}>{row.title}</button>
        {:else}
          <span class="font-medium text-pretty [overflow-wrap:anywhere]">{row.title}</span>
        {/if}
        {#if row.tag}<Tag tone="warning">{row.tag}</Tag>{/if}
        {#if row.expires}<TimeLeft at={row.expires} />{/if}
        {#if row.changed}<span class="size-1.5 shrink-0 rounded-full bg-brand"><span class="sr-only">Unsaved change</span></span>{/if}
      </span>
      {#if row.pieces}
        <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 {row.pieces[0]?.tool ? 'gap-y-1.5 pt-1' : 'gap-y-0.5'} text-[13px]/5 text-muted-foreground">
          {#each row.pieces as piece, i (i)}
            {#if piece.tool}<ToolBadge name={piece.tool} />
            {:else if piece.text}
              <svelte:element this={piece.id ? "a" : "span"} href={piece.id ? pageHref(`/keys/${app.key.siteKey}/lists/${encodeURIComponent(piece.id)}`) : undefined} title={piece.id ? undefined : piece.text} {@attach piece.id && entityHover("list", piece.id)} class="flex h-[18px] max-w-full min-w-0 items-center gap-1 rounded-[5px] bg-muted px-1 {piece.value ? 'text-foreground' : ''} {piece.id ? 'outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-accent' : ''}">{#if piece.icon}<Icon name={piece.icon} size={12} class="shrink-0 text-muted-foreground" />{/if}<span class="truncate">{piece.text}</span></svelte:element>
            {:else}<span>{piece}</span>{/if}
          {/each}
        </span>
      {:else if row.note}<span class="line-clamp-2 text-[13px] text-pretty text-muted-foreground [overflow-wrap:anywhere]" title={row.note}>{row.note}</span>{/if}
      {#if row.misfire}<button type="button" class="flex w-fit cursor-default items-center gap-1 rounded-sm text-start text-[13px] text-warning-ink outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-description={row.misfire.title} {@attach tapHint(row.misfire.text, row.misfire.tip ?? row.misfire.title)}><Icon name="alert" size={14} class="shrink-0" />{row.misfire.text}</button>{/if}
    </div>
  </div>
  <span class="w-14 shrink-0 text-end text-[13px] text-muted-foreground tabular-nums max-[52rem]:me-auto max-[52rem]:w-auto max-[52rem]:text-start" title={row.week ? undefined : about}>
    {#if row.count && (row.seen || row.filter)}
      <a
        href={row.seen ? pageHref(row.seen) : events}
        class="-my-1 inline-block rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
        aria-label="{compact(row.count)} matches, {row.seen ? 'see who' : 'open in Events'}"
        {@attach week}
      >{compact(row.count)}</a>
    {:else if row.count}
      <button type="button" class="-my-1 cursor-default rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="{row.title}, {compact(row.count)} in the past 7 days" {@attach week}>{compact(row.count)}</button>
    {:else if row.count === 0}
      <span class="text-faint-foreground">0</span>
    {/if}
  </span>
  <Choice value={row.value} options={row.options} label="What to do with {row.title}" why={row.why} about={row.about} factor={row.factor} points={row.points} disabled={row.disabled} onpick={(v) => v !== row.value && row.set(v)} />
  <RowMenu {row} {events} />
</div>
<Unfold open={!!row.settings && expanded} id={panel}><div class="mb-3 rounded-lg bg-muted/60 px-3.5 py-1.5">{@render settings(row.settings)}</div></Unfold>
{:else}
<div class="flex min-h-[50px] items-center text-sm font-medium">{row.title}</div>
{/if}
</li>
