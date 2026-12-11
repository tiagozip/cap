<script>
import { Toolbar as ToolbarPrimitive } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  orientation = "horizontal",
  children,
  ...rest
} = $props();
</script>

<ToolbarPrimitive.Root data-slot="toolbar" {orientation} loop={false} class={cn("flex items-center gap-1 data-[orientation=vertical]:flex-col", className)} {...rest}>
  {@render children?.()}
</ToolbarPrimitive.Root>
