<script>
import BaseEmpty from "../ui/empty/Empty.svelte";
import EmptyArt from "./EmptyArt.svelte";

let {
  title,
  art,
  variant = "full",
  action,
  children,
  class: className = "",
} = $props();

const filtered = $derived(variant === "filtered");
const heading = $derived(title ?? (filtered ? "No results" : undefined));
</script>

<BaseEmpty class="cap-empty max-w-xl gap-0 {filtered ? 'py-8' : 'py-14'} {className}" data-variant={variant}>
  {#if art}
    <div class={filtered ? "mb-3" : "mb-5"}><EmptyArt name={art} size={filtered ? 40 : 64} /></div>
  {/if}
  <div class="flex max-w-sm flex-col items-center gap-1">
    {#if heading}<div class="text-sm font-medium text-balance text-foreground">{heading}</div>{/if}
    {#if children}<p class="text-[13px]/relaxed text-pretty text-muted-foreground">{@render children()}</p>{/if}
  </div>
  {#if action}
    <div class="flex w-full max-w-xl flex-col items-center {filtered ? 'mt-3' : 'mt-5'}">{@render action()}</div>
  {/if}
</BaseEmpty>

