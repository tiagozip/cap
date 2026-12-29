<script>
import { Icon } from "../../components/cap/index.js";

let { risks } = $props();
</script>

<ul class="flex flex-col gap-4 pt-1">
  {#each risks as [icon, head, body] (icon)}
    <li class="flex gap-3">
      <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-destructive/12 text-destructive" aria-hidden="true"><Icon name={icon} size={16} /></span>
      <span class="flex flex-col gap-0.5">
        <span class="text-sm font-medium">{head}</span>
        <span class="text-sm text-pretty text-muted-foreground">{body}</span>
      </span>
    </li>
  {/each}
</ul>
