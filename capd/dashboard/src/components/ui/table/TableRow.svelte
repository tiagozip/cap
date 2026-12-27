<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<tr
  data-slot="table-row"
  class={cn("border-b [@media(hover:hover)]:hover:bg-muted/50 [&:has([aria-expanded=true])]:bg-muted/50 data-[state=selected]:bg-muted", className)}
  {...rest}
>
  {@render children?.()}
</tr>
