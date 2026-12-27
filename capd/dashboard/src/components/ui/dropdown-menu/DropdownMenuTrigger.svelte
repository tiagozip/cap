<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<DropdownMenu.Trigger data-slot="dropdown-menu-trigger" class={cn("select-none", className)} {...rest}>
  {@render children?.()}
</DropdownMenu.Trigger>
