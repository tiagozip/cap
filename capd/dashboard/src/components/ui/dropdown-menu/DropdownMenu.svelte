<script>
import { DropdownMenu } from "bits-ui";
import { onDismiss } from "../../../lib/dismiss.js";

let { open = $bindable(false), children, ...rest } = $props();

$effect(() => {
  if (open)
    return onDismiss(() => {
      open = false;
    });
});
</script>

<DropdownMenu.Root bind:open {...rest}>
  {@render children?.()}
</DropdownMenu.Root>
