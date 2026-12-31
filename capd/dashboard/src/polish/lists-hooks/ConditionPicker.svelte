<script>
import OptionMenu from "../../components/cap/OptionMenu.svelte";
import Icon from "../../components/Icon.svelte";
import { unfold } from "../settings-c/motion.js";
import { CONDITIONS } from "./conditions.js";

let {
  id,
  value = $bindable([]),
  available = [],
  settings,
  onchange,
} = $props();

const info = (t) => CONDITIONS[t] ?? [t, "", "Other", "info"];

const options = $derived.by(() => {
  const groups = [...new Set(available.map((t) => info(t)[2]))];
  return available
    .filter((t) => !value.includes(t))
    .map((t) => {
      const [label, hint, group, icon] = info(t);
      return { value: t, label, hint, group, icon };
    })
    .toSorted((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
});

const add = (t) => {
  value = [...value, t];
  onchange?.(t);
};

const remove = (t) => {
  value = value.filter((x) => x !== t);
  onchange?.(null);
};
</script>

<div class="flex flex-col gap-2">
  {#if value.length}
    <ul transition:unfold class="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
      {#each value as t (t)}
        {@const [label, hint, , icon] = info(t)}
        <li transition:unfold>
          <div class="flex flex-col gap-2.5 px-3 py-2.5">
          <div class="flex items-center gap-3">
            <Icon name={icon} size={16} class="shrink-0 text-muted-foreground" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="text-sm font-medium">{label}</span>
              <span class="text-xs text-pretty text-muted-foreground">{hint}</span>
            </span>
            <button
              type="button"
              class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/7 [@media(hover:hover)]:hover:text-foreground"
              aria-label="Remove {label}"
              onclick={() => remove(t)}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
          {#if settings}{@render settings(t)}{/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  {#if options.length}
    <OptionMenu {options} label="Conditions" find="Find a condition" onpick={(o) => add(o.value)}>
      {#snippet trigger(props)}
        <button
          {...props}
          {id}
          type="button"
          class="flex h-9 cursor-pointer items-center gap-2 self-start rounded-lg ps-2.5 pe-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [@media(hover:hover)]:hover:bg-foreground/6 {value.length ? 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground' : 'border border-dashed border-input'}"
        >
          <Icon name="plus" size={14} />
          {value.length ? "Add another condition" : "Add a condition"}
        </button>
      {/snippet}
    </OptionMenu>
  {/if}
</div>
