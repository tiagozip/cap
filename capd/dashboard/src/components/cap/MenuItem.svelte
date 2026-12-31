<script>
import { edits } from "../../lib/me.svelte.js";
import Icon from "../Icon.svelte";
import { DropdownMenuItem } from "../ui/index.js";

let {
  icon,
  lead,
  inset = false,
  danger = false,
  primary = false,
  href,
  onselect,
  hint,
  needs,
  disabled = false,
  children,
} = $props();
const variant = $derived(danger ? "destructive" : "default");
</script>

{#snippet body()}
  {#if lead}<span class="grid size-5 shrink-0 place-items-center" aria-hidden="true">{@render lead()}</span>{:else if icon}<Icon name={icon} size={16} class={danger ? "" : "text-muted-foreground"} />{:else if inset}<span class="size-4 shrink-0" aria-hidden="true"></span>{/if}
  <span class="min-w-0 flex-1">{@render children()}</span>
  {#if hint}<span class="shrink-0 ps-4 text-xs text-muted-foreground tabular-nums">{hint}</span>{/if}
{/snippet}

{#if needs && !edits(needs)}{:else if href}
  <DropdownMenuItem {variant} {disabled} onSelect={onselect}>
    {#snippet child({ props })}
      <a {href} {...props} target={href.startsWith("http") ? "_blank" : undefined} rel="noopener">{@render body()}</a>
    {/snippet}
  </DropdownMenuItem>
{:else}
  <DropdownMenuItem {variant} {disabled} class={primary ? "bg-brand/12 font-medium" : ""} onSelect={onselect}>{@render body()}</DropdownMenuItem>
{/if}
