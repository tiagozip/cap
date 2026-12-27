<script>
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  type = "text",
  value = $bindable(),
  ref = $bindable(null),
  ...rest
} = $props();

const autoDir = $derived(["text", "search", "email", "url"].includes(type));
const inheritPlaceholderDir = $derived(type === "text" || type === "search");
const classes = $derived(
  cn(
    "field-control h-8 w-full min-w-0 rounded-lg px-2.5 py-1 text-base md:text-sm",
    inheritPlaceholderDir &&
      "[&[dir=auto]]:placeholder-shown:[direction:inherit]",
    className,
  ),
);
</script>

<input bind:this={ref} data-slot="input" {type} dir={autoDir ? "auto" : undefined} bind:value class={classes} {...rest} />
