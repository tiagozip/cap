<script>
import { swatchFill } from "./colors.js";

let { title, note, rows = [], total, hint, children } = $props();
</script>

<p class="font-medium text-pretty tabular-nums">{title}</p>
{#if note}<p class="text-muted-foreground">{note}</p>{/if}
{#if rows.length}
  <ul class="mt-2 flex flex-col gap-1.5">
    {#each rows as r (r.id ?? r.label)}
      <li class="flex items-center gap-2 {r.strong ? 'font-medium text-foreground' : 'text-muted-foreground'} {r.off ? 'opacity-45' : ''}">
        {#if r.line}
          <span class="h-[1.5px] w-2 shrink-0 bg-foreground/70"></span>
        {:else if r.color}
          <span class="size-2 shrink-0 rounded-[2px]" style:background={swatchFill(r.color)}></span>
        {/if}
        <span class="min-w-0 truncate">{r.label}</span>
        <span class="ms-auto text-end font-normal text-faint-foreground @max-[170px]:hidden tabular-nums">{r.share ?? ""}</span>
        <span class="min-w-10 text-end @max-[170px]:ms-auto font-medium text-foreground tabular-nums">{r.value}</span>
      </li>
    {/each}
  </ul>
{/if}
{#if total != null}
  <p class="mt-2 flex border-t border-border pt-2 text-muted-foreground">
    {total.label}
    <span class="ms-auto font-medium text-foreground tabular-nums">{total.value}</span>
  </p>
{/if}
{@render children?.()}
{#if hint}<p class="mt-2 border-t border-border pt-2 text-faint-foreground">{hint}</p>{/if}
