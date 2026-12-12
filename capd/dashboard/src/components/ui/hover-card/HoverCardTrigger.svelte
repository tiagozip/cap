<script>
import { LinkPreview } from "bits-ui";

let { ref = $bindable(null), ...rest } = $props();
</script>

<LinkPreview.Trigger bind:ref data-slot="hover-card-trigger" {...rest} />
