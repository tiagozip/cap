<script>
import {
  Button,
  DurationItems,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
} from "../../components/cap/index.js";
import { edits } from "../../lib/me.svelte.js";
import { copy } from "../../lib/ui.svelte.js";
import { DURATIONS } from "../../views/accounts/blocking.svelte.js";

let {
  name,
  noun = name,
  text = null,
  copyLabel = `Copy ${noun}`,
  href = null,
  filter = null,
  hint,
  blocked = false,
  setting = null,
  onblock,
  ontoggle,
  onlist,
  listHint,
  onfilter,
  label,
} = $props();
</script>

<Menu width="w-56">
  {#snippet trigger(props)}
    {#if label}{@render label(props)}{:else}<Button {...props} variant="ghost" size="sm" icon class="-me-2 text-muted-foreground" aria-label="More for this {name}">
      <Icon name="more" size={16} />
    </Button>{/if}
  {/snippet}
  {#if text}<MenuItem icon="copy" onselect={() => copy(text)}>{copyLabel}</MenuItem>{/if}
  {#if href}<MenuItem icon="leadsTo" {href}>Open {noun}</MenuItem>{/if}
  {#if filter}
    {#if text || href}<MenuSeparator />{/if}
    <MenuItem icon="search" {hint} onselect={() => onfilter(filter)}>Show its events</MenuItem>
    <MenuItem icon="minus" onselect={() => onfilter(`-${filter}`)}>Hide its events</MenuItem>
  {/if}
  {#if setting}
    <MenuSeparator />
    <MenuItem icon="sliders" href={setting[1]}>{setting[0]}</MenuItem>
  {/if}
  {#if edits("rules") && (onblock || onlist || ontoggle)}
    <MenuSeparator />
    {#if ontoggle}<MenuItem needs="rules" icon="ban" onselect={ontoggle}>{blocked ? "Unblock" : "Block"}</MenuItem>{/if}
    {#if onblock && !blocked}
      <MenuSub icon="clock" label="Block for" width="w-36">
        <DurationItems options={DURATIONS} title="Block for" verb="Block" danger onpick={(length) => onblock(Number(length) || 0)} />
      </MenuSub>
    {/if}
    {#if onlist}<MenuItem needs="rules" icon="list" hint={listHint} onselect={onlist}>Add to a list</MenuItem>{/if}
  {/if}
</Menu>
