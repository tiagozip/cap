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
  ref = $bindable(null),
  children,
  ...rest
} = $props();
</script>

<LinkPreview.Portal>
  <LinkPreview.Content
    bind:ref
    {side}
    {sideOffset}
    {collisionPadding}
    {align}
    {alignOffset}
    arrowPadding={22}
    data-slot="hover-card-content"
    class={cn(
      "z-50 w-64 rounded-2xl bg-popover p-2.5 text-sm text-popover-foreground outline-hidden",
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
