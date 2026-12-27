<script>
import { cn } from "../../../lib/utils.js";
import Input from "../input/Input.svelte";

let {
  class: className,
  value = $bindable(),
  ref = $bindable(null),
  ...rest
} = $props();
</script>

<Input
  bind:ref
  bind:value
  data-slot="input-group-control"
  class={cn(
    "flex-1 rounded-none border-0 bg-transparent dark:bg-transparent",
    className,
  )}
  {...rest}
/>
