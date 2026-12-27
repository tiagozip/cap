<script>
import Icon from "../Icon.svelte";
import Select from "./Select.svelte";

let {
  items,
  label = "Sections",
  current = $bindable(),
  href = (id) => `#${id}`,
  onselect,
  wrap,
  class: cls = "",
} = $props();

const pick = (id) => {
  current = id;
  onselect?.(id);
};
</script>

{#snippet links()}
  <Select
    class="w-full lg:hidden"
    aria-label={label}
    options={items.map((it) => [it.id, it.dot ? `${it.label}, unsaved` : it.label])}
    bind:value={() => current, pick}
  />
  <div class="max-lg:hidden">
    <ul class="flex flex-col gap-0.5">
      {#each items as it (it.id)}
        <li>
          <a
            href={href(it.id)}
            aria-current={current === it.id ? "page" : undefined}
            class="trail flex h-8 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring {current === it.id
              ? 'bg-nav-active font-medium text-foreground'
              : 'text-muted-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground'}"
            onclick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
              e.preventDefault();
              pick(it.id);
            }}
          >
            {#if it.icon}<Icon name={it.icon} size={15} class="shrink-0" />{/if}
            <span class="min-w-0 truncate">{it.label}</span>
            {#if it.dot}
              <span class="unsaved shrink-0 text-xs font-normal text-muted-foreground ms-auto"><span class="sr-only">, </span>Unsaved</span>
            {/if}
          </a>
        </li>
      {/each}
    </ul>
  </div>
{/snippet}

<nav class="shrink-0 self-start max-lg:w-full lg:sticky lg:top-16 {cls || 'lg:w-44'}" aria-label={label}>
  {#if wrap}
    {@render wrap(links)}
  {:else}
    <div class="flex flex-col gap-3">{@render links()}</div>
  {/if}
</nav>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .unsaved {
      animation: unsaved-in 180ms cubic-bezier(0.23, 1, 0.32, 1);
    }
  }
  @keyframes unsaved-in {
    from {
      opacity: 0;
      filter: blur(4px);
    }
  }
</style>
