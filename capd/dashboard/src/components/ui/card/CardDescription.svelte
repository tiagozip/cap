<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="card-description" class={cn("text-sm text-muted-foreground", className)} {...rest}>
  {@render children?.()}
</div>
