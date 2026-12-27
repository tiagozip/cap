<script>
import { Dialog } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<Dialog.Title data-slot="sheet-title" class={cn("text-base font-semibold text-foreground", className)} {...rest}>
  {@render children?.()}
</Dialog.Title>
