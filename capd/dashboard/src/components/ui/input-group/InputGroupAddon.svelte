<script>
import { cn } from "../../../lib/utils.js";

let { class: className, align = "inline-start", children, ...rest } = $props();
</script>

<div
  role="group"
  data-slot="input-group-addon"
  data-align={align}
  class={cn(
    "flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none [&>svg:not([class*='size-'])]:size-4",
    align === "inline-end"
      ? "order-last pe-2 has-[button]:me-[-0.3rem]"
      : "order-first ps-2",
    className,
  )}
  onclick={(e) => {
    if (e.target.closest("button")) return;
    e.currentTarget.parentElement?.querySelector("input")?.focus();
  }}
  {...rest}
>
  {@render children?.()}
</div>
