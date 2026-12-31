<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<tr
  data-slot="table-row"
  class={cn("border-b [&:has([aria-expanded=true])]:bg-muted/50 data-[state=selected]:bg-muted", (rest.onclick || rest["data-clickable"]) && "[@media(hover:hover)]:hover:bg-muted/50", className)}
  {...rest}
>
  {@render children?.()}
</tr>
