<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="sidebar-header" data-sidebar="header" class={cn("flex flex-col gap-2 p-2", className)} {...rest}>
  {@render children?.()}
</div>
