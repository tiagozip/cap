<script>
let { items, label } = $props();
</script>

<nav class="flex gap-1 px-2 md:px-3" aria-label={label}>
  {#each items as t (t.href)}
    <a
      href={t.href}
      aria-current={t.current ? "page" : undefined}
      class="relative flex h-12 items-center rounded-sm px-2 text-sm font-medium whitespace-nowrap outline-none after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset {t.current ? 'text-foreground after:bg-foreground' : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
      onclick={t.onclick}
    >{t.label}</a>
  {/each}
</nav>
