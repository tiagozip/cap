<script>
import BusyFace from "./BusyFace.svelte";
import { buttonVariants } from "./variants.js";

let {
  class: className,
  variant = "default",
  size = "default",
  rounded = false,
  flat = false,
  href,
  type = "button",
  disabled,
  loading,
  onclick,
  ref = $bindable(null),
  children,
  ...rest
} = $props();
</script>

{#if href}
  <a
    bind:this={ref}
    data-slot="button"
    data-variant={variant}
    href={disabled ? undefined : href}
    aria-disabled={disabled || undefined}
    {onclick}
    class={buttonVariants({ variant, size, rounded, flat, class: className })}
    {...rest}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    bind:this={ref}
    data-slot="button"
    data-variant={variant}
    {type}
    {disabled}
    aria-busy={loading || undefined}
    onclick={loading ? (e) => e.preventDefault() : onclick}
    class={buttonVariants({ variant, size, rounded, flat, class: className })}
    {...rest}
  >
    {#if loading === undefined}{@render children?.()}{:else}<BusyFace busy={loading}>{@render children?.()}</BusyFace>{/if}
  </button>
{/if}
