<script>
import Button from "../button/Button.svelte";
import Icon from "../icon/Icon.svelte";
import { useSidebar } from "./context.svelte.js";

let {
  onclick,
  label = "Toggle sidebar",
  class: className = "",
  ...rest
} = $props();

const sidebar = useSidebar();
</script>

<Button
  data-sidebar="trigger"
  data-slot="sidebar-trigger"
  variant="ghost"
  size="icon-sm"
  class="max-md:size-10 {className}"
  aria-label={label}
  aria-expanded={sidebar.isMobile ? sidebar.openMobile : sidebar.open}
  onclick={(event) => {
    onclick?.(event);
    sidebar.toggle();
  }}
  {...rest}
>
  <Icon name="layout-sidebar" class="size-[18px] rtl:-scale-x-100" />
</Button>
