<script>
import { cn } from "../../../lib/utils.js";

let { class: className, label = "Pagination", children, ...rest } = $props();
</script>

<nav aria-label={label} data-slot="pagination" class={cn("mx-auto flex w-full justify-center", className)} {...rest}>
  {@render children?.()}
</nav>
