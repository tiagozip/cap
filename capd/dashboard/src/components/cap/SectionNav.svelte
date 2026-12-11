<script>
import Select from "./Select.svelte";

let {
  items,
  label = "Sections",
  current = $bindable(),
  href = (id) => `#${id}`,
  onselect,
  wrap,
} = $props();

let list = $state(null);
let y = $state(null);
let settled = $state(false);

$effect(() => {
  current;
  items.length;
  if (!list) return;
  const measure = () => {
    y = list.querySelector("[aria-current]")?.parentElement.offsetTop ?? null;
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(list);
  requestAnimationFrame(() => {
    settled = true;
  });
  return () => ro.disconnect();
});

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
  <div class="relative max-lg:hidden">
    {#if y !== null}
      <span
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 top-0 h-8 rounded-md bg-nav-active {settled ? 'motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-(--ease-out)' : ''}"
        style:transform="translateY({y}px)"
      ></span>
    {/if}
    <ul bind:this={list} class="flex flex-col gap-0.5">
      {#each items as it (it.id)}
        <li>
          <a
            href={href(it.id)}
            aria-current={current === it.id ? "page" : undefined}
            class="relative flex h-8 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring {current === it.id
              ? 'font-medium text-foreground'
              : 'text-muted-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground'}"
            onclick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
              e.preventDefault();
              pick(it.id);
            }}
          >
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

<nav class="shrink-0 self-start max-lg:w-full lg:sticky lg:top-16 lg:w-44" aria-label={label}>
  {#if wrap}
    {@render wrap(links)}
  {:else}
    <div class="flex flex-col gap-3">{@render links()}</div>
  {/if}
</nav>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .unsaved {
      animation: unsaved-in 240ms cubic-bezier(0.23, 1, 0.32, 1);
    }
  }
  @keyframes unsaved-in {
    from {
      opacity: 0;
      filter: blur(4px);
    }
  }
</style>
