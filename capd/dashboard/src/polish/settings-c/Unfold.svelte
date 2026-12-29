<script>
import { unfold } from "./motion.js";

let { open, id, nested = false, class: className = "", children } = $props();
</script>

{#if open}
  <div {id} data-nested={nested || undefined} class="grid w-full min-w-0" transition:unfold>
    <div class="min-h-0 min-w-0">
      <div class={className}>{@render children()}</div>
    </div>
  </div>
{/if}

<style>
  :global(:has(+ [data-nested])) {
    border-bottom-color: transparent;
  }

  [data-nested] > div > div {
    margin-block-end: 1.25rem;
    border-inline-start: 2px solid var(--border);
    padding-inline-start: 1.25rem;

    > :global(:last-child > .row) {
      padding-block-end: 0.125rem;
    }
  }

  [data-nested]:has(+ :global([data-nested])) > div > div {
    margin-block-end: -1px;

    > :global(:last-child > .row) {
      padding-block-end: 1rem;
    }
  }

  :global(:not([data-nested])) + [data-nested] > div > div > :global(:first-child > .row) {
    padding-block-start: 0.125rem;
  }

  :global([data-nested]) + [data-nested] > div > div > :global(:first-child) {
    border-block-start: 1px solid var(--border);
  }
</style>
