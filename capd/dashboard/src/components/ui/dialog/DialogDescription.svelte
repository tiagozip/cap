<script>
import { Dialog } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<Dialog.Description data-slot="dialog-description" class={cn("text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground", className)} {...rest}>
  {@render children?.()}
</Dialog.Description>
