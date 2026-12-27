<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="sidebar-content" data-sidebar="content" class={cn("flex min-h-0 flex-1 scrollbar-none flex-col gap-0 overflow-auto", className)} {...rest}>
  {@render children?.()}
</div>
