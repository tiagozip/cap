<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import { panel } from "./sizes.js";

const narrow = matchMedia("(width < 40rem)").matches;

let {
  class: className,
  side = narrow ? "bottom" : "right",
  align = narrow ? "end" : "start",
  sideOffset = narrow ? 4 : 8,
  alignOffset = -6,
  collisionPadding = 12,
  children,
  ...rest
} = $props();
</script>

<DropdownMenu.Portal>
  <DropdownMenu.SubContent
    {side}
    {align}
    {sideOffset}
    {alignOffset}
    {collisionPadding}
    data-slot="dropdown-menu-content"
    data-popup
    class={cn(panel, className)}
    {...rest}
  >
    {@render children?.()}
  </DropdownMenu.SubContent>
</DropdownMenu.Portal>
