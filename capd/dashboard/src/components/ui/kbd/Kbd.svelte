<script module>
const sizes = {
  sm: "h-4 min-w-4 rounded-[4px] px-1 text-[0.625rem] [&_svg:not([class*='size-'])]:size-2.5",
  md: "h-5 min-w-5 rounded-[5px] px-1 text-[0.6875rem] [&_svg:not([class*='size-'])]:size-3",
  lg: "h-6 min-w-6 rounded-md px-1.5 text-[0.8125rem] [&_svg:not([class*='size-'])]:size-3.5",
};
</script>

<script>
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  size = "md",
  children,
  ...rest
} = $props();
</script>

<kbd
  data-slot="kbd"
  class={cn(
    "pointer-events-none inline-flex w-fit items-center justify-center gap-1 border border-border bg-muted font-sans font-medium text-muted-foreground select-none in-data-[slot=dropdown-menu-item]:border-transparent in-data-[slot=tooltip-content]:border-transparent in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-white/10 dark:in-data-[slot=tooltip-content]:text-popover-foreground",
    sizes[size],
    className,
  )}
  {...rest}
>
  {@render children?.()}
</kbd>
