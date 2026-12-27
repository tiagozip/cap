<script>
import { cn } from "../../../lib/utils.js";

let { class: className, value = $bindable(), ...rest } = $props();
</script>

<textarea
  bind:value
  data-slot="textarea"
  dir="auto"
  class={cn(
    "field-control flex field-sizing-content min-h-16 w-full rounded-lg px-2.5 py-2 text-base md:text-sm [&[dir=auto]]:placeholder-shown:[direction:inherit]",
    className,
  )}
  {...rest}
></textarea>
