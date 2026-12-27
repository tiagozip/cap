<script>
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";

let {
  class: className,
  size = "default",
  value = $bindable(),
  disabled,
  children,
  ...rest
} = $props();
</script>

<div
  class={cn("group/native-select relative w-fit", className)}
  data-slot="native-select-wrapper"
  data-size={size}
  data-disabled={disabled || undefined}
>
  <select
    bind:value
    {disabled}
    data-slot="native-select"
    data-size={size}
    class="[&_option]:bg-[Canvas] [&_option]:text-[CanvasText] [&_optgroup]:bg-[Canvas] [&_optgroup]:text-[CanvasText] field-control h-9 w-full min-w-0 appearance-none truncate rounded-lg py-1 ps-3 pe-8 text-sm select-none data-[size=sm]:h-8 data-[size=sm]:ps-2.5"
    {...rest}
  >
    {@render children?.()}
  </select>
  <Icon
    name="chevron-down"
    class="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground select-none group-data-disabled/native-select:text-faint-foreground"
    data-slot="native-select-icon"
  />
</div>
