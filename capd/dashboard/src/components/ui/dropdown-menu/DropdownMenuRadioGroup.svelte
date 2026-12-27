<script>
import { DropdownMenu } from "bits-ui";

let { value = $bindable(""), children, ...rest } = $props();
</script>

<DropdownMenu.RadioGroup bind:value data-slot="dropdown-menu-radio-group" {...rest}>
  {@render children?.()}
</DropdownMenu.RadioGroup>
