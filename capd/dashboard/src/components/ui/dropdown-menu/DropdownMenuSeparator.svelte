<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";

let { class: className, ...rest } = $props();
</script>

<DropdownMenu.Separator
  data-slot="dropdown-menu-separator"
  class={cn("-mx-1.5 my-1.5 h-px bg-border", className)}
  {...rest}
/>
