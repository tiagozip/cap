<script>
import { LinkPreview } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import "../../../polish/overlays/motion.css";
import FloatingArrow from "../popover/FloatingArrow.svelte";

let {
  class: className,
  side = "bottom",
  sideOffset = 8,
  collisionPadding = 12,
  align = "center",
  alignOffset = 0,
  arrow = true,
  children,
  ...rest
} = $props();
</script>

<LinkPreview.Portal>
  <LinkPreview.Content
    {side}
    {sideOffset}
    {collisionPadding}
    {align}
    {alignOffset}
    arrowPadding={22}
    data-slot="hover-card-content"
    data-popup
    class={cn(
      "z-50 w-64 rounded-xl bg-popover p-3 text-sm text-popover-foreground outline-none",
      className,
    )}
    {...rest}
  >
    {#if arrow}
      <FloatingArrow component={LinkPreview.Arrow} data-slot="hover-card-arrow" class="popover-arrow" />
    {/if}
    {@render children?.()}
  </LinkPreview.Content>
</LinkPreview.Portal>
