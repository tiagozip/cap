<script>
import { Tooltip } from "bits-ui";
import {
  tooltipOpened,
  warmth,
} from "../../../polish/overlays/warmth.svelte.js";

let { open = $bindable(false), children, ...rest } = $props();
</script>

<Tooltip.Provider delayDuration={warmth.on ? 0 : 120}>
  <Tooltip.Root bind:open onOpenChange={tooltipOpened} {...rest}>
    {@render children?.()}
  </Tooltip.Root>
</Tooltip.Provider>
