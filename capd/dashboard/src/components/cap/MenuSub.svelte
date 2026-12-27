<script>
import { DropdownMenu } from "bits-ui";
import Icon from "../Icon.svelte";
import { DropdownMenuSubContent, DropdownMenuSubTrigger } from "../ui/index.js";

let { icon, label, width = "w-64", children } = $props();
</script>

<DropdownMenu.Sub>
  <DropdownMenuSubTrigger>
    {#if icon}<Icon name={icon} size={16} class="text-muted-foreground" />{/if}
    <span class="min-w-0 flex-1">{label}</span>
    <Icon name="right" size={14} class="text-muted-foreground" />
  </DropdownMenuSubTrigger>
  <DropdownMenuSubContent class="z-[96] {width}">{@render children()}</DropdownMenuSubContent>
</DropdownMenu.Sub>
