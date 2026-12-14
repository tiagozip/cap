<script>
import { Popover } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import "../../../polish/overlays/motion.css";
import FloatingArrow from "./FloatingArrow.svelte";

let {
  class: className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 8,
  collisionPadding = 12,
  arrow = true,
  portalProps,
  ref = $bindable(null),
  children,
  ...rest
} = $props();
</script>

<Popover.Portal {...portalProps}>
  <Popover.Content
    bind:ref
    {align}
    {alignOffset}
    {side}
    {sideOffset}
    {collisionPadding}
    arrowPadding={14}
    data-slot="popover-content"
    class={cn(
      "z-50 flex w-72 flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground outline-hidden",
      className,
    )}
    {...rest}
  >
    {#if arrow}
      <FloatingArrow component={Popover.Arrow} data-slot="popover-arrow" class="popover-arrow" />
    {/if}
    {@render children?.()}
  </Popover.Content>
</Popover.Portal>
