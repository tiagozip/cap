<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import "../../../polish/overlays/motion.css";
import { panel } from "./sizes.js";

let {
  class: className,
  align = "start",
  side = "bottom",
  sideOffset = 6,
  collisionPadding = 12,
  children,
  ...rest
} = $props();
</script>

<DropdownMenu.Portal>
  <DropdownMenu.Content
    {align}
    {side}
    {sideOffset}
    {collisionPadding}
    data-slot="dropdown-menu-content"
    data-popup
    class={cn(panel, "w-(--bits-floating-anchor-width)", className)}
    {...rest}
  >
    {@render children?.()}
  </DropdownMenu.Content>
</DropdownMenu.Portal>
