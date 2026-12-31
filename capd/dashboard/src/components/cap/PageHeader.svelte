<script>
import { untrack } from "svelte";
import { app } from "../../lib/state.svelte.js";
import { palette } from "../../lib/ui.svelte.js";
import { viewOnly } from "../../views/keyTabs.js";
import Button from "../ui/button/Button.svelte";
import Icon from "../ui/icon/Icon.svelte";
import { useSidebar } from "../ui/sidebar/context.svelte.js";
import SidebarTrigger from "../ui/sidebar/SidebarTrigger.svelte";
import Tag from "./Tag.svelte";

const EDGES = 10;

let {
  title,
  back = null,
  description,
  nav,
  meta,
  actions,
  children,
  bare = false,
  class: className = "",
} = $props();

let heading = $state();
let filled = $state(true);
const noticeEmpty = (el) => {
  const watch = new ResizeObserver(() => {
    filled = el.offsetWidth > EDGES;
  });
  watch.observe(el);
  return () => watch.disconnect();
};
let scrolled = $state(false);
const sidebar = useSidebar();
const plain = $derived(bare && sidebar.open);

$effect(() => {
  if (!meta || !heading) return;
  const el = heading.closest("#main");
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

let named = null;
$effect(() => {
  const stayed = named === title;
  if (!heading || !app.focusHeading) return;
  named = title;
  untrack(() => {
    app.focusHeading = false;
  });
  requestAnimationFrame(() => {
    const at = document.activeElement;
    const typing =
      at?.matches("input, textarea") &&
      document.getElementById("main")?.contains(at);
    const loose = at === document.body || at?.closest("[data-slot=palette]");
    if (stayed ? loose : !typing) heading?.focus({ preventScroll: true });
  });
});
</script>

<header class="@container/header notch-shadow sticky top-0 z-40 flex h-12 items-center border-b border-border bg-background ps-1 pe-3 md:pointer-events-none md:h-11 md:items-stretch md:border-b-0 md:bg-transparent md:px-0 md:[&>*:not(:nth-child(4))]:pointer-events-auto {bare ? 'border-transparent' : ''} {className}">
  <div class="flex shrink-0 md:hidden"><SidebarTrigger label="Open menu" /></div>
  <div class="relative isolate flex min-w-0 items-center ps-0.5 md:ps-5">
    {#if !sidebar.open}<div class="-ms-2.5 me-2 hidden md:flex"><SidebarTrigger label="Open sidebar" aria-keyshortcuts="Control+B Meta+B" /></div>{/if}
    {#if back}
      <a href={back.href} class="-ms-1.5 me-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground" aria-label={back.label} title={back.label}>
        <Icon name="chevron-left" size={16} stroke={2} />
      </a>
    {/if}
    <h1 bind:this={heading} tabindex="-1" {title} class="truncate {bare ? 'sr-only' : nav ? 'md:sr-only' : ''} text-[15px] font-medium text-foreground outline-none">{title}</h1>
    {#if nav}{@render nav()}{/if}
    {#if app.route.view === "key" && viewOnly(app.route.tab, app.route.siteKey)}<span class="ms-2.5 shrink-0"><Tag>View only</Tag></span>{/if}
    <div data-edge aria-hidden="true" class="pointer-events-none absolute inset-y-0 left-0 -right-11 -z-10 hidden overflow-hidden rounded-tl-lg {plain ? '' : 'md:block'}">
      <div data-slab class="absolute inset-y-0 left-0 right-11 border-b border-border bg-sidebar">
        <svg class="absolute top-0 left-full h-11 w-11" viewBox="0 0 44 44"><path fill="var(--sidebar)" d="M0 0H44V.5C33 .5 28.4 5.5 25.5 13L18.5 31C15.6 38.5 11 43.5 0 43.5V44H0Z" /><clipPath id="notch-ear-l"><rect y="1.25" width="44" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#notch-ear-l)" d="M44 .5C33 .5 28.4 5.5 25.5 13L18.5 31C15.6 38.5 11 43.5 0 43.5" /></svg>
      </div>
    </div>
  </div>
  <div class="hidden w-11 shrink-0 md:block" aria-hidden="true"></div>
  <div class="flex min-w-2 flex-1 items-center md:pointer-events-none">{#if meta}<div class="flex min-w-0 items-center gap-3 ps-1 text-[13px] md:pointer-events-auto md:transition-opacity md:duration-150 {scrolled ? 'md:pointer-events-none! md:opacity-0' : ''}">{@render meta()}</div>{/if}</div>
  <Button variant="ghost" size="icon-sm" class="size-10 shrink-0 md:hidden [body:has([data-page-search],#evSearch)_&]:hidden" aria-label="Search keys, settings and events" aria-haspopup="dialog" onclick={() => (palette.open = true)}>
    <Icon name="search" />
  </Button>
  {#if actions}
    <div class="hidden w-11 shrink-0 {filled ? 'md:block' : ''} [header:not(:has([data-actions]>:not([data-edge])))_&]:hidden!" aria-hidden="true"></div>
    <div data-actions {@attach noticeEmpty} class="relative isolate flex shrink-0 items-center gap-2 has-[>:not([data-edge])]:flex not-has-[>:not([data-edge])]:hidden md:pe-3 md:[&>:first-child]:-ms-2 md:[&_[data-button]]:px-2">
      {@render actions()}
      <div data-edge aria-hidden="true" class="pointer-events-none absolute inset-y-0 -left-[40rem] right-0 -z-10 hidden overflow-hidden rounded-tr-lg {filled ? 'md:block' : ''}">
        <div data-slab class="absolute inset-y-0 left-[40rem] -right-[40rem] border-b border-border bg-sidebar">
          <svg class="absolute top-0 right-full h-11 w-11" viewBox="0 0 44 44"><path fill="var(--sidebar)" d="M44 0H0V.5C11 .5 15.6 5.5 18.5 13L25.5 31C28.4 38.5 33 43.5 44 43.5V44H44Z" /><clipPath id="notch-ear-r"><rect y="1.25" width="44" height="44" /></clipPath><path fill="none" stroke="var(--border)" clip-path="url(#notch-ear-r)" d="M0 .5C11 .5 15.6 5.5 18.5 13L25.5 31C28.4 38.5 33 43.5 44 43.5" /></svg>
        </div>
      </div>
    </div>
  {/if}
</header>
{#if description}<p class="px-4 pt-4 text-sm text-pretty text-muted-foreground md:px-5">{description}</p>{/if}
{#if children}<div class="flex flex-wrap items-center gap-2 px-4 pt-4 md:px-5">{@render children()}</div>{/if}
