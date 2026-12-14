<script>
import { untrack } from "svelte";
import { app } from "../../lib/state.svelte.js";
import { palette } from "../../lib/ui.svelte.js";
import Button from "../ui/button/Button.svelte";
import Icon from "../ui/icon/Icon.svelte";
import { useSidebar } from "../ui/sidebar/context.svelte.js";
import SidebarTrigger from "../ui/sidebar/SidebarTrigger.svelte";

let {
  title,
  back = null,
  description,
  nav,
  meta,
  actions,
  children,
  class: className = "",
} = $props();

let heading = $state();
let scrolled = $state(false);
const sidebar = useSidebar();

$effect(() => {
  if (!meta || !heading) return;
  let el = heading.parentElement;
  while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY))
    el = el.parentElement;
  const target = el ?? window;
  const read = () => {
    scrolled = (el ? el.scrollTop : window.scrollY) > 4;
  };
  read();
  target.addEventListener("scroll", read, { passive: true });
  return () => target.removeEventListener("scroll", read);
});

$effect(() => {
  const key = app.route.view === "key" ? app.key?.name : null;
  document.title = key ? `${title} – ${key} – Cap` : `${title} – Cap`;
});

$effect(() => {
  title;
  if (!heading || !untrack(() => app.focusHeading)) return;
  app.focusHeading = false;
  heading.focus({ preventScroll: true });
});
</script>

<header class="@container/header notch-shadow sticky top-0 z-40 flex h-12 items-center border-b border-border bg-background ps-2 pe-3 md:pointer-events-none md:h-11 md:items-stretch md:border-b-0 md:bg-transparent md:px-0 md:[&>*:not(:nth-child(4))]:pointer-events-auto {className}">
  <div class="flex shrink-0 md:hidden"><SidebarTrigger label="Open menu" /></div>
  <div class="relative flex min-w-0 items-center ps-1.5 md:rounded-tl-lg md:bg-sidebar md:ps-5 md:pe-2">
    {#if !sidebar.open}<div class="-ms-2.5 me-2 hidden md:flex"><SidebarTrigger label="Open sidebar" aria-keyshortcuts="Control+B Meta+B" /></div>{:else}<div class="-ms-2.5 me-2 hidden md:flex lg:hidden"><SidebarTrigger label="Close sidebar" aria-keyshortcuts="Control+B Meta+B" /></div>{/if}
    {#if back}
      <a href={back.href} class="-ms-1.5 me-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label={back.label} title={back.label}>
        <Icon name="chevron-left" size={16} stroke={2} />
      </a>
    {/if}
    <h1 bind:this={heading} tabindex="-1" {title} class="truncate {nav ? 'md:sr-only' : ''} text-[15px] font-medium text-foreground outline-none">{title}</h1>
    {#if nav}{@render nav()}{/if}
    <span class="absolute start-0 end-0 bottom-0 hidden h-px bg-border md:block"></span>
  </div>
  <svg class="hidden h-11 w-7 shrink-0 md:block" viewBox="0 0 28 44" aria-hidden="true"><path fill="var(--sidebar)" d="M0 0H28C21.5 0 18.6 3 17.6 8.4L14 35.6C13 41 10 44 4 44H0Z" /><clipPath id="notch-ear-l"><rect y="1.25" width="28" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#notch-ear-l)" d="M28 .5C21.8.5 19.1 3 18.1 8.5L14.5 35.5C13.5 40.8 10.3 43.5 4 43.5H0" /></svg>
  <div class="flex min-w-2 flex-1 items-center md:pointer-events-none">{#if meta}<div class="flex min-w-0 items-center gap-3 ps-1 text-[13px] md:pointer-events-auto md:transition-opacity md:duration-150 {scrolled ? 'md:pointer-events-none! md:opacity-0' : ''}">{@render meta()}</div>{/if}</div>
  <Button variant="ghost" size="icon-sm" class="shrink-0 md:hidden [body:has([data-page-search],#evSearch)_&]:hidden" aria-label="Search keys, settings and events" aria-haspopup="dialog" onclick={() => (palette.open = true)}>
    <Icon name="search" />
  </Button>
  {#if actions}
    <svg class="hidden h-11 w-7 shrink-0 md:block [header:not(:has([data-actions]>:not([data-edge])))_&]:hidden!" viewBox="0 0 28 44" aria-hidden="true"><path fill="var(--sidebar)" d="M28 0H0C6.5 0 9.4 3 10.4 8.4L14 35.6C15 41 18 44 24 44H28Z" /><clipPath id="notch-ear-r"><rect y="1.25" width="28" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#notch-ear-r)" d="M0 .5C6.2.5 8.9 3 9.9 8.5L13.5 35.5C14.5 40.8 17.7 43.5 24 43.5H28" /></svg>
    <div data-actions class="relative flex shrink-0 items-center gap-2 has-[>:not([data-edge])]:flex not-has-[>:not([data-edge])]:hidden md:rounded-tr-lg md:bg-sidebar md:pt-[3px] md:pe-[3px] md:pb-1 md:ps-1 md:[&>button]:rounded-[calc(var(--radius)-3px)]">
      {@render actions()}
      <span data-edge class="absolute start-0 end-0 bottom-0 hidden h-px bg-border md:block"></span>
    </div>
  {/if}
</header>
{#if description}<p class="px-4 pt-4 text-sm text-pretty text-muted-foreground md:px-5">{description}</p>{/if}
{#if children}<div class="flex flex-wrap items-center gap-2 px-4 pt-4 md:px-5">{@render children()}</div>{/if}
