<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="sheet-header" class={cn("flex flex-col gap-1 p-4", className)} {...rest}>
  {@render children?.()}
</div>
