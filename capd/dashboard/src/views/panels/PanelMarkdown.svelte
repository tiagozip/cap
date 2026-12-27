<script>
import { readMarkdown } from "./markdown.js";

let { text } = $props();
const blocks = $derived(readMarkdown(text));
</script>

{#snippet line(parts)}{#each parts as p, i (i)}{#if p.tag === "a"}<a href={p.url} target="_blank" rel="noopener noreferrer" class="underline decoration-foreground/30 underline-offset-2 [@media(hover:hover)]:hover:decoration-foreground">{p.text}</a>{:else if p.tag === "code"}<code class="rounded-sm bg-muted px-1 py-0.5 font-mono text-[13px]">{p.text}</code>{:else if p.tag}<svelte:element this={p.tag} class={p.tag === "strong" ? "font-medium" : ""}>{p.text}</svelte:element>{:else}{p.text}{/if}{/each}{/snippet}

<div class="flex max-w-[75ch] min-w-0 flex-col gap-2 text-sm [overflow-wrap:anywhere]">
  {#each blocks as b, i (i)}
    {#if b.kind === "heading"}<h3 class="font-medium not-first:mt-2">{@render line(b.lines[0])}</h3>
    {:else if b.kind === "code"}<pre class="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-[13px]">{b.text}</pre>
    {:else if b.kind === "ul" || b.kind === "ol"}
      <svelte:element this={b.kind} class="flex flex-col gap-1 ps-5 {b.kind === 'ul' ? 'list-disc' : 'list-decimal'}">{#each b.lines as l, k (k)}<li>{@render line(l)}</li>{/each}</svelte:element>
    {:else}
      <svelte:element this={b.kind === "quote" ? "blockquote" : "p"} class={b.kind === "quote" ? "border-s-2 border-border ps-3 text-muted-foreground" : ""}>{#each b.lines as l, k (k)}{#if k}<br />{/if}{@render line(l)}{/each}</svelte:element>
    {/if}
  {/each}
</div>
