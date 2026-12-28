<script>
import { cn } from "../../../lib/utils.js";

let { class: className, isActive = false, href, children, ...rest } = $props();
</script>

<svelte:element
  this={href ? "a" : "button"}
  {href}
  type={href ? undefined : "button"}
  data-slot="sidebar-menu-button"
  data-sidebar="menu-button"
  data-active={isActive || undefined}
  aria-current={href && isActive ? "page" : undefined}
  class={cn(
    "flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-start text-sm ring-sidebar-ring outline-none transition-[box-shadow] disabled:pointer-events-none disabled:opacity-50 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground data-[state=open]:hover:bg-sidebar-accent data-[state=open]:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:shrink-0 [&>span:last-child]:truncate",
    className,
  )}
  {...rest}
>
  {@render children?.()}
</svelte:element>
