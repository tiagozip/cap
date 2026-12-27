<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="card-action" class={cn("col-start-2 row-span-2 row-start-1 justify-self-end flex items-center gap-2 self-center @max-sm/card-header:group-has-data-[slot=card-description]/card-header:col-start-1 @max-sm/card-header:group-has-data-[slot=card-description]/card-header:row-span-1 @max-sm/card-header:group-has-data-[slot=card-description]/card-header:row-start-auto @max-sm/card-header:group-has-data-[slot=card-description]/card-header:mt-2 @max-sm/card-header:group-has-data-[slot=card-description]/card-header:justify-self-start", className)} {...rest}>
  {@render children?.()}
</div>
