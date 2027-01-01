<script>
import { Icon, Select } from "../../components/cap/index.js";

let { pages, page, href, onpage } = $props();

const pick = (e, id) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  onpage(id);
};
</script>

<Select
  class="w-full lg:hidden"
  aria-label="Settings page"
  options={pages.map((p) => [p.id, p.dot ? `${p.label}, unsaved` : p.label])}
  bind:value={() => page, onpage}
/>
<ul class="flex flex-col gap-0.5 max-lg:hidden">
  {#each pages as p (p.id)}
    {@const open = p.id === page}
    <li>
      <a
        href={href(p.id)}
        aria-current={open ? "page" : undefined}
        class="trail flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring {open
          ? 'bg-nav-active text-foreground'
          : 'text-muted-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground'}"
        onclick={(e) => pick(e, p.id)}
      >
        <Icon name={p.icon} size={16} class="shrink-0 {open ? '' : 'text-faint-foreground'}" />
        <span class="min-w-0 truncate">{p.label}</span>
        {#if p.dot}<span class="ms-auto shrink-0 text-xs font-normal text-muted-foreground"><span class="sr-only">, </span>Unsaved</span>{/if}
      </a>
    </li>
  {/each}
</ul>
