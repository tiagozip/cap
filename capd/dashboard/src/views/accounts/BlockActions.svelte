<script>
import { MenuItem } from "../../components/cap/index.js";
import { applyBlocks, openBlock } from "./blocking.svelte.js";

let { siteKey, block, target, name, onchange } = $props();

const start = (action) =>
  openBlock({
    siteKey,
    action,
    targets: [target],
    name,
    note: block?.action === action ? block.note : undefined,
    restore: block ? [{ target, block }] : undefined,
    onapplied: onchange,
  });

const unblock = () =>
  applyBlocks(
    siteKey,
    { action: "unblock", targets: [target] },
    { name, onapplied: onchange, restore: [{ target, block }] },
  );
</script>

{#if block}
  <MenuItem icon="edit" onselect={() => start(block.action)}>Change {block.action === "challenge" ? "code requirement" : "block"}</MenuItem>
  <MenuItem icon="x" onselect={unblock}>{block.action === "challenge" ? "Stop asking for a code" : "Unblock"}</MenuItem>
  {#if block.action === "challenge"}<MenuItem icon="ban" danger onselect={() => start("block")}>Block instead</MenuItem>{/if}
{:else}
  <MenuItem icon="ban" danger onselect={() => start("block")}>Block</MenuItem>
  <MenuItem icon="shield" onselect={() => start("challenge")}>Ask for a code</MenuItem>
{/if}
