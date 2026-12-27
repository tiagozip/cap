<script>
import { Popover } from "bits-ui";
import { onDismiss } from "../../../lib/dismiss.js";

let { open = $bindable(false), children, ...rest } = $props();

$effect(() => {
  if (open)
    return onDismiss(() => {
      open = false;
    });
});
</script>

<Popover.Root bind:open {...rest}>
  {@render children?.()}
</Popover.Root>
