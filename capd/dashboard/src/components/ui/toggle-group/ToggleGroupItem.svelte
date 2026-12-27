<script>
import { ToggleGroup } from "bits-ui";
import { toggleVariants } from "../toggle/variants.js";

let { class: className, children, ...rest } = $props();
</script>

<ToggleGroup.Item
  data-slot="toggle-group-item"
  class={toggleVariants({
    class: ["shrink-0 focus:z-10 focus-visible:z-10", className],
  })}
  {...rest}
>
  {@render children?.()}
</ToggleGroup.Item>
