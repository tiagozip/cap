<script>
import Icon from "../../components/Icon.svelte";
import { api } from "../../lib/api.js";
import { edits } from "../../lib/me.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import { entityHover } from "./entity/hover.svelte.js";

let {
  lists = [],
  kind,
  value,
  name,
  onchange,
  adding = $bindable(false),
} = $props();

const remove = async (l) => {
  const ok = await confirm({
    title: `Remove from ${l.name}?`,
    message: `Rules that use ${l.name} stop matching ${name}.`,
    confirmText: "Remove from list",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/lists/${l.id}/items`, {
    items: [{ kind, value }],
  });
  if (!r?.success) return toast(r?.error || "Couldn't remove it", "error");
  toast(`Removed from ${l.name}`);
  onchange?.();
};
</script>

{#if lists.length}
  <div class="flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px]">
    <span class="me-0.5 text-muted-foreground">On</span>
    {#each lists as l, i (l.id)}
      <span class="flex items-center">
        <span class="max-w-56 truncate" {@attach entityHover("list", l.id)}>{l.name}</span>
        {#if edits("rules")}<button type="button" class="ms-0.5 grid size-6 cursor-pointer place-items-center rounded-md text-faint-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label="Remove from {l.name}" onclick={() => remove(l)}>
          <Icon name="x" size={12} />
        </button>{/if}{#if i < lists.length - 1}<span class="me-1 text-faint-foreground" aria-hidden="true">,</span>{/if}
      </span>
    {/each}
  </div>
{/if}

{#if adding}
  <AccountListDialog {kind} {value} {name} onLists={lists} onclose={() => (adding = false)} onadded={() => onchange?.()} />
{/if}
