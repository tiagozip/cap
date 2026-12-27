<script>
import { badgeVariants } from "./variants.js";

let {
  class: className,
  variant = "neutral",
  size = "default",
  href,
  children,
  ...rest
} = $props();
</script>

<svelte:element
  this={href ? "a" : "span"}
  data-slot="badge"
  data-variant={variant}
  {href}
  class={badgeVariants({ variant, size, class: className })}
  {...rest}
>
  {@render children?.()}
</svelte:element>
