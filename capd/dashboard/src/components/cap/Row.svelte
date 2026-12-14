<script>
import Tag from "./Tag.svelte";

let {
  label,
  tag,
  for: htmlFor,
  help,
  wide = false,
  muted = false,
  below,
  dense = false,
  children,
} = $props();
</script>

<div class="@container/row">
  <div class="grid items-start {dense ? 'gap-2 py-2' : 'gap-3 py-5'} @max-2xl/row:[&:has(>div:last-child>[role=switch]:only-child,>div:last-child>div>[role=switch]:only-child,>div:last-child>div>div>[role=switch]:only-child)]:grid-cols-[minmax(0,1fr)_auto] @max-2xl/row:[&:has(>div:last-child>[role=switch]:only-child,>div:last-child>div>[role=switch]:only-child,>div:last-child>div>div>[role=switch]:only-child)>div:last-child]:contents @2xl/row:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] @2xl/row:gap-10 {muted ? 'opacity-60' : ''}">
    <div class="flex min-w-0 flex-col gap-1 {help ? '' : 'min-h-9 justify-center'}">
      <div class="flex flex-wrap items-center gap-2">
        {#if htmlFor}
          <label for={htmlFor} class="text-sm font-medium">{label}</label>
        {:else}
          <p class="text-sm font-medium">{label}</p>
        {/if}
        {#if tag}<Tag tone="warning">{tag}</Tag>{/if}
      </div>
      {#if help}<p class="text-sm text-pretty text-muted-foreground">{help}</p>{/if}
    </div>
    <div class="flex min-w-0 flex-col gap-3 {wide ? '' : '@2xl/row:items-end'}">
      {#if help}
        {@render children?.()}
      {:else}
        <div class="flex min-h-9 w-full min-w-0 flex-col justify-center gap-3 {wide ? '' : '@2xl/row:items-end'}">
          {@render children?.()}
        </div>
      {/if}
      {#if below}<div class="col-span-full flex w-full min-w-0 flex-col gap-3 {wide ? '' : '@2xl/row:items-end'}">{@render below()}</div>{/if}
    </div>
  </div>
</div>
