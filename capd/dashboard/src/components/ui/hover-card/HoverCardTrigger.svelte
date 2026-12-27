<script>
import { LinkPreview } from "bits-ui";

let { ...rest } = $props();
</script>

<LinkPreview.Trigger data-slot="hover-card-trigger" {...rest} />
