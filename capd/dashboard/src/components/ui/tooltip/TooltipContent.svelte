<script>
import { Tooltip } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  side = "top",
  sideOffset = 6,
  collisionPadding = 8,
  children,
  ...rest
} = $props();
</script>

<Tooltip.Portal>
  <Tooltip.Content
    {side}
    {sideOffset}
    {collisionPadding}
    data-slot="tooltip-content"
    class={cn(
      "z-[110] inline-flex max-w-xs origin-(--bits-floating-transform-origin) items-center justify-center gap-1.5 rounded-md bg-foreground px-2.5 py-1.5 text-[0.8125rem] font-medium text-pretty text-background transition-opacity duration-100 data-ending-style:opacity-0 **:data-[slot=kbd]:h-[1.125rem] **:data-[slot=kbd]:min-w-[1.125rem] **:data-[slot=kbd]:rounded-[calc(var(--radius-md)-6px)] **:data-[slot=kbd]:text-[0.6875rem] motion-reduce:transition-none dark:bg-popover dark:text-popover-foreground dark:shadow-[0_2px_8px_rgb(0_0_0/0.4)] dark:ring-1 dark:ring-white/15",
      className,
    )}
    {...rest}
  >
    {@render children?.()}
  </Tooltip.Content>
</Tooltip.Portal>
