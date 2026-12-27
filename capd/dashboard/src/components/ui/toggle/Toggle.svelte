<script>
import { Toggle } from "bits-ui";
import { toggleVariants } from "./variants.js";

let {
  class: className,
  size = "default",
  pressed = $bindable(false),
  children,
  ...rest
} = $props();
</script>

<Toggle.Root bind:pressed data-slot="toggle" class={toggleVariants({ size, class: className })} {...rest}>
  {@render children?.()}
</Toggle.Root>
