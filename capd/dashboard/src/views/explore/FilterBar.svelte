<script>
import { onMount, tick } from "svelte";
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

let {
  root = $bindable(),
  fields,
  suggest,
  rules = {},
  start = false,
  onchange,
  onclose,
} = $props();

let editing = $state(null);
let draft = $state(null);
let bar = $state(null);

const ADD = { id: "add" };
const labelsOf = (field) => {
  if (field === "account") return accountLabels;
  if (field === "rule") return rules;
  return fields.find((f) => f.id === field)?.labels;
};

const changed = () => onchange?.();

const opText = (leaf) =>
  leaf.op === "exists"
    ? leaf.value === false
      ? OP_LABELS.missing
      : OP_LABELS.exists
    : (OP_LABELS[leaf.op] ?? leaf.op);

const replace = (group, leaf) => {
  draft = null;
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
  if (!root.items.length) onclose?.();
};

const chipKeys = (e, group, id) => {
  const all = [...bar.querySelectorAll("[data-stop]")];
  const here = all.indexOf(e.currentTarget);
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const flip = getComputedStyle(bar).direction === "rtl" ? -1 : 1;
    const next = all[here + (e.key === "ArrowRight" ? flip : -flip)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    return;
  }
  if ((e.key !== "Backspace" && e.key !== "Delete") || !id) return;
  e.preventDefault();
  const next = all[here - 1] ?? all[here + 1];
  remove(group, id);
  tick().then(() =>
    (next?.isConnected ? next : bar?.querySelector("[data-stop]"))?.focus(),
  );
};

const addGroup = () => {
  const id = uid();
  root.items.push({ id, join: root.join === "and" ? "or" : "and", items: [] });
  editing = `${id}:new`;
};

const close = (group) => {
  editing = null;
  draft = null;
  if (group !== root && !group.items.length)
    root.items = root.items.filter((i) => i.id !== group.id);
};

const reset = () => {
  root = emptyRoot();
  editing = null;
  changed();
  onclose?.();
};

const toggleJoin = (group) => {
  group.join = group.join === "and" ? "or" : "and";
  changed();
};

const hasAny = $derived(root.items.length > 0);

onMount(() => {
  if (start) editing = `${root.id}:new`;
});

const show = (key) => {
  draft = null;
  editing = key;
};
</script>

{#snippet editor(group, leaf)}
  <PopoverContent
    align="start"
    sideOffset={6}
    collisionPadding={16}
    arrow={false}
    class="z-[95] w-[min(24rem,calc(100vw-2rem))] rounded-xl p-3"
    onOpenAutoFocus={(e) => e.preventDefault()}
  >
    <LeafEditor
      {leaf}
      {fields}
      {suggest}
      onapply={(next) => replace(group, next)}
      onremove={leaf ? () => remove(group, leaf.id) : null}
      oncancel={() => close(group)}
      ondraft={(next) => (draft = next)}
    />
  </PopoverContent>
{/snippet}

{#snippet join(group)}
  <button
    type="button"
    class="h-7 shrink-0 cursor-pointer rounded-md px-1 text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
    title="Match {group.join === 'and' ? 'any' : 'every'} filter instead"
    onclick={() => toggleJoin(group)}
  >{group.join}</button>
{/snippet}

{#snippet checkmark(on)}
  <span class="box grid size-3.5 place-items-center rounded-[4px] border border-faint-foreground/60 {on ? 'on bg-card text-foreground' : ''}">
    <Icon name="check" size={10} stroke={3} />
  </span>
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
    {@render checkmark(!item.off)}
  </button>
{/snippet}

{#snippet words(leaf)}
  {@const empty = leaf.value === "" || leaf.value?.length === 0}
  <span class="shrink-0 text-muted-foreground">{FIELD_LABELS[leaf.field] ?? leaf.field}</span>
  {#if leaf.op !== "exists"}<span class="shrink-0 text-muted-foreground">{opText(leaf)}</span>{/if}
  {#if leaf.field === "agent" && typeof leaf.value === "string" && leaf.value}<AgentIcon id={leaf.value} size={13} />{/if}
  <span class="value truncate font-medium text-foreground">{leaf.op === "exists" ? opText(leaf) : empty ? "…" : leafText(leaf, labelsOf(leaf.field))}</span>
{/snippet}

{#snippet chip(group, leaf)}
  {@const key = leaf.id}
  {@const name = FIELD_LABELS[leaf.field] ?? leaf.field}
  <span class="chip flex h-7 max-w-full min-w-0 items-center rounded-md bg-foreground/[0.07] {leaf.off || group.off ? 'off' : ''}">
    {@render toggle(leaf, name)}
    <Popover open={editing === key} onOpenChange={(v) => (v ? show(key) : close(group))}>
      <PopoverTrigger>
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            class="flex h-full min-w-0 cursor-pointer items-center gap-1 pe-0.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title="Edit this filter"
            data-stop
            onkeydown={(e) => chipKeys(e, group, leaf.id)}
          >
            {@render words(editing === key && draft ? draft : leaf)}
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
  {@const writing = editing === key && draft}
  {#if writing && group.items.length}<span class="flex h-7 shrink-0 items-center px-1 text-[13px] text-muted-foreground" aria-hidden="true">{group.join}</span>{/if}
  <Popover open={editing === key} onOpenChange={(v) => (v ? show(key) : close(group))}>
    <PopoverTrigger>
      {#snippet child({ props })}
        <button
          {...props}
          type="button"
          data-stop
          onkeydown={(e) => chipKeys(e, group, null)}
          class="flex h-7 max-w-full min-w-0 cursor-pointer items-center rounded-md text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring {writing ? 'gap-1 bg-foreground/[0.07] pe-2.5' : `gap-1.5 text-muted-foreground [@media(hover:hover)]:hover:text-foreground ${label ? 'ps-1.5 pe-2 [@media(hover:hover)]:hover:bg-foreground/[0.06]' : 'w-7 justify-center [@media(hover:hover)]:hover:bg-foreground/[0.08]'}`}"
          aria-label={label ? undefined : "Add a filter to this group"}
        >
          {#if writing}
            <span class="-me-1 grid size-7 shrink-0 place-items-center" aria-hidden="true">{@render checkmark(true)}</span>
            {@render words(draft)}
          {:else}
            <Icon name="plus" size={13} />
            {label}
          {/if}
        </button>
      {/snippet}
    </PopoverTrigger>
    {@render editor(group, null)}
  </Popover>
{/snippet}

<div bind:this={bar} class="flex min-h-7 flex-wrap items-start gap-1.5" role="group" aria-label="Filters">
  {#key root.id}
    {#each [...root.items, ADD] as item, i (item.id)}
      <span class="flex max-w-full min-w-0 items-start gap-1.5">
        {#if item === ADD}
          {@render adder(root, "Add filter")}
            <Menu width="w-52">
              {#snippet trigger(props)}
                <button
                  {...props}
                  type="button"
                  class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/[0.06] [@media(hover:hover)]:hover:text-foreground"
                  aria-label="More filter options"
                ><Icon name="more" size={14} /></button>
              {/snippet}
              <MenuItem icon="plus" onselect={addGroup}>Add a group of filters</MenuItem>
              {#if hasAny}<MenuItem icon="x" onselect={reset}>Clear these filters</MenuItem>{/if}
            </Menu>
        {:else}
          {#if i}<span class="flex shrink-0 {item.items ? 'pt-0.5' : ''}">{@render join(root)}</span>{/if}
          {#if item.items}
            <span class="group-box flex min-w-0 flex-wrap items-start gap-1 rounded-lg p-0.5 outline outline-1 -outline-offset-1 outline-foreground/15 {item.off ? 'off' : ''}">
              {#if item.items.length}{@render toggle(item, "group of")}{/if}
              {#each [...item.items, ADD] as leaf, j (leaf.id)}
                <span class="flex max-w-full min-w-0 items-start gap-1">
                  {#if leaf === ADD}
                    {@render adder(item, "")}
                  {:else}
                    {#if j}{@render join(item)}{/if}
                    {@render chip(item, leaf)}
                  {/if}
                </span>
              {/each}
            </span>
          {:else}
            {@render chip(root, item)}
          {/if}
        {/if}
      </span>
    {/each}
  {/key}
</div>

<style>
  .chip.off .value,
  .group-box.off .value {
    text-decoration-line: line-through;
    text-decoration-color: var(--muted-foreground);
  }

  .chip.off .value,
  .group-box.off .value {
    font-weight: 400;
    color: var(--muted-foreground);
  }

  .box :global(svg) {
    opacity: 0;
    scale: 0.4;
  }

  .box.on :global(svg) {
    opacity: 1;
    scale: 1;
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
      transition-timing-function: var(--ease-out);
    }

    .box :global(svg) {
      transition:
        opacity 100ms var(--ease-out),
        scale 100ms var(--ease-out);
    }

    .box.on :global(svg) {
      transition:
        opacity 80ms var(--ease-out),
        scale 150ms var(--ease-out);
    }
  }
</style>
