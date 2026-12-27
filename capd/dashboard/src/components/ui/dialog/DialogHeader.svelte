<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="dialog-header" class={cn("flex flex-col gap-1 [&_p]:w-9/10", className)} {...rest}>
  {@render children?.()}
</div>
