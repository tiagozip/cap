<script>
import { mergeProps } from "bits-ui";
import {
  Button,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { Tip, Toolbar, ToolbarItem } from "../../components/ui/index.js";
import { ago } from "../../lib/format.js";
import BlockActions from "./BlockActions.svelte";
import { blockSummary, byText } from "./blocking.svelte.js";

let {
  siteKey,
  title,
  review = null,
  history = [],
  block = null,
  target,
  trustCount = 0,
  picks = [],
  busy = false,
  onflag,
  onsafe,
  onundo,
  onlist,
  onrevoke,
  onexplore,
  onexport,
  onerase,
  onchange,
} = $props();

const WORD = { suspect: "suspicious", fraud: "fraud", legit: "safe" };
const flagged = $derived(
  review?.verdict === "suspect" || review?.verdict === "fraud",
);
const safe = $derived(review?.verdict === "legit");
const line = (h) => {
  const what = h.undo
    ? `Removed the ${WORD[h.undo] ?? h.undo} mark`
    : `Marked ${WORD[h.verdict] ?? h.verdict}`;
  const by = byText(h.by);
  return `${what} ${ago(h.at)}${by ? ` by ${by}` : ""}`;
};
const shown = $derived(history.slice(0, 6));
const base =
  "text-muted-foreground [@media(hover:hover)]:hover:text-foreground";
</script>

{#snippet trail(head)}
  <span class="flex flex-col items-start gap-1 py-0.5 text-start">
    <span>{head}</span>
    {#each shown as h, i (i)}
      <span class="font-normal tabular-nums opacity-70">{line(h)}{#if h.note}. {h.note}{/if}</span>
    {/each}
  </span>
{/snippet}

<Toolbar class="-ms-2.5 flex-wrap" aria-label="Actions for {title}">
  <ToolbarItem disabled={busy}>
    {#snippet children(item)}
  <Tip side="bottom">
    {#snippet content()}{@render trail(flagged ? "Click to remove the flag" : block?.action === "block" ? "Flag as suspicious. The block stays" : "Flag as suspicious, so the next login asks for a code")}{/snippet}
    {#snippet children(props)}
      <Button {...mergeProps(props, item)} variant="ghost" size="sm" aria-pressed={flagged} class="gap-1.5 ps-2.5 pe-3 {flagged ? (review.verdict === 'fraud' ? 'text-destructive' : 'text-warning-ink') : base}" onclick={flagged ? onundo : onflag}>
        <Icon name={flagged ? "flagFill" : "flag"} size={15} />
        {flagged ? (review.verdict === "fraud" ? "Flagged as fraud" : "Flagged") : "Flag"}
      </Button>
    {/snippet}
  </Tip>
    {/snippet}
  </ToolbarItem>
  <ToolbarItem disabled={busy}>
    {#snippet children(item)}
  <Tip side="bottom" label={safe ? "Click to remove the safe mark" : "Let this user skip every account rule"}>
    {#snippet children(props)}
      <Button {...mergeProps(props, item)} variant="ghost" size="sm" aria-pressed={safe} class="gap-1.5 ps-2.5 pe-3 {safe ? 'text-success-ink' : base}" onclick={safe ? onundo : onsafe}>
        <Icon name="check" size={15} />
        {safe ? "Marked safe" : "Mark safe"}
      </Button>
    {/snippet}
  </Tip>
    {/snippet}
  </ToolbarItem>
  <Menu width="w-64" align="start">
    {#snippet trigger(menuProps)}
      <ToolbarItem>
        {#snippet children(item)}
      <Tip side="bottom" label={block ? blockSummary(block) : "Block this user or ask them for a code"}>
        {#snippet children(tipProps)}
          <Button {...mergeProps(menuProps, tipProps, item, { id: menuProps.id })} variant="ghost" size="sm" class="gap-1.5 ps-2.5 pe-2 {block ? (block.action === 'challenge' ? 'text-warning-ink' : 'text-destructive') : base}">
            <Icon name="ban" size={15} />
            {block ? (block.action === "challenge" ? "Asking for a code" : "Blocked") : "Block"}
            <Icon name="down" size={13} class="opacity-60" />
          </Button>
        {/snippet}
      </Tip>
        {/snippet}
      </ToolbarItem>
    {/snippet}
    <BlockActions {siteKey} {block} {target} name={title} {onchange} />
  </Menu>
  <Menu width="w-64" align="start">
    {#snippet trigger(menuProps)}
      <ToolbarItem>
        {#snippet children(item)}
      <Button {...mergeProps(menuProps, item, { id: menuProps.id })} variant="ghost" size="sm" class="gap-1.5 ps-3 pe-2 {base}">
        More
        <Icon name="down" size={13} class="opacity-60" />
      </Button>
        {/snippet}
      </ToolbarItem>
    {/snippet}
    {#each picks as s (s.menu)}
      <MenuItem icon={s.danger ? "ban" : "shield"} danger={s.danger} hint={s.hint} onselect={s.run}>{s.menu}</MenuItem>
    {/each}
    {#if picks.length}<MenuSeparator />{/if}
    <MenuItem icon="plus" onselect={onlist}>Add to a list</MenuItem>
    {#if trustCount}<MenuItem icon="shieldOff" onselect={onrevoke}>Forget trusted networks and browsers</MenuItem>{/if}
    <MenuItem icon="events" onselect={onexplore}>Show their events in Explore</MenuItem>
    <MenuItem icon="download" onselect={onexport}>Export data</MenuItem>
    <MenuSeparator />
    <MenuItem icon="trash" danger onselect={onerase}>Delete data</MenuItem>
  </Menu>
</Toolbar>
