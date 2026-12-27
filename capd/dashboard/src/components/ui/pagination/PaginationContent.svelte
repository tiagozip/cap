<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<ul data-slot="pagination-content" class={cn("flex items-center gap-0.5", className)} {...rest}>
  {@render children?.()}
</ul>
