<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div
  data-slot="dropdown-menu-label"
  class={cn("px-2.5 py-1 text-xs font-medium text-muted-foreground", className)}
  {...rest}
>
  {@render children?.()}
</div>
