<script>
import { Tooltip } from "bits-ui";

let { children, ...rest } = $props();
</script>

<Tooltip.Trigger data-slot="tooltip-trigger" {...rest}>
  {@render children?.()}
</Tooltip.Trigger>
