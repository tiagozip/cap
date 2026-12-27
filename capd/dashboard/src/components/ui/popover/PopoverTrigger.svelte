<script>
import { Popover } from "bits-ui";

let { children, ...rest } = $props();
</script>

<Popover.Trigger data-slot="popover-trigger" {...rest}>
  {@render children?.()}
</Popover.Trigger>
