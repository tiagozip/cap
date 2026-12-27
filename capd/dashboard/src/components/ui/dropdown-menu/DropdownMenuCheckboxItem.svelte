<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";
import { checkRow } from "./sizes.js";

let {
  class: className,
  checked = $bindable(false),
  children: content,
  ...rest
} = $props();
</script>

<DropdownMenu.CheckboxItem
  bind:checked
  data-slot="dropdown-menu-checkbox-item"
  class={cn(checkRow, className)}
  {...rest}
>
  {#snippet children({ checked: on })}
    <span class="pointer-events-none absolute end-2.5">
      {#if on}<Icon name="check" />{/if}
    </span>
    {@render content?.()}
  {/snippet}
</DropdownMenu.CheckboxItem>
