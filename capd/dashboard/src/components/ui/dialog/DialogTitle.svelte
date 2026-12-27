<script>
import { Dialog } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<Dialog.Title data-slot="dialog-title" class={cn("text-[1.0625rem] leading-6 font-semibold", className)} {...rest}>
  {@render children?.()}
</Dialog.Title>
