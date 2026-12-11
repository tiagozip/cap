<script>
import { Collapsible } from "bits-ui";

import { cn } from "../../../lib/utils.js";

let { ref = $bindable(null), class: className, children, ...rest } = $props();
</script>

<Collapsible.Content bind:ref data-slot="collapsible-content" class={cn("collapsible-resize", className)} {...rest}>
  {@render children?.()}
</Collapsible.Content>
