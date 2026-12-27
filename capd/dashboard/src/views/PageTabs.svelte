<script>
import { LinkTabs } from "../components/cap/index.js";
import { app, heading, navigate, pageHref } from "../lib/state.svelte.js";
import { keyTab } from "./keyTabs.js";

let { items, label, compact = false, class: className = "" } = $props();

const siteKey = $derived(app.key.siteKey);
const tab = $derived(keyTab(heading().tab, siteKey));
const links = $derived(
  items.map((t) => ({
    href: pageHref(`/keys/${siteKey}/${t.id}`),
    label: t.label,
    current: tab === t.id || !!t.tabs?.includes(tab),
    onclick: (e) => {
      e.preventDefault();
      navigate({ view: "key", siteKey, tab: t.id });
    },
  })),
);
</script>

{#if compact}
  <div class="-ms-2 w-fit {className}"><LinkTabs {label} items={links} /></div>
{:else}
  <nav class="flex h-full items-stretch gap-5 {className}" aria-label={label}>
    {#each links as t (t.href)}
      <a
        href={t.href}
        aria-current={t.current ? "page" : undefined}
        class="group flex min-w-6 items-center justify-center rounded-sm text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onclick={t.onclick}
      ><span class="trail -mx-2 rounded-md px-2 py-0.5 {t.current ? 'text-foreground' : 'text-foreground/45 [@media(hover:hover)]:group-hover:bg-nav-hover [@media(hover:hover)]:group-hover:text-foreground'}">{t.label}</span></a>
    {/each}
  </nav>
{/if}
