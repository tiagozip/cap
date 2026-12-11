<script>
import BusyFace from "../ui/button/BusyFace.svelte";
import { buttonVariants } from "../ui/button/variants.js";

let {
  variant = "secondary",
  size = "md",
  icon = false,
  href,
  type = "button",
  class: className = "",
  ref = $bindable(null),
  loading,
  onclick,
  children,
  ...rest
} = $props();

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

{#if href}
  <a bind:this={ref} {href} class={classes} {onclick} {...rest}>{@render children?.()}</a>
{:else}
  <button bind:this={ref} {type} class={classes} aria-busy={loading || undefined} onclick={loading ? (e) => e.preventDefault() : onclick} {...rest}>{#if loading === undefined}{@render children?.()}{:else}<BusyFace busy={loading}>{@render children?.()}</BusyFace>{/if}</button>
{/if}
