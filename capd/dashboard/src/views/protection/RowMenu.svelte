<script>
import { tick, untrack } from "svelte";
import {
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { toast } from "../../lib/ui.svelte.js";
import { idOf, preloadDetails, showDetails } from "./details/details.svelte.js";

let { row, events } = $props();
let ready = $state(false);
let open = $state(false);
let holder = $state(null);
const id = $derived(idOf(row));
const items = $derived(row.menu?.filter((item) => !item.danger) ?? []);
const risky = $derived(row.menu?.filter((item) => item.danger) ?? []);
const look = $derived({
  variant: "ghost",
  icon: true,
  size: "sm",
  class: "text-muted-foreground",
  "aria-label": `More for ${row.title}`,
});
const copyId = () =>
  writeClipboard(id).then(
    () => toast("ID copied"),
    () => toast("Couldn't copy the ID", "error"),
  );
const refocus = async () => {
  ready = true;
  await tick();
  holder?.querySelector("button")?.focus({ preventScroll: true });
};
$effect(() => {
  if (open) untrack(() => preloadDetails(row));
});
</script>

{#snippet dots()}<Icon name="more" size={16} stroke={3} />{/snippet}

<span bind:this={holder} class="-me-2 flex w-8 shrink-0 justify-end">
{#if ready}
  <Menu width="w-56" align="end" bind:open>
    {#snippet trigger(props)}<Button {...props} {...look}>{@render dots()}</Button>{/snippet}
    <MenuItem icon="info" onselect={() => showDetails(row.id)}>Details</MenuItem>
    {#if events && row.count !== 0}<MenuItem icon="activity" href={events}>Show matching events</MenuItem>{/if}
    {#each [items, id ? [{ icon: "copy", label: "Copy ID", run: copyId }] : [], risky].filter((group) => group.length) as group, i (i)}
      <MenuSeparator />
      {#each group as item (item.label)}
        <MenuItem icon={item.icon} danger={item.danger} onselect={item.run}>{item.label}</MenuItem>
      {/each}
    {/each}
  </Menu>
{:else}
  <Button
    {...look}
    aria-haspopup="menu"
    aria-expanded="false"
    onpointerenter={(e) => e.pointerType === "mouse" && (ready = true)}
    onfocus={(e) => e.currentTarget.matches(":focus-visible") && refocus()}
    onclick={() => {
      ready = true;
      open = true;
    }}
  >{@render dots()}</Button>
{/if}
</span>
