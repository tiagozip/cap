<script>
import { tick } from "svelte";
import {
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";

let { name, link, onedit, onkeep, onremove } = $props();
let ready = $state(false);
let open = $state(false);
let holder = $state(null);

const refocus = async () => {
  ready = true;
  await tick();
  holder?.querySelector("button")?.focus({ preventScroll: true });
};
</script>

{#snippet dots(props)}
  <button {...props} type="button" class="inline-grid size-7 cursor-pointer place-items-center rounded-md align-middle text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Actions for {name}">
    <Icon name="more" size={14} />
  </button>
{/snippet}

<span bind:this={holder} class="contents">
  {#if ready}
    <Menu width="w-56" bind:open trigger={dots}>
      <MenuItem icon="edit" onselect={onedit}>Edit reason and expiry</MenuItem>
      {#if onkeep}<MenuItem icon="infinity" onselect={onkeep}>Keep it until removed</MenuItem>{/if}
      {#if link}<MenuItem icon="user" href={link}>Open profile</MenuItem>{/if}
      <MenuSeparator />
      <MenuItem icon="trash" danger onselect={onremove}>Remove from list</MenuItem>
    </Menu>
  {:else}
    {@render dots({
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      onpointerenter: (e) => e.pointerType === "mouse" && (ready = true),
      onfocus: (e) => e.currentTarget.matches(":focus-visible") && refocus(),
      onclick: () => {
        ready = true;
        open = true;
      },
    })}
  {/if}
</span>
