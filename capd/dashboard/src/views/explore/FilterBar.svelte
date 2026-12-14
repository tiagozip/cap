<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Icon, Menu, MenuItem } from "../../components/cap/index.js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../components/ui/index.js";
import { accountLabels } from "../../lib/account-labels.svelte.js";
import { emptyRoot, FIELD_LABELS, leafText, OP_LABELS, uid } from "./fields.js";
import LeafEditor from "./LeafEditor.svelte";

let { root = $bindable(), fields, suggest, rules = {}, onchange } = $props();

let editing = $state(null);

const labels = $derived({
  ...rules,
  ...accountLabels,
  ...fields.find((f) => f.id === "list")?.labels,
});

const changed = () => onchange?.();

const opText = (leaf) =>
  leaf.op === "exists"
    ? leaf.value === false
      ? OP_LABELS.missing
      : OP_LABELS.exists
    : (OP_LABELS[leaf.op] ?? leaf.op);

const replace = (group, leaf) => {
  const at = group.items.findIndex((i) => i.id === leaf.id);
  if (at >= 0) group.items[at] = leaf;
  else group.items.push(leaf);
  editing = null;
  changed();
};

const remove = (group, id) => {
  group.items = group.items.filter((i) => i.id !== id);
  if (group !== root && !group.items.length)
    root.items = root.items.filter((i) => i.id !== group.id);
  editing = null;
  changed();
};

const addGroup = () => {
  const id = uid();
  root.items.push({ id, join: root.join === "and" ? "or" : "and", items: [] });
  editing = `${id}:new`;
};

const reset = () => {
  root = emptyRoot();
  editing = null;
  changed();
};

const toggleJoin = (group) => {
  group.join = group.join === "and" ? "or" : "and";
  changed();
};

const hasAny = $derived(root.items.length > 0);
</script>

{#snippet editor(group, leaf)}
  <PopoverContent
    align="start"
    sideOffset={6}
    collisionPadding={16}
    arrow={false}
    class="z-[95] w-[min(22rem,calc(100vw-2rem))] rounded-xl p-3"
    onOpenAutoFocus={(e) => matchMedia("(pointer: coarse)").matches && e.preventDefault()}
  >
    <LeafEditor
      {leaf}
      {fields}
      {suggest}
      onapply={(next) => replace(group, next)}
      onremove={leaf ? () => remove(group, leaf.id) : null}
      oncancel={() => {
        editing = null;
        if (!leaf && group !== root && !group.items.length) remove(group, "");
      }}
    />
  </PopoverContent>
{/snippet}

{#snippet join(group)}
  <button
    type="button"
    class="h-7 cursor-pointer rounded-md px-1 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
    title="Match {group.join === 'and' ? 'any' : 'every'} filter instead"
    onclick={() => toggleJoin(group)}
  >{group.join}</button>
{/snippet}

{#snippet toggle(item, name)}
  <button
    type="button"
    class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-s-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    role="switch"
    aria-checked={!item.off}
    aria-label="Use the {name} filter"
    title={item.off ? "Turn this filter on" : "Turn this filter off"}
    onclick={() => {
      item.off = !item.off;
      changed();
    }}
  >
    <span class="box grid size-3.5 place-items-center rounded-[4px] border {item.off ? 'border-faint-foreground/60' : 'border-foreground bg-foreground text-background'}">
      {#if !item.off}<Icon name="check" size={10} stroke={3} />{/if}
    </span>
  </button>
{/snippet}

{#snippet chip(group, leaf)}
  {@const key = leaf.id}
  {@const name = FIELD_LABELS[leaf.field] ?? leaf.field}
  <span class="chip flex h-7 max-w-full min-w-0 items-center rounded-md bg-foreground/[0.07] {leaf.off || group.off ? 'off' : ''}">
    {@render toggle(leaf, name)}
    <Popover open={editing === key} onOpenChange={(v) => (editing = v ? key : null)}>
      <PopoverTrigger>
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            class="flex h-full min-w-0 cursor-pointer items-center gap-1 pe-0.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title="Edit this filter"
          >
            <span class="shrink-0 text-muted-foreground">{name}</span>
            {#if leaf.op !== "exists"}<span class="shrink-0 text-muted-foreground">{opText(leaf)}</span>{/if}
            {#if leaf.field === "agent" && typeof leaf.value === "string" && leaf.value}<AgentIcon id={leaf.value} size={13} />{/if}
            <span class="value truncate text-foreground">{leaf.op === "exists" ? opText(leaf) : leafText(leaf, labels)}</span>
          </button>
        {/snippet}
      </PopoverTrigger>
      {@render editor(group, leaf)}
    </Popover>
    <button
      type="button"
      class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-e-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
      aria-label="Remove the {name} filter"
      onclick={() => remove(group, leaf.id)}
    >
      <Icon name="x" size={12} />
    </button>
  </span>
{/snippet}

{#snippet adder(group, label)}
  {@const key = `${group.id}:new`}
  <Popover open={editing === key} onOpenChange={(v) => (editing = v ? key : null)}>
    <PopoverTrigger>
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          class="flex h-7 cursor-pointer items-center gap-1.5 rounded-md text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground {label ? 'ps-1.5 pe-2 [@media(hover:hover)]:hover:bg-foreground/[0.06]' : 'w-7 justify-center [@media(hover:hover)]:hover:bg-foreground/[0.08]'}"
          aria-label={label ? undefined : "Add a filter to this group"}
        >
          <Icon name="plus" size={13} />
          {label}
        </button>
      {/snippet}
    </PopoverTrigger>
    {@render editor(group, null)}
  </Popover>
{/snippet}

<div class="flex min-h-7 flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
  {#each root.items as item, i (item.id)}
    {#if i}{@render join(root)}{/if}
    {#if item.items}
      <span class="group-box flex max-w-full flex-wrap items-center gap-1 rounded-lg p-0.5 outline outline-1 -outline-offset-1 outline-border {item.off ? 'off' : ''}">
        {@render toggle(item, "group of")}
        {#each item.items as leaf, j (leaf.id)}
          {#if j}{@render join(item)}{/if}
          {@render chip(item, leaf)}
        {/each}
        {@render adder(item, "")}
      </span>
    {:else}
      {@render chip(root, item)}
    {/if}
  {/each}
  {@render adder(root, "Add filter")}
  {#if hasAny}
    <Menu width="w-52">
      {#snippet trigger(props)}
        <button
          {...props}
          type="button"
          class="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/[0.06] [@media(hover:hover)]:hover:text-foreground"
          aria-label="More filter options"
        ><Icon name="more" size={14} /></button>
      {/snippet}
      <MenuItem icon="plus" onselect={addGroup}>Add a group of filters</MenuItem>
      <MenuItem icon="x" onselect={reset}>Clear all filters</MenuItem>
    </Menu>
  {/if}
</div>

<style>
  .chip.off .value,
  .group-box.off .value {
    text-decoration-line: line-through;
    text-decoration-color: var(--muted-foreground);
  }

  .chip.off .value,
  .group-box.off .value {
    color: var(--muted-foreground);
  }

  .chip.off {
    background: transparent;
    outline: 1px solid var(--border);
    outline-offset: -1px;
  }

  @media (prefers-reduced-motion: no-preference) {
    .box {
      transition-property: background-color, border-color;
      transition-duration: 120ms;
      transition-timing-function: ease-out;
    }
  }
</style>
