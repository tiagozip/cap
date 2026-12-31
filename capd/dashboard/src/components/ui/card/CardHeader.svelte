<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="card-header" class={cn("group/card-header @container/card-header grid auto-rows-min items-start gap-x-6 gap-y-0.5 rounded-t-lg px-4 sm:px-5 py-3 @max-sm/card-header:has-data-[slot=card-description]:grid-cols-1!", className)} {...rest}>
  {@render children?.()}
</div>
