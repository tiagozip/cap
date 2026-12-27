<script>
import { DropdownMenu } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";
import { checkRow } from "./sizes.js";

let { class: className, value, children: content, ...rest } = $props();
</script>

<DropdownMenu.RadioItem
  {value}
  data-slot="dropdown-menu-radio-item"
  class={cn(checkRow, className)}
  {...rest}
>
  {#snippet children({ checked })}
    <span class="pointer-events-none absolute end-2.5">
      {#if checked}<Icon name="check" />{/if}
    </span>
    {@render content?.()}
  {/snippet}
</DropdownMenu.RadioItem>
