<script>
import { pawName } from "../../../../src/policy/pawname.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Checkbox, Icon, Table } from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import Avatar from "../accounts/Avatar.svelte";
import { deviceName } from "../accounts/profile.js";
import { GROUPS, POLICY, scoreTone, valueLabel } from "./fields.js";
import ValueMenu from "./ValueMenu.svelte";

let {
  rows,
  groupBy,
  rules = {},
  siteKey,
  sort = "events",
  busy = false,
  onfilter,
  onexclude,
  onsort,
  picked,
  pageState = "none",
  onpick,
  onpickpage,
} = $props();

const COUNTS = [
  ["events", "Events"],
  ["users", "Users", "account"],
  ["devices", "Devices", "fp"],
  ["ips", "IPs", "ip"],
];

const SCORES = [
  ["ato", "Takeover", "Latest takeover score. Click to sort."],
  ["abuse", "Abuse", "Latest abuse score. Click to sort."],
  ["bot", "Bot", "Latest bot score"],
];

const ACTIONS = [
  ["block", "blocked"],
  ["challenge", "asked for a code"],
  ["limit", "rate limited"],
  ["fail", "failed"],
];

const share = (n, total) => {
  const p = (n / Math.max(1, total)) * 100;
  return p < 1 ? "Under 1%" : `${Math.round(p)}%`;
};

const actions = (r, total) => {
  const hits = ACTIONS.filter(([o]) => r.outcomes?.[o]);
  if (!total) return [];
  if (!hits.length) return [["All allowed", "text-muted-foreground"]];
  return hits
    .slice(0, 2)
    .map(([o, word], i) => [
      `${i ? share(r.outcomes[o], total).toLowerCase() : share(r.outcomes[o], total)} ${word}`,
      POLICY[o][1],
    ]);
};

const PROFILES = { account: "users", fp: "devices", ip: "ips" };
let menu = $state(null);

const BAR = [
  ["pass", "bg-success/70"],
  ["challenge", "bg-warning"],
  ["block", "bg-destructive"],
  ["limit", "bg-violet"],
  ["fail", "bg-faint-foreground/50"],
];

const nf = new Intl.NumberFormat();

const linked = $derived(PROFILES[groupBy]);
const counts = $derived(
  COUNTS.filter((c) => c[2] !== groupBy).map(([id]) => id),
);
const picking = $derived(!!onpick);

const primaryOf = (r) => {
  const text = valueLabel(groupBy, r.value, accountLabels);
  if (groupBy === "fp") return pawName(r.value);
  if (groupBy === "asn") return r.label ?? text;
  if (groupBy === "rule") return rules[r.value] ?? text;
  return text;
};
let anchor = null;
let shift = false;
const pickFrom = (i, on) => {
  const from = shift && anchor != null && rows[anchor] ? anchor : i;
  const [lo, hi] = from < i ? [from, i] : [i, from];
  for (const row of rows.slice(lo, hi + 1))
    onpick(((row) => row.value)(row), on);
  anchor = i;
  shift = false;
};
</script>

{#snippet flag(code)}
  {#if flagUrl(code)}
    <img src={flagUrl(code)} alt="" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" width="16" height="12" />
  {/if}
{/snippet}

{#snippet label(r)}
  {@const text = valueLabel(groupBy, r.value, accountLabels)}
  {@const primary = groupBy === "fp" ? pawName(r.value) : groupBy === "asn" ? (r.label ?? text) : groupBy === "rule" ? (rules[r.value] ?? text) : text}
  {@const secondary = groupBy === "fp" ? deviceName(r) : groupBy === "asn" ? `AS${r.value}` : groupBy === "ip" ? r.label : null}
  {@const place = groupBy !== "country" && r.country ? countryName(r.country) : null}
  <span class="flex min-w-0 items-center gap-2">
    {#if groupBy === "account"}<Avatar text={accountLabels[r.value]} account={r.value} />{/if}
    {#if groupBy === "country"}{@render flag(r.value)}{/if}
    {#if groupBy === "agent"}<AgentIcon id={r.value} size={14} />{/if}
    <span class="flex min-w-0 flex-col items-start leading-[18px]">
      {#if linked}
        <a
          href={pageHref(`/keys/${siteKey}/${linked}/${encodeURIComponent(r.value)}`)}
          class="max-w-full truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
          title="Open the profile of {primary}"
        >{primary}</a>
      {:else}
        <button
          type="button"
          class="max-w-full cursor-pointer truncate rounded-sm text-start font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
          title="Show, exclude or copy {primary}"
          aria-haspopup="menu"
          onclick={(ev) => (menu = { el: ev.currentTarget, field: groupBy, value: r.value, text: primary })}
        >{primary}</button>
      {/if}
      {#if secondary || place}
        <span class="max-w-full truncate text-xs leading-4 text-muted-foreground tabular-nums" title={[secondary, place].filter(Boolean).join(", ")}>
          {#if secondary}<span class="@max-[1099px]:hidden">{secondary}</span>{/if}
          {#if place || secondary}<span class="hidden @max-[1099px]:inline">{[secondary, place].filter(Boolean).join(", ")}</span>{/if}
        </span>
      {/if}
    </span>
  </span>
{/snippet}

{#snippet sorter(id, text, title)}
  <button
    type="button"
    class="inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {sort === id ? 'text-foreground' : ''}"
    {title}
    onclick={() => onsort(id)}
  >
    {#if sort === id}<Icon name="down" size={12} />{/if}
    {text}
  </button>
{/snippet}

<Table class="ex-table transition-opacity duration-200 {busy ? 'opacity-60' : ''}">
  <TableHeader>
    <TableRow>
      {#if picking}
        <TableHead class="w-px pe-0 @max-[639px]:hidden">
          <Checkbox label="Select every row on this page" disabled={!rows.length} checked={pageState === "all"} indeterminate={pageState === "some"} onchange={onpickpage} />
        </TableHead>
      {/if}
      <TableHead class="w-full">{GROUPS[groupBy]?.one ?? GROUPS[groupBy]?.label}</TableHead>
      <TableHead class="w-px" aria-sort={["ato", "abuse"].includes(sort) ? "descending" : undefined}>
        <span class="hidden text-end @max-[1099px]:block" title="The highest of the takeover, abuse and bot scores">Risk</span>
        <span class="grid @max-[1099px]:hidden grid-cols-[3.25rem_2.5rem_2rem] gap-1 text-end">
          {#each SCORES as [id, text, title] (id)}
            {#if id === "bot"}<span {title}>{text}</span>{:else}<span class="flex justify-end">{@render sorter(id, text, title)}</span>{/if}
          {/each}
        </span>
      </TableHead>
      {#each COUNTS.filter((c) => c[2] !== groupBy) as [id, text] (id)}
        <TableHead class="w-px text-end {counts.indexOf(id) > 1 ? '@max-[1099px]:hidden' : counts.indexOf(id) === 1 ? '@max-[639px]:hidden' : ''}" aria-sort={sort === id ? "descending" : undefined}>{@render sorter(id, text)}</TableHead>
      {/each}
      {#if groupBy !== "country"}<TableHead class="w-px @max-[1099px]:hidden">Location</TableHead>{/if}
      <TableHead class="w-px @max-[639px]:hidden" title="How Cap answered this group's events">Outcomes</TableHead>
      <TableHead class="w-px text-end @max-[639px]:hidden" aria-sort={sort === "last" ? "descending" : undefined}>{@render sorter("last", "Last seen")}</TableHead>
      <TableHead class="w-px"><span class="sr-only">Actions</span></TableHead>
    </TableRow>
  </TableHeader>
  <TableBody aria-busy={busy}>
    {#each rows as r, i (r.value)}
      {@const total = BAR.reduce((a, [o]) => a + (r.outcomes?.[o] ?? 0), 0)}
      <TableRow class={picking && picked(r.value) ? "bg-nav-active" : ""}>
        {#if picking}
          <TableCell class="pe-0 @max-[639px]:hidden" onclickcapture={(ev) => (shift = ev.shiftKey)}>
            <Checkbox label="Select {primaryOf(r)}" checked={picked(r.value)} onchange={(on) => pickFrom(i, on)} />
          </TableCell>
        {/if}
        <TableCell class="max-w-0 min-w-56 @max-[1099px]:min-w-36 @max-[639px]:min-w-32">{@render label(r)}</TableCell>
        <TableCell>
          <span class="grid grid-cols-[3.25rem_2.5rem_2rem] gap-1 text-end tabular-nums @max-[1099px]:hidden">
            {#each SCORES as [id, text] (id)}
              <span class={scoreTone(r.scores?.[id] ?? null)} title={r.scores?.[id] == null ? `No ${text.toLowerCase()} score` : `Latest ${text.toLowerCase()} score ${r.scores[id]}`}>{r.scores?.[id] ?? ""}</span>
            {/each}
          </span>
          {@const [top, v] = SCORES.map(([id, text]) => [text, r.scores?.[id] ?? null]).filter(([, x]) => x != null).reduce((a, b) => (b[1] > a[1] ? b : a), ["", null])}
          <span class="hidden flex-col items-end leading-[18px] tabular-nums @max-[1099px]:flex" title={SCORES.map(([id, text]) => `${text} ${r.scores?.[id] ?? "none"}`).join(", ")}>
            <span class={scoreTone(v ?? null)}>{v ?? ""}</span>
            {#if top}<span class="text-xs leading-4 text-muted-foreground">{top}</span>{/if}
          </span>
        </TableCell>
        {#each COUNTS.filter((c) => c[2] !== groupBy) as [id] (id)}
          <TableCell class="text-end tabular-nums {counts.indexOf(id) > 1 ? '@max-[1099px]:hidden' : counts.indexOf(id) === 1 ? '@max-[639px]:hidden' : ''}">
            {#if id === "events"}
              <button
                type="button"
                class="cursor-pointer rounded-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
                title="Show these {nf.format(r.events)} events"
                onclick={() => onfilter(groupBy, r.value)}
              >{nf.format(r.events)}</button>
            {:else}{compact(r[id])}{/if}
          </TableCell>
        {/each}
        {#if groupBy !== "country"}
          <TableCell class="@max-[1099px]:hidden">
            {#if r.country}
              <span class="flex items-center gap-2">
                {@render flag(r.country)}
                <span class="max-w-32 truncate">{countryName(r.country)}</span>
              </span>
            {/if}
          </TableCell>
        {/if}
        <TableCell class="@max-[639px]:hidden">
          <span class="flex w-44 flex-col gap-1.5 leading-[18px]" title={BAR.filter(([o]) => r.outcomes?.[o]).map(([o]) => `${POLICY[o][0]} ${nf.format(r.outcomes[o])}`).join(", ")}>
            {#each actions(r, total).slice(0, 1) as [text, tone] (text)}<span class="whitespace-nowrap tabular-nums {tone}">{text}</span>{/each}
            <span class="flex h-1 w-full gap-px overflow-hidden rounded-[2px] bg-foreground/[0.06]" aria-hidden="true">
              {#each BAR as [o, color] (o)}
                {#if r.outcomes?.[o]}<span class="h-full {color}" style:width="{(r.outcomes[o] / total) * 100}%"></span>{/if}
              {/each}
            </span>
          </span>
        </TableCell>
        <TableCell class="text-end @max-[639px]:hidden" title="First seen {new Date(r.first).toLocaleString()}, last seen {new Date(r.last).toLocaleString()}">
          <span class="flex flex-col items-end leading-[18px] tabular-nums">
            <span>{ago(r.last)}</span>
            <span class="text-xs leading-4 text-muted-foreground @max-[1099px]:hidden">First seen {ago(r.first)}</span>
          </span>
        </TableCell>
        <TableCell class="w-px ps-0">
          <button
            type="button"
            class="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground"
            aria-label="More for {primaryOf(r)}"
            aria-haspopup="menu"
            onclick={(ev) => (menu = { el: ev.currentTarget, field: groupBy, value: r.value, text: primaryOf(r) })}
          ><Icon name="more" size={15} /></button>
        </TableCell>
      </TableRow>
    {/each}
  </TableBody>
</Table>

<ValueMenu
  bind:target={menu}
  {siteKey}
  onshow={(field, value) => onfilter(field, value)}
  onfilter={(field, value, neg) => onexclude?.(field, value, neg)}
/>
