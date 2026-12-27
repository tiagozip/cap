<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import { row } from "./sizes.js";

let { class: className, variant = "default", children, ...rest } = $props();
</script>

<DropdownMenu.Item
  data-slot="dropdown-menu-item"
  data-variant={variant}
  class={cn(
    row,
    "relative not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 data-[variant=destructive]:text-destructive data-[variant=destructive]:data-highlighted:bg-destructive/10 data-[variant=destructive]:data-highlighted:text-destructive dark:data-[variant=destructive]:data-highlighted:bg-destructive/20 data-[variant=destructive]:*:[svg]:text-destructive",
    className,
  )}
  {...rest}
>
  {@render children?.()}
</DropdownMenu.Item>
