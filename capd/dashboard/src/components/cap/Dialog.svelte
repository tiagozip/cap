<script>
import { tick, untrack } from "svelte";
import { capture, slide, stack } from "../../polish/overlays/stack.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/index.js";

let {
  open = $bindable(true),
  title,
  description,
  size = "sm",
  onclose,
  footer,
  bare = false,
  overlay,
  dim = false,
  guard = false,
  header,
  action,
  onOpenAutoFocus,
  step = 0,
  children,
} = $props();

const key = {};
let content = $state(null);
let shown = untrack(() => step);

$effect(() => {
  if (open && content) return stack(content, key, dim);
});

$effect.pre(() => {
  if (step === shown) return;
  const back = step < shown;
  shown = step;
  const node = untrack(() => open && content);
  if (!node) return;
  const shot = capture(node);
  tick().then(() => {
    if (!node.isConnected) return;
    slide(node, shot, back);
    const field = node.querySelector(
      "input:not([type=hidden], [readonly], [data-leaving] *)",
    );
    if (field) field.focus({ preventScroll: true });
    else if (!node.contains(document.activeElement))
      node.focus({ preventScroll: true });
  });
});

let dismissed = false;
let edge = $state({ top: false, bottom: false });

const watchEdges = (el) => {
  const measure = () => {
    const top = el.scrollTop > 0;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    if (top === edge.top && bottom === edge.bottom) return;
    edge = { top, bottom };
  };
  el.addEventListener("scroll", measure, { passive: true });
  const resize = new ResizeObserver(measure);
  const watch = () => {
    resize.disconnect();
    resize.observe(el);
    for (const child of el.children) resize.observe(child);
  };
  watch();
  const mutate = new MutationObserver(watch);
  mutate.observe(el, { childList: true });
  return () => {
    el.removeEventListener("scroll", measure);
    resize.disconnect();
    mutate.disconnect();
  };
};

const widths = {
  sm: "sm:max-w-md",
  md: "sm:max-w-xl",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-5xl",
};
</script>

<Dialog
  bind:open
  onOpenChange={(v) => {
    if (v) return;
    dismissed = true;
  }}
  onOpenChangeComplete={(v) => {
    if (v || !dismissed) return;
    dismissed = false;
    onclose?.();
  }}
>
  <DialogContent
    bind:ref={content}
    class="flex max-h-[calc(100dvh-1rem-var(--keyboard,0px))] sm:max-h-[calc(100dvh-2rem)] flex-col {widths[size]}"
    overlayClass={dim ? "bg-black/60 dark:bg-black/75" : undefined}
    {onOpenAutoFocus}
    interactOutsideBehavior={guard ? "ignore" : "close"}
  >
    {#if action}
      <div class="absolute end-14 top-5 max-sm:top-4">{@render action()}</div>
    {/if}
    <DialogHeader class={bare ? "sr-only" : action ? "pe-28" : "pe-8"}>
      <DialogTitle class={header ? "sr-only" : "text-balance"}>{title}</DialogTitle>
      {@render header?.()}
      {#if description}
        <DialogDescription class="text-pretty">{description}</DialogDescription>
      {/if}
    </DialogHeader>
    {#if children}
      <div {@attach watchEdges} class="-mx-7 -my-1 flex max-sm:-mx-5 min-h-0 flex-col gap-4 overflow-x-hidden overflow-y-auto border-y ps-7 scroll-end-7 py-1 max-sm:ps-5 max-sm:scroll-end-5 {edge.top ? 'border-t-border' : 'border-t-transparent'} {edge.bottom ? 'border-b-border' : 'border-b-transparent'}">
        {@render children()}
      </div>
    {/if}
    {#if footer}
      <DialogFooter class={bare ? "sm:grid sm:grid-cols-2" : ""}>{@render footer()}</DialogFooter>
    {/if}
    {#if overlay}<div data-still class="contents">{@render overlay()}</div>{/if}
  </DialogContent>
</Dialog>
