<script>
import { buttonVariants } from "./variants.js";

let {
  class: className,
  variant = "default",
  size = "default",
  children,
  ...rest
} = $props();
</script>

<button
  type="button"
  data-slot="button"
  data-variant={variant}
  class={buttonVariants({ variant, size, class: className })}
  {...rest}
>
  {@render children?.()}
</button>
