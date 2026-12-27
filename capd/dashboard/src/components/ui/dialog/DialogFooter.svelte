<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div data-slot="dialog-footer" class={cn("mt-2 flex flex-wrap-reverse justify-end gap-2 max-sm:*:flex-[1_1_8rem] pointer-coarse:[&_[data-button]]:h-11", className)} {...rest}>
  {@render children?.()}
</div>
