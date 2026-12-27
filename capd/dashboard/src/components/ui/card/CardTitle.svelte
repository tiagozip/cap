<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="card-title" class={cn("leading-snug text-sm font-semibold", className)} {...rest}>
  {@render children?.()}
</div>
