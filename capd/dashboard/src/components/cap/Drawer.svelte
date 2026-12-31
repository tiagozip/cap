<script>
import { untrack } from "svelte";
import { MediaQuery } from "svelte/reactivity";
import { holdBack } from "../../lib/state.svelte.js";
import Icon from "../Icon.svelte";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../ui/index.js";
import ScrollThumb from "./ScrollThumb.svelte";

let {
  open = $bindable(false),
  title,
  description,
  lead,
  titleClass = "",
  stacked = false,
  docked = false,
  onclose,
  actions,
  footer,
  children,
} = $props();

let edited = $state(false);
let body = $state(null);
const wide = new MediaQuery("min-width: 80rem");
const inPane = $derived(docked && wide.current);

const close = () => {
  open = false;
  edited = false;
  onclose?.();
};

$effect(() => {
  if (open) return untrack(() => holdBack(close));
});

const toPane = (node) => {
  const opener = document.activeElement;
  document.getElementById("detail-pane")?.append(node);
  node.focus({ preventScroll: true });
  return () => {
    node.remove();
    if (document.activeElement === document.body)
      opener?.focus({ preventScroll: true });
  };
};

const closeOnEscape = (ev) => {
  if (
    !inPane ||
    !open ||
    ev.key !== "Escape" ||
    ev.defaultPrevented ||
    document.querySelector(
      "[role=dialog][data-state=open], [role=menu][data-state=open], [role=listbox]",
    )
  )
    return;
  ev.preventDefault();
  close();
};
</script>

<svelte:window onkeydown={closeOnEscape} />

{#snippet closeButton()}
<button
  type="button"
  class="-me-2.5 flex size-8 pointer-coarse:size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-[scale] duration-150 ease-out active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/7 [@media(hover:hover)]:hover:text-foreground"
  aria-label="Close"
  aria-keyshortcuts="Escape"
  onclick={close}
>
  <Icon name="x" size={16} />
</button>
{/snippet}

{#snippet head(Title, Description)}
  {#if lead}{@render lead()}{/if}
  <div class="flex min-w-0 flex-1 flex-col">
    <Title class="truncate leading-5 {titleClass}">{title}</Title>
    {#if description}<Description class="line-clamp-2 text-pretty">{description}</Description>{/if}
  </div>
  <div class="flex shrink-0 items-center gap-1">
    {#if actions}{@render actions()}{/if}
    {@render closeButton()}
  </div>
{/snippet}

{#if inPane}
  {#if open}
    <aside
      {@attach toPane}
      tabindex="-1"
      aria-label={title}
      class="absolute inset-y-0 end-0 z-45 flex w-[30rem] flex-col border-s border-border bg-background shadow-[-1px_0_2px_rgb(0_0_0/0.03),-8px_0_24px_rgb(0_0_0/0.06)] outline-none dark:shadow-[-1px_0_2px_rgb(0_0_0/0.15),-8px_0_24px_rgb(0_0_0/0.3)] 2xl:w-[34rem]"
    >
      <header class="flex min-h-16 shrink-0 items-center gap-3 border-b border-border px-5 py-3">
        {#if lead}{@render lead()}{/if}
        <div class="flex min-w-0 flex-1 flex-col">
          <h2 class="truncate text-base leading-5 font-semibold {titleClass}">{title}</h2>
          {#if description}<p class="line-clamp-2 text-sm text-pretty text-muted-foreground">{description}</p>{/if}
        </div>
        <div class="flex shrink-0 items-center gap-1">
          {#if actions}{@render actions()}{/if}
          {@render closeButton()}
        </div>
      </header>
      <div bind:this={body} class="min-h-0 flex-1 overflow-y-auto px-5 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [--pane-bg:var(--background)]">{@render children()}</div>
      <ScrollThumb of={body} />
    </aside>
  {/if}
{:else}
  <Sheet
    bind:open
    onOpenChange={(v) => {
      if (v) return;
      edited = false;
      onclose?.();
    }}
  >
    <SheetContent
      showCloseButton={false}
      class="data-[side=right]:w-[34rem] {stacked ? 'z-[94]' : ''}"
      overlayClass={stacked ? "z-[94]" : ""}
      interactOutsideBehavior={edited ? "ignore" : "close"}
      oninput={() => (edited = true)}
      onchange={() => (edited = true)}
    >
      <SheetHeader class="flex-row items-center gap-3 border-b border-border px-5">
        {@render head(SheetTitle, SheetDescription)}
      </SheetHeader>
      <div bind:this={body} class="min-h-0 flex-1 overflow-y-auto px-5 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [--pane-bg:var(--popover)]">{@render children()}</div>
      <ScrollThumb of={body} />
      {#if footer}{@render footer()}{/if}
    </SheetContent>
  </Sheet>
{/if}
