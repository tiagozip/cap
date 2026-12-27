<script>
import { cn } from "../../../lib/utils.js";

let { class: className, containerClass, children, ...rest } = $props();
</script>

<div data-slot="table-container" class={cn("relative w-full overflow-x-auto rounded-xl border", containerClass)}>
  <table data-slot="table" class={cn("w-full caption-bottom text-sm", className)} {...rest}>
    {@render children?.()}
  </table>
</div>
