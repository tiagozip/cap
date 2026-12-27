<script>
import { flushSync } from "svelte";
import { cn } from "../../../lib/utils.js";
import { createSidebar } from "./context.svelte.js";

let {
  open = $bindable(true),
  onOpenChange,
  class: className,
  style,
  children,
  ...rest
} = $props();

let last = null;

const sidebar = createSidebar({
  open: () => open,
  setOpen: (value) => {
    const apply = () =>
      flushSync(() => {
        open = value;
        onOpenChange?.(value);
      });
    if (
      !document.startViewTransition ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      apply();
      return;
    }
    const root = document.documentElement;
    root.dataset.folding = "";
    const slide = document.startViewTransition(apply);
    last = slide;
    slide.ready.catch(() => {});
    slide.finished.finally(() => {
      if (last === slide) delete root.dataset.folding;
    });
  },
});

$effect(() => {
  const root = document.documentElement;
  root.dataset.sidebarShell = "";
  return () => delete root.dataset.sidebarShell;
});

$effect(() => {
  const query = window.matchMedia("(max-width: 767px)");
  const sync = () => {
    sidebar.isMobile = query.matches;
  };
  sync();
  query.addEventListener("change", sync);
  return () => query.removeEventListener("change", sync);
});
</script>

<svelte:window
  onkeydown={(event) => {
    if ((event.key === "b" || (event.code === "KeyB" && !/^[a-z]$/i.test(event.key))) && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      sidebar.toggle();
    }
  }}
/>

<div
  data-slot="sidebar-wrapper"
  style={`--sidebar-width: 16rem;${style ?? ""}`}
  data-inset={!sidebar.isMobile || undefined}
  class={cn("flex min-h-svh w-full data-inset:bg-sidebar", className)}
  {...rest}
>
  {@render children?.()}
</div>
