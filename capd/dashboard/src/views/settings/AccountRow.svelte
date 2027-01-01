<script>
import { Icon } from "../../components/cap/index.js";

let {
  icon,
  mark,
  label,
  title,
  detail,
  tag,
  value,
  time,
  timeTitle,
  columns = false,
  tight = false,
  editor,
  below,
  children,
} = $props();

const facts = $derived(
  value && time
    ? `${value}, ${time[0].toLowerCase()}${time.slice(1)}`
    : value || time,
);
</script>

<div class="line" class:tight>
  <div class="flex min-h-12 items-center gap-3 py-2 text-sm">
    <span class="mark grid shrink-0 place-items-center text-muted-foreground" aria-hidden="true">
      {#if mark}{@render mark()}{:else if icon}<Icon name={icon} size={16} />{/if}
    </span>
    {#if editor}
      {@render editor()}
    {:else}
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex min-w-0 items-center gap-2">
          <span class="truncate font-medium text-foreground" title={title ?? label}>{label}</span>
          {@render tag?.()}
        </div>
        {#if facts}<span class="narrow text-xs text-muted-foreground tabular-nums" title={timeTitle}>{facts}</span>{/if}
        {#if detail}<span class="text-xs text-pretty text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{#if typeof detail === "string"}{detail}{:else}{@render detail()}{/if}</span>{/if}
      </div>
      {#if columns}
        <span class="value truncate text-muted-foreground" title={value}>{value}</span>
        <span class="time whitespace-nowrap text-muted-foreground tabular-nums" title={timeTitle}>{time}</span>
      {/if}
      <div class="flex shrink-0 items-center justify-end gap-2" class:action={columns}>{@render children?.()}</div>
    {/if}
  </div>
  {#if below}<div class="below">{@render below()}</div>{/if}
</div>

<style>
  .line {
    container-type: inline-size;
  }

  .mark {
    min-width: 1rem;
  }

  .value,
  .time {
    display: none;
  }

  .below {
    padding-inline-start: 1.75rem;
  }

  @container (width >= 40rem) {
    .narrow {
      display: none;
    }

    .value {
      display: block;
      width: 10rem;
      flex-shrink: 0;
    }

    .time {
      display: block;
      width: 7rem;
      flex-shrink: 0;
    }

    .action {
      width: 5rem;
    }

    .tight .value {
      width: 8rem;
    }

    .tight .time {
      width: 6rem;
    }
  }
</style>
