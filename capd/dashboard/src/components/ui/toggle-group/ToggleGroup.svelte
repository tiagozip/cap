<script>
import { ToggleGroup } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  type = "single",
  value = $bindable(),
  spacing = 2,
  ref = $bindable(null),
  children,
  ...rest
} = $props();
</script>

<ToggleGroup.Root
  bind:ref
  {type}
  bind:value={() => value ?? (type === "multiple" ? [] : ""), (v) => (value = v)}
  data-slot="toggle-group"
  style={`--gap: ${spacing}`}
  class={cn(
    "flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-lg",
    className,
  )}
  {...rest}
>
  {@render children?.()}
</ToggleGroup.Root>
