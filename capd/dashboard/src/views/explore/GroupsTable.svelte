<script>
import { pawName } from "../../../../src/policy/pawname.js";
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
import { locale, nf } from "../../lib/locale.js";
import { pageHref } from "../../lib/state.svelte.js";
import Avatar from "../accounts/Avatar.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import { deviceName } from "../accounts/profile.js";
import { accountsOn } from "../keyTabs.js";
import { GROUPS, outcomeWord, scoreTone, valueLabel } from "./fields.js";
import ValueMenu from "./ValueMenu.svelte";

let {
  rows,
  groupBy,
  rules = {},
  siteKey,
  sort = "events",
  onfilter,
  onexclude,
  onsort,
  onwarm,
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

const OUTCOMES = [
  ["block"],
  ["challenge", "asked for a code"],
  ["limit", "rate limited"],
  ["fail", "failed"],
  ["pass"],
];

const answer = (r) => {
  const total = OUTCOMES.reduce((a, [o]) => a + (r.outcomes?.[o] ?? 0), 0);
  if (!total) return ["", ""];
  const [o, word = outcomeWord(o)[0].toLowerCase()] = OUTCOMES.find(
    ([id]) => r.outcomes[id],
  );
  if (o === "pass") return ["All allowed", "text-muted-foreground"];
  const p = (r.outcomes[o] / total) * 100;
  return [`${p < 1 ? "Under 1" : Math.round(p)}% ${word}`, outcomeWord(o)[1]];
};

const PROFILES = { account: "users", fp: "devices", ip: "ips" };
const CARDS = {
  account: "user",
  fp: "device",
  ip: "ip",
  asn: "network",
  rule: "rule",
  agent: "agent",
};
const cardOf = (r) =>
  entityHover(CARDS[groupBy], r.value, {
    siteKey,
    known: {
      browser: r.browser,
      os: r.os,
      country: r.country,
      scores: r.scores,
      org: ["ip", "asn"].includes(groupBy) ? r.label : null,
    },
  });
let menu = $state(null);

const people = $derived(accountsOn(siteKey));
const linked = $derived(people && PROFILES[groupBy]);
const columns = $derived(
  COUNTS.filter((c) => c[2] !== groupBy && (people || c[0] !== "users")),
);
const counts = $derived(columns.map(([id]) => id));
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
  const last = shift ? rows.findIndex((r) => r.value === anchor) : -1;
  const from = last < 0 ? i : last;
  const [lo, hi] = from < i ? [from, i] : [i, from];
  for (const row of rows.slice(lo, hi + 1)) onpick(row.value, on);
  anchor = rows[i].value;
  shift = false;
};
</script>

{#snippet flag(code)}
  {#if flagUrl(code)}
    <img src={flagUrl(code)} alt="" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" width="16" height="12" />
  {/if}
{/snippet}

{#snippet label(r)}
  {@const primary = primaryOf(r)}
  {@const secondary = groupBy === "fp" ? deviceName(r) : groupBy === "asn" ? `AS${r.value}` : groupBy === "ip" ? r.label : null}
  <span class="flex min-w-0 items-center gap-2">
    {#if groupBy === "account"}<Avatar text={accountLabels[r.value]} account={r.value} />{/if}
    {#if groupBy === "country"}{@render flag(r.value)}{/if}
      {#if linked}
        <a
          href={pageHref(`/keys/${siteKey}/${linked}/${encodeURIComponent(r.value)}`)}
          class="min-w-0 truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
          {@attach cardOf(r)}
        >{primary}</a>
      {:else}
        <button
          type="button"
          class="min-w-0 cursor-pointer truncate rounded-sm text-start font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline"
          title={CARDS[groupBy] ? undefined : `Show, exclude or copy ${primary}`}
          {@attach cardOf(r)}
          aria-haspopup="menu"
          onclick={(ev) => (menu = { el: ev.currentTarget, field: groupBy, value: r.value, text: primary })}
        >{primary}</button>
      {/if}
    {#if secondary}<span class="min-w-0 shrink-[2] truncate text-muted-foreground tabular-nums @max-[639px]:hidden" title={secondary}>{secondary}</span>{/if}
  </span>
{/snippet}

{#snippet sorter(id, text, title)}
  <button
    type="button"
    class="relative inline-flex cursor-pointer items-center rounded-sm align-middle outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {sort === id ? 'text-foreground' : ''}"
    {title}
    onpointerenter={() => onwarm(id)}
    onfocus={() => onwarm(id)}
    onclick={() => onsort(id)}
  >
    {#if sort === id}<span class="absolute end-full"><Icon name="down" size={12} /></span>{/if}
    {text}
  </button>
{/snippet}

<Table class="ex-table">
  <TableHeader>
    <TableRow>
      {#if picking}
        <TableHead class="w-px pe-0 @max-[639px]:hidden">
          <Checkbox label="Select every row on this page" disabled={!rows.length} checked={pageState === "all"} indeterminate={pageState === "some"} onchange={onpickpage} />
        </TableHead>
      {/if}
      <TableHead class="w-full @max-[639px]:ps-5!">{GROUPS[groupBy]?.one ?? GROUPS[groupBy]?.label}</TableHead>
      {#if linked}<TableHead class="w-px" aria-sort={["ato", "abuse"].includes(sort) ? "descending" : undefined}>
        <span class="hidden text-end @max-[1099px]:block" title="The highest of the takeover, abuse and bot scores">Risk</span>
        <span class="grid @max-[1099px]:hidden grid-cols-[3.25rem_2.5rem_2rem] gap-1 text-end">
          {#each SCORES as [id, text, title] (id)}
            {#if id === "bot"}<span {title}>{text}</span>{:else}<span class="flex justify-end">{@render sorter(id, text, title)}</span>{/if}
          {/each}
        </span>
      </TableHead>{/if}
      {#each columns as [id, text] (id)}
        <TableHead class="w-px ps-5! text-end {counts.indexOf(id) > 1 ? '@max-[1099px]:hidden' : counts.indexOf(id) === 1 ? '@max-[639px]:hidden' : ''}" aria-sort={sort === id ? "descending" : undefined}>{@render sorter(id, text)}</TableHead>
      {/each}
      {#if groupBy !== "country"}<TableHead class="w-px @max-[1099px]:hidden">Location</TableHead>{/if}
      <TableHead class="w-px @max-[639px]:hidden" title="How Cap answered this group's events">Outcomes</TableHead>
      <TableHead class="w-px text-end @max-[639px]:hidden" aria-sort={sort === "last" ? "descending" : undefined}>{@render sorter("last", "Last seen")}</TableHead>
      <TableHead class="w-px"><span class="sr-only">Actions</span></TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    {#each rows as r, i (r.value)}
      {@const [text, tone] = answer(r)}
      <TableRow data-key={String(r.value)} class={picking && picked(r.value) ? "bg-nav-active" : ""}>
        {#if picking}
          <TableCell class="pe-0 @max-[639px]:hidden" onclickcapture={(ev) => (shift = ev.shiftKey)}>
            <Checkbox label="Select {primaryOf(r)}" checked={picked(r.value)} onchange={(on) => pickFrom(i, on)} />
          </TableCell>
        {/if}
        <TableCell class="max-w-0 min-w-56 @max-[639px]:ps-5! @max-[1099px]:min-w-36 @max-[639px]:min-w-32">{@render label(r)}</TableCell>
        {#if linked}<TableCell>
          <span class="grid grid-cols-[3.25rem_2.5rem_2rem] gap-1 text-end tabular-nums @max-[1099px]:hidden">
            {#each SCORES as [id, text] (id)}
              <span class={scoreTone(r.scores?.[id] ?? null)} title={r.scores?.[id] == null ? `No ${text.toLowerCase()} score` : `Latest ${text.toLowerCase()} score ${r.scores[id]}`}>{r.scores?.[id] ?? ""}</span>
            {/each}
          </span>
          {@const known = SCORES.map(([id]) => r.scores?.[id]).filter((x) => x != null)}
          {@const v = known.length ? Math.max(...known) : null}
          <span class="hidden text-end tabular-nums @max-[1099px]:block {scoreTone(v)}" title={SCORES.map(([id, text]) => `${text} ${r.scores?.[id] ?? "none"}`).join(", ")}>{v ?? ""}</span>
        </TableCell>{/if}
        {#each columns as [id] (id)}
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
          <span class="whitespace-nowrap tabular-nums {tone}" title={OUTCOMES.filter(([o]) => r.outcomes?.[o]).map(([o]) => `${outcomeWord(o)[0]} ${nf.format(r.outcomes[o])}`).join(", ")}>{text}</span>
        </TableCell>
        <TableCell class="text-end whitespace-nowrap tabular-nums @max-[639px]:hidden" title="First seen {new Date(r.first).toLocaleString(locale)}, last seen {new Date(r.last).toLocaleString(locale)}">
          {ago(r.last)}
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
