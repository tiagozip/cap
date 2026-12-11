<script>
import { Toolbar as ToolbarPrimitive } from "bits-ui";

let { disabled = false, children } = $props();
</script>

<ToolbarPrimitive.Button {disabled}>
  {#snippet child({ props })}{@render children(props)}{/snippet}
</ToolbarPrimitive.Button>
