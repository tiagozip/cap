<script>
import { LinkPreview } from "bits-ui";

let {
  open = $bindable(false),
  openDelay = 500,
  closeDelay = 150,
  ...rest
} = $props();
</script>

<LinkPreview.Root bind:open {openDelay} {closeDelay} {...rest} />
