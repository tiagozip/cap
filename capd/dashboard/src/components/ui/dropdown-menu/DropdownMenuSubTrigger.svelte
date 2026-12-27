<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import { row } from "./sizes.js";

let { class: className, children, ...rest } = $props();
</script>

<DropdownMenu.SubTrigger
  data-slot="dropdown-menu-sub-trigger"
  class={cn(row, "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground", className)}
  {...rest}
>
  {@render children?.()}
</DropdownMenu.SubTrigger>
