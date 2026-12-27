<script>
import { Dialog } from "bits-ui";
import { cn } from "../../../lib/utils.js";
import "../../../polish/overlays/motion.css";
import { swipe } from "../../../polish/overlays/swipe.js";
import Icon from "../icon/Icon.svelte";

let {
  class: className,
  side,
  showCloseButton = true,
  overlayClass,
  children,
  ...rest
} = $props();

let ref = $state(null);
const physicalSide = $derived(
  side ??
    (globalThis.document?.documentElement.dir === "rtl" ? "left" : "right"),
);

$effect(() => {
  if (ref) return swipe(ref, physicalSide);
});
</script>

<Dialog.Portal>
  <Dialog.Overlay
    data-slot="sheet-overlay"
    class={cn(
      "fixed inset-0 z-50 bg-black/25 dark:bg-black/40",
      overlayClass,
    )}
  />
  <Dialog.Content
    bind:ref
    data-slot="sheet-content"
    data-side={physicalSide}
    class={cn(
      "fixed z-50 flex flex-col overflow-hidden rounded-3xl bg-popover bg-clip-padding text-sm text-popover-foreground outline-none",
      "data-[side=left]:inset-y-2 data-[side=left]:left-2 sm:data-[side=left]:inset-y-3 sm:data-[side=left]:left-3 data-[side=left]:w-[440px] data-[side=left]:max-w-[calc(100%-1rem)]",
      "data-[side=right]:inset-y-2 data-[side=right]:right-2 sm:data-[side=right]:inset-y-3 sm:data-[side=right]:right-3 data-[side=right]:w-[440px] data-[side=right]:max-w-[calc(100%-1rem)]",
      className,
    )}
    {...rest}
  >
    {@render children?.()}
    {#if showCloseButton}
      <Dialog.Close
        data-slot="sheet-close"
        class="absolute end-4 top-4 inline-flex size-8 cursor-pointer pointer-coarse:size-10 items-center justify-center rounded-lg text-muted-foreground outline-none active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 transition-[scale] duration-150 ease-out [@media(hover:hover)]:hover:bg-foreground/7 [@media(hover:hover)]:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"
      >
        <Icon name="x" class="size-4" />
        <span class="sr-only">Close</span>
      </Dialog.Close>
    {/if}
  </Dialog.Content>
</Dialog.Portal>
