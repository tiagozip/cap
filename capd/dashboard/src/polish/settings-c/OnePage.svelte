<script>
let { nav, children } = $props();
</script>

{#snippet list()}
  <div class="page flex w-full min-w-0 flex-1 flex-col gap-6">{@render children()}</div>
{/snippet}

{#if nav}
  <div id="configBody" class="flex items-start gap-10 px-4 pt-5 pb-20 max-lg:flex-col max-lg:gap-5 md:px-5">
    {@render nav()}
    {@render list()}
  </div>
{:else}
  <div id="configBody" class="flex w-full justify-center px-4 pt-6 pb-20 md:px-5">{@render list()}</div>
{/if}

<style>
  .page {
    max-width: 52rem;
  }

  .page > :global(*) {
    transition: opacity 100ms ease-out;
  }

  .page > :global(:is(:has(div[aria-busy="true"]), :has(div[aria-busy="true"]) ~ *)) {
    visibility: hidden;
    opacity: 0;
    transition: none;
  }
</style>
