<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<thead data-slot="table-header" class={cn("bg-muted [&_tr]:border-b [&_tr]:hover:bg-transparent", className)} {...rest}>
  {@render children?.()}
</thead>
