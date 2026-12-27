<script>
import { CodeBlock, Icon } from "../../../components/cap/index.js";

let { parts } = $props();

const SIDES = [
  ["browser", "In the browser"],
  ["server", "On your server"],
];
const merged = (list) =>
  [...new Set(list.map((p) => p.file))].map((file) => {
    const same = list.filter((p) => p.file === file);
    return { ...same[0], code: same.map((p) => p.code).join("\n\n") };
  });
const sides = $derived(
  SIDES.map(([side, label]) => ({
    label,
    parts: merged(parts.filter((p) => p.side === side)),
  })).filter((s) => s.parts.length),
);
</script>

{#each sides as { label, parts: files } (label)}
  <div class="flex min-w-0 flex-col gap-2">
    <h4 class="text-[13px] text-muted-foreground">{label}</h4>
    {#each files as part (part.file)}
      <CodeBlock code={part.code} filename={part.file} language="js" lineNumbers={false} wrap download={false} class="flex max-h-96 flex-col rounded-lg [&>div]:min-h-0 [&>div]:overflow-y-auto [&_pre]:text-xs/5">
        {#snippet actions(style)}
          {#if part.url}<a href={part.url} target="_blank" rel="noopener" class={style} aria-label="Open {part.file} on GitHub" title="Open on GitHub"><Icon name="external" size={15} /></a>{/if}
        {/snippet}
      </CodeBlock>
    {/each}
  </div>
{/each}
