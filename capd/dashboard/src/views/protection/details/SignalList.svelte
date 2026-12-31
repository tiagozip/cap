<script>
import AgentIcon from "../../../components/cap/AgentIcon.svelte";
import { CopyText, Icon } from "../../../components/cap/index.js";
import { compact } from "../../../lib/format.js";
import Unfold from "../../../polish/settings-c/Unfold.svelte";
import CodeParts from "./CodeParts.svelte";

let { items } = $props();
let open = $state(null);
const base = $props.id();
</script>

<ul class="divide-y divide-border">
  {#each items as item, i (item.id)}
    {@const on = open === item.id}
    <li>
      <button
        type="button"
        class="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-sm py-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
        aria-expanded={on}
        aria-controls="{base}-{i}"
        onclick={() => (open = on ? null : item.id)}
      >
        <Icon name="down" size={14} class="shrink-0 text-muted-foreground chevron {on ? '' : '-rotate-90 rtl:rotate-90'}" />
        {#if item.agent}<AgentIcon id={item.agent} size={16} />{/if}
        <span class="min-w-0 flex-1 text-pretty">{item.text}</span>
        {#if item.count != null}<span class="shrink-0 text-[13px] tabular-nums {item.count ? 'text-muted-foreground' : 'text-faint-foreground'}">{compact(item.count)}</span>{/if}
      </button>
      <Unfold open={on} id="{base}-{i}">
          <div class="flex flex-col gap-4 pt-1 pb-4 ps-6">
            {#each item.about ?? [] as paragraph (paragraph)}<p class="text-sm text-pretty">{paragraph}</p>{/each}
            <CopyText value={item.id} label="Copy ID" />
            <CodeParts parts={item.parts} />
          </div>
      </Unfold>
    </li>
  {/each}
</ul>
