<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="empty" class={cn("mx-auto flex w-full max-w-md min-w-0 flex-1 flex-col items-center justify-center gap-6 p-6 text-center text-balance", className)} {...rest}>
  {@render children?.()}
</div>
