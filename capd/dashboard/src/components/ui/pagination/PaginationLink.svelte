<script>
import { buttonVariants } from "../button/variants.js";

let {
  class: className,
  size = "icon",
  disabled,
  onclick,
  children,
  ...rest
} = $props();
</script>

<button
  type="button"
  aria-disabled={disabled || undefined}
  onclick={(e) => !disabled && onclick?.(e)}
  data-slot="pagination-link"
  class={buttonVariants({ variant: "ghost", size, class: className })}
  {...rest}
>
  {@render children?.()}
</button>
