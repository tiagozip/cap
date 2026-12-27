<script>
let {
  data,
  loading,
  error,
  empty = false,
  sample,
  form = false,
  class: className = "",
  children,
  errorMessage,
  emptyMessage,
} = $props();

const waiting = $derived(loading ?? (data == null && !error && !empty));
</script>

<div
  class={[className, waiting && "waiting"]}
  inert={waiting}
  aria-busy={waiting}
  aria-hidden={waiting || undefined}
>
  {#if error}
    {@render errorMessage?.(error)}
  {:else if empty}
    {@render emptyMessage?.()}
  {:else}
    {#key waiting && !form}
      {@render children(waiting ? sample : data)}
    {/key}
  {/if}
</div>

<style>
  .waiting {
    visibility: hidden;
  }
</style>
