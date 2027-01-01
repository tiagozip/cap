<script>
import {
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import { compact } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import { weekHint } from "../protection/hint.svelte.js";
import ActionBadge from "../rules/ActionBadge.svelte";
import { ruleDraft } from "../rules/draft.svelte.js";
import { rulesOf } from "../rules/list-actions.js";
import { ACTION_LABELS } from "../rules/rules.js";
import { entityHover } from "./entity/hover.svelte.js";
import ListChoice from "./ListChoice.svelte";
import { count, entryName, holdsNoun, LIST_ICONS } from "./list-kinds.js";
import TrendBars from "./TrendBars.svelte";

let { list, store, title, onadd, onedit, ondelete } = $props();

const ROOM = 34;
const mixed = $derived(
  Object.values(list.counts ?? {}).filter(Boolean).length > 1,
);
const latest = $derived.by(() => {
  let room = ROOM;
  return (list.latest ?? []).filter((e, i) => {
    room -= entryName(e).length;
    return !i || room >= 0;
  });
});
const more = $derived(list.count - latest.length);
const active = $derived(
  list.rules.map((r) => store.activity[r.id]).filter(Boolean),
);
const hits = $derived(active.reduce((n, a) => n + a.hits, 0));
const series = $derived(
  active[0]?.series?.map((_, i) =>
    active.reduce((n, a) => n + (a.series?.[i] ?? 0), 0),
  ),
);
const others = $derived.by(() => {
  const own = new Set(rulesOf(store.rules, list.id).map((r) => r.id));
  return store.ready
    ? list.rules.filter((r) => r.enabled && !own.has(r.id))
    : [];
});
const openRule = (r) => {
  ruleDraft.edit = r.id;
  go(`/keys/${app.key.siteKey}/protection`);
};
</script>

<li class="relative flex min-w-0 flex-col rounded-[calc(var(--radius)+0.5rem)] border border-border bg-card p-3 text-sm [@media(hover:hover)]:has-[a:hover]:bg-muted/60">
  <div class="flex items-center gap-3">
    <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-muted-foreground" aria-hidden="true"><Icon name={LIST_ICONS[list.holds] ?? "list"} size={18} /></span>
    <div class="flex min-w-0 flex-1 flex-col">
      <a href={pageHref(`/keys/${app.key.siteKey}/lists/${encodeURIComponent(list.id)}`)} class="truncate font-medium outline-none before:absolute before:inset-0 before:rounded-[calc(var(--radius)+0.5rem)] focus-visible:before:ring-2 focus-visible:before:ring-ring" title={title || list.name}>{list.name}</a>
      <span class="flex h-5 min-w-0 items-center gap-2">
        <span class="shrink-0 text-muted-foreground tabular-nums">{count(list.count, mixed ? ["entry", "entries"] : holdsNoun(list.holds))}</span>
        {#if list.problem}<span class="truncate text-destructive" title={list.problem}>Download failed</span>{/if}
        {#if others.length}
          {@const [r] = others}
          <button type="button" class="relative flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md text-start text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" {@attach entityHover("rule", r.id)} onclick={() => openRule(r)}><ActionBadge action={r.action}>{ACTION_LABELS[r.action]}</ActionBadge><span class="truncate">{r.name}</span></button>
          {#if others.length > 1}<span class="relative shrink-0 text-[13px] text-muted-foreground tabular-nums" title={others.slice(1).map((o) => o.name).join(", ")}>+{others.length - 1}</span>{/if}
        {/if}
      </span>
    </div>
    <div class="relative -mt-2 -me-2.5 self-start">
      <Menu>
        {#snippet trigger(props)}
          <Button size="md" variant="ghost" icon class="rounded-lg" aria-label="Actions for {list.name}" {...props}><Icon name="more" size={16} /></Button>
        {/snippet}
        <MenuItem icon="plus" onselect={onadd}>Add entries</MenuItem>
        <MenuItem icon="edit" onselect={onedit}>Edit list</MenuItem>
        <MenuSeparator />
        <MenuItem icon="trash" danger onselect={ondelete}>Delete list</MenuItem>
      </Menu>
    </div>
  </div>

  <div class="mt-3 flex h-6 min-w-0 items-center gap-1.5 text-[13px]">
    {#each latest as entry (`${entry.kind}:${entry.value}`)}
      <span class="flex h-6 min-w-0 items-center rounded-[6px] bg-muted px-1.5" title={entryName(entry)}><span class="truncate">{entryName(entry)}</span></span>
    {:else}
      <span class="text-muted-foreground">No entries yet</span>
    {/each}
    {#if latest.length && more > 0}<span class="shrink-0 text-muted-foreground tabular-nums">+{nf.format(more)}</span>{/if}
  </div>

  {#if hits}
    <div class="mt-4 flex h-10 items-end gap-4">
      <span class="relative flex shrink-0 flex-col" {@attach weekHint(list.name, "Matches in the past 7 days", () => series)}>
        <span class="font-medium tabular-nums">{compact(hits)} matches</span>
        <span class="text-[13px] text-muted-foreground">Last 7 days</span>
      </span>
      <TrendBars {series} tone="var(--foreground)" class="h-9 min-w-0 flex-1 opacity-35" />
    </div>
  {:else}
    <p class="mt-4 flex h-10 flex-col text-muted-foreground"><span>No matches</span><span class="text-[13px]">Last 7 days</span></p>
  {/if}

  <div class="relative mt-auto pt-4"><ListChoice {list} {store} /></div>
</li>
