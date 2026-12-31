<script>
import { CodeBlock, Icon } from "../../../components/cap/index.js";
import Unfold from "../../../polish/settings-c/Unfold.svelte";

let { parts } = $props();
let open = $state(false);
const panel = $props.id();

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

{#if sides.length}
  <div class="flex min-w-0 flex-col">
    <button type="button" class="flex w-fit cursor-pointer items-center gap-1.5 rounded-sm text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-expanded={open} aria-controls={panel} onclick={() => (open = !open)}><Icon name="down" size={14} class="chevron {open ? '' : '-rotate-90 rtl:rotate-90'}" />{open ? "Hide code" : "Show code"}</button>
    <Unfold {open} id={panel}>
      <div class="flex min-w-0 flex-col gap-4 pt-3">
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
      </div>
    </Unfold>
  </div>
{/if}
