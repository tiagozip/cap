<script>
import { CalendarDate, getLocalTimeZone, today } from "@internationalized/date";
import { RangeCalendar } from "bits-ui";
import { untrack } from "svelte";
import { locale } from "../../lib/locale.js";
import Icon from "../Icon.svelte";

let { custom = null, onpick } = $props();

const tz = getLocalTimeZone();
const day = (t) => {
  const d = new Date(t);
  return new CalendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

let value = $state(
  untrack(() =>
    custom
      ? { start: day(custom.from), end: day(custom.to - 1) }
      : { start: undefined, end: undefined },
  ),
);

const nav =
  "grid size-8 place-items-center rounded-md max-sm:size-10 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-disabled:pointer-events-none data-disabled:opacity-40 [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-accent-foreground";
</script>

<RangeCalendar.Root
  bind:value
  {locale}
  maxValue={today(tz)}
  weekdayFormat="short"
  fixedWeeks
  class="w-[15.5rem] select-none max-sm:w-full"
  onValueChange={(v) => {
    if (!v.start || !v.end) return;
    onpick({
      from: v.start.toDate(tz).getTime(),
      to: v.end.add({ days: 1 }).toDate(tz).getTime(),
    });
  }}
>
  {#snippet children({ months, weekdays })}
    <RangeCalendar.Header class="flex items-center justify-between pb-1">
      <RangeCalendar.PrevButton class={nav} aria-label="Previous month">
        <Icon name="left" size={14} />
      </RangeCalendar.PrevButton>
      <RangeCalendar.Heading class="text-sm font-medium" />
      <RangeCalendar.NextButton class={nav} aria-label="Next month">
        <Icon name="right" size={14} />
      </RangeCalendar.NextButton>
    </RangeCalendar.Header>
    {#each months as month (month.value.toString())}
      <RangeCalendar.Grid class="w-full border-collapse">
        <RangeCalendar.GridHead>
          <RangeCalendar.GridRow class="grid grid-cols-7">
            {#each weekdays as weekday (weekday)}
              <RangeCalendar.HeadCell class="py-1 text-center text-xs font-normal text-muted-foreground">{weekday.slice(0, 2)}</RangeCalendar.HeadCell>
            {/each}
          </RangeCalendar.GridRow>
        </RangeCalendar.GridHead>
        <RangeCalendar.GridBody>
          {#each month.weeks as week, i (i)}
            <RangeCalendar.GridRow class="grid grid-cols-7">
              {#each week as date (date.toString())}
                <RangeCalendar.Cell
                  {date}
                  month={month.value}
                  class="rc-cell"
                >
                  <RangeCalendar.Day
                    class="rc-day"
                  />
                </RangeCalendar.Cell>
              {/each}
            </RangeCalendar.GridRow>
          {/each}
        </RangeCalendar.GridBody>
      </RangeCalendar.Grid>
    {/each}
  {/snippet}
</RangeCalendar.Root>

<style>
  :global {
    .rc-cell {
      position: relative;
      height: 2.25rem;
    }

    .rc-cell::before {
      content: "";
      position: absolute;
      inset-block: 0.125rem;
      inset-inline: 0;
      pointer-events: none;
    }

    .rc-cell:has(> :is([data-range-middle], [data-highlighted]):not([data-selection-start], [data-selection-end], [data-outside-month]))::before {
      background: var(--color-accent);
    }

    .rc-cell:is(:first-child, :has(> [data-outside-month]) + .rc-cell)::before {
      inset-inline-start: 0.125rem;
      border-start-start-radius: var(--radius-md);
      border-end-start-radius: var(--radius-md);
    }

    .rc-cell:is(:last-child, :has(+ .rc-cell > [data-outside-month]))::before {
      inset-inline-end: 0.125rem;
      border-start-end-radius: var(--radius-md);
      border-end-end-radius: var(--radius-md);
    }

    .rc-cell:has(> [data-selection-start]:not([data-outside-month])):has(+ .rc-cell > :is([data-range-middle], [data-highlighted], [data-selection-end]):not([data-outside-month]))::before {
      inset-inline-start: 50%;
      background: var(--color-accent);
    }

    .rc-cell:has(> :is([data-range-middle], [data-highlighted], [data-selection-start]):not([data-outside-month])) + .rc-cell:has(> [data-selection-end]:not([data-selection-start], [data-outside-month]))::before {
      inset-inline-end: 50%;
      background: var(--color-accent);
    }

    .rc-cell:has(> [data-highlighted]:hover):not(:has(> [data-selection-start]))::before {
      inset-inline-end: 50%;
    }

    .rc-day {
      position: relative;
      display: grid;
      place-items: center;
      width: 2rem;
      height: 2rem;
      margin: 0.125rem auto;
      border-radius: var(--radius-md);
      font-size: 0.8125rem;
      font-variant-numeric: tabular-nums;
      outline: none;
    }

    .rc-day:focus-visible {
      box-shadow:
        0 0 0 2px var(--color-popover),
        0 0 0 4px var(--color-ring);
    }

    .rc-day[data-today] {
      font-weight: 600;
    }

    .rc-day[data-today]:not([data-outside-month])::after {
      position: absolute;
      bottom: 0.1875rem;
      width: 0.25rem;
      height: 0.25rem;
      border-radius: 50%;
      corner-shape: round;
      background: currentColor;
      content: "";
    }

    .rc-day:is([data-disabled], [data-unavailable], [data-outside-month]) {
      pointer-events: none;
      opacity: 0.3;
    }

    .rc-day:is([data-selection-start], [data-selection-end]):not([data-outside-month]),
    .rc-day[data-highlighted]:hover {
      background: var(--color-foreground);
      color: var(--color-background);
      font-weight: 500;
    }

    @media (hover: hover) {
      .rc-day:not([data-selection-start], [data-selection-end], [data-range-middle], [data-highlighted]):hover {
        background: var(--color-accent);
        color: var(--color-accent-foreground);
      }
    }

    @media (width < 40rem) {
      .rc-cell {
        height: 2.75rem;
      }

      .rc-day {
        width: 2.5rem;
        height: 2.5rem;
        font-size: 0.875rem;
      }
    }
  }
</style>
