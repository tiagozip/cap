<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<li data-slot="sidebar-menu-item" data-sidebar="menu-item" class={cn("relative", className)} {...rest}>
  {@render children?.()}
</li>
