<script>
import { lockState } from "../../lib/locked.js";
import { edits } from "../../lib/me.svelte.js";
import { buttonVariants } from "../ui/button/variants.js";
import Progress from "./Progress.svelte";

let {
  variant = "secondary",
  size = "md",
  icon = false,
  href,
  type = "button",
  class: className = "",
  ref = $bindable(null),
  loading,
  complete,
  progress,
  completed = "Signed in",
  needs,
  view = false,
  onclick,
  children,
  ...rest
} = $props();

const locked = lockState();
const VARIANTS = {
  primary: "default",
  secondary: "outline",
  ghost: "ghost",
  danger: "destructive",
  "danger-ghost": "ghost",
  link: "link",
};
const SIZES = {
  sm: ["default", "icon"],
  md: ["lg", "icon-lg"],
  lg: ["lg", "icon-lg"],
};

const classes = $derived(
  buttonVariants({
    variant: VARIANTS[variant],
    size: SIZES[size][icon ? 1 : 0],
    class: `cursor-pointer ${variant === "danger-ghost" ? "text-destructive" : ""} ${className}`,
  }),
);
</script>

{#if needs && !edits(needs)}{:else if href}
  <a bind:this={ref} data-button {href} class={classes} {onclick} {...rest}>{@render children?.()}</a>
{:else}
  <button bind:this={ref} data-button {type} class={classes} aria-busy={loading || undefined} onclick={loading ? (e) => e.preventDefault() : onclick} {...rest} disabled={rest.disabled || (!view && locked())}>
    {#if progress}
      <span class="inline-flex items-center gap-1.5" class:opacity-0={loading || complete} aria-hidden={loading || complete || undefined}>{@render children?.()}</span>
      {#if loading || complete}
        <span class="absolute inset-0 flex items-center justify-center" role="status"><Progress {complete} /><span class="sr-only">{complete ? completed : progress}</span></span>
      {/if}
    {:else}
      {@render children?.()}
    {/if}
  </button>
{/if}
