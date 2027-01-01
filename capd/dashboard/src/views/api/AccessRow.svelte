<script>
import { Tag } from "../../components/cap/index.js";
import { ago } from "../../lib/format.js";
import { unfold } from "../../polish/settings-c/motion.js";
import { reach, reachNames } from "./reach.js";

let { item, readonly, used, problem, note, icon, name, end } = $props();
</script>

<li class="grid" transition:unfold>
  <div class="min-h-0 min-w-0">
    <div class="access-row relative isolate flex items-center gap-3 py-2.5 text-sm">
      <span class="grid size-5 shrink-0 place-items-center text-muted-foreground">{@render icon()}</span>
      <div class="access-cells min-w-0 flex-1">
        <div class="flex min-w-0 font-medium">{@render name()}</div>
        <div class="access-facts text-muted-foreground tabular-nums" title={note}>
          {#if problem}
            <span class="access-problem"><Tag tone="danger">{problem}</Tag></span>
          {:else}
            <span class="shrink-0"><Tag>{readonly ? "Read-only" : "Full access"}</Tag></span>
            <span class="truncate" title={reachNames(item).join(", ") || undefined}>{reach(item)}</span>
            <span class="access-used shrink-0">{#if used !== undefined}{used ? `Used ${ago(used)}` : "Never used"}{/if}</span>
          {/if}
        </div>
      </div>
      <span class="access-end flex shrink-0 items-center justify-end">{@render end()}</span>
    </div>
  </div>
</li>

<style>
  .access-row {
    min-height: 3.25rem;
  }

  .access-cells {
    display: grid;
    row-gap: 0.25rem;
  }

  .access-facts {
    display: flex;
    min-width: 0;
    align-items: center;
    column-gap: 0.625rem;
  }

  .access-end {
    width: 1.75rem;
  }

  @container (min-width: 36rem) {
    .access-cells {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      column-gap: 1.5rem;
    }

    .access-facts {
      display: grid;
      grid-template-columns: 5rem 8rem 6rem;
      column-gap: 1.5rem;
    }

    .access-problem {
      grid-column: 1 / -1;
    }

    .access-used {
      text-align: end;
    }
  }
</style>
