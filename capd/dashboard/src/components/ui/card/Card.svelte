<script>
import { setContext } from "svelte";
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  variant = "default",
  ref = $bindable(null),
  children,
  ...rest
} = $props();

setContext("card-variant", () => variant);
</script>

<div
  bind:this={ref}
  data-slot="card"
  data-variant={variant}
  class={cn(
    "flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-border [--card-spacing:--spacing(4)]",
    variant === "layered" && "gap-0 bg-muted p-1",
    className,
  )}
  {...rest}
>
  {@render children?.()}
</div>
