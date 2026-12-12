<script>
import { MediaQuery } from "svelte/reactivity";
import Icon from "../Icon.svelte";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../ui/index.js";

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
  children,
} = $props();

let edited = $state(false);
const wide = new MediaQuery("min-width: 80rem");
const inPane = $derived(docked && wide.current);

const close = () => {
  open = false;
  edited = false;
  onclose?.();
};

const toPane = (node) => {
  document.getElementById("detail-pane")?.append(node);
  node.focus({ preventScroll: true });
  return () => node.remove();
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
  class="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
  aria-label="Close"
  aria-keyshortcuts="Escape"
  onclick={close}
>
  <Icon name="x" size={16} />
</button>
{/snippet}

{#snippet head(Title, Description)}
  {#if lead}{@render lead()}{/if}
  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
    <Title class="truncate {titleClass}">{title}</Title>
    {#if description}<Description class="truncate">{description}</Description>{/if}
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
      class="cap-pane flex min-h-0 w-[30rem] shrink-0 flex-col border-s border-border bg-background outline-none 2xl:w-[34rem]"
    >
      <header class="flex min-h-16 shrink-0 items-center gap-3 border-b border-border px-5 py-3">
        {#if lead}{@render lead()}{/if}
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 class="truncate text-base font-semibold {titleClass}">{title}</h2>
          {#if description}<p class="truncate text-sm text-muted-foreground">{description}</p>{/if}
        </div>
        <div class="flex shrink-0 items-center gap-1">
          {#if actions}{@render actions()}{/if}
          {@render closeButton()}
        </div>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-5 [--pane-bg:var(--background)]">{@render children()}</div>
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
      <SheetHeader class="flex-row items-center gap-3 border-b border-border px-5 pe-4">
        {@render head(SheetTitle, SheetDescription)}
      </SheetHeader>
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-5 [--pane-bg:var(--popover)]">{@render children()}</div>
    </SheetContent>
  </Sheet>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .cap-pane {
      animation: cap-pane-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  @keyframes cap-pane-in {
    from {
      opacity: 0;
      translate: 12px 0;
    }
  }
</style>
