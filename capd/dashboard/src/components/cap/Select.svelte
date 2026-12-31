<script>
import { lockState } from "../../lib/locked.js";
import { cn } from "../../lib/utils.js";
import Icon from "../Icon.svelte";
import { same, toOptions } from "./OptionList.svelte";
import OptionMenu from "./OptionMenu.svelte";

let {
  value = $bindable(),
  options = [],
  size = "md",
  placeholder = "Choose one",
  class: className = "",
  onchange,
  "aria-label": label,
  ...rest
} = $props();

const locked = lockState();
const items = $derived(toOptions(options));
const picked = $derived(items.find((o) => same(o.value, value)));
const longest = $derived(
  items.reduce(
    (most, o) =>
      String(o.label).length > most.length ? String(o.label) : most,
    "",
  ),
);

$effect(() => {
  if (value === undefined && items.length) value = items[0].value;
});
</script>

<OptionMenu
  options={items}
  {value}
  {label}
  onpick={(o) => {
    if (same(o.value, value)) return;
    value = o.value;
    onchange?.(o.value);
  }}
>
  {#snippet trigger(props)}
    <button
      {...rest}
      {...props}
      id={rest.id ?? props.id}
      type="button"
      disabled={rest.disabled || locked()}
      aria-label={label}
      class={cn(
        "field-control flex w-fit min-w-0 items-center gap-1.5 rounded-lg pe-2.5 text-start text-sm",
        size === "sm" ? "h-8 ps-2.5" : "h-9 ps-3",
        className,
      )}
    >
      <span class="grid min-w-0 flex-1 [&>*]:col-start-1 [&>*]:row-start-1 [&>*]:truncate">
        <span class="invisible" aria-hidden="true">{longest}</span>
        <span class={picked ? "" : "text-faint-foreground"}>{picked?.label ?? (value || placeholder)}</span>
      </span>
      <Icon name="down" size={16} class="shrink-0 text-muted-foreground" />
    </button>
  {/snippet}
</OptionMenu>
