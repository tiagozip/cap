<script module>
export const SECTION = Symbol("section");
</script>

<script>
import { setContext } from "svelte";

let { id, title, action, children, onsubmit, untitled = false } = $props();
const uid = $props.id();

let handed = $state();
setContext(SECTION, {
  id: uid,
  get title() {
    return title;
  },
  hand: (given) => {
    handed = given;
    return () => {
      handed = undefined;
    };
  },
});
const shown = $derived(action ?? handed);
</script>

{#snippet body()}
  <div class={untitled ? "sr-only" : "mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1"}>
    <h2 id={uid} class="text-xl font-semibold tracking-tight">{title}</h2>
    {#if shown}<div class="flex items-center gap-2">{@render shown()}</div>{/if}
  </div>
  <div class="flex flex-col gap-6">{@render children()}</div>
{/snippet}

{#if onsubmit}
  <form {id} class="scroll-mt-16 not-first:pt-2 max-md:scroll-mt-28" novalidate aria-labelledby={uid} {onsubmit}>{@render body()}</form>
{:else}
  <section {id} class="scroll-mt-16 not-first:pt-2 max-md:scroll-mt-28" aria-labelledby={uid}>{@render body()}</section>
{/if}
