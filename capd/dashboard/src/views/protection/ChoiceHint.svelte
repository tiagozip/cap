<script>
import { Tooltip, TooltipContent } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { hideHint, hint } from "./hint.svelte.js";

$effect(() => hideHint);

const dayFmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
const DAY = 86_400_000;
const peak = $derived(Math.max(1, ...(hint.days ?? [])));
const bars = $derived(
  Array.from({ length: 7 }, (_, i) => ({
    n: hint.days?.[i],
    day: dayFmt.format(Date.now() - (6 - i) * DAY),
  })),
);
</script>

<svelte:window onscrollcapture={hideHint} onpointerdowncapture={hideHint} />

<Tooltip bind:open={() => hint.open, (open) => !open && hideHint()} disableHoverableContent>
  <TooltipContent customAnchor={hint.anchor} class="pointer-events-none max-w-60 flex-col items-start gap-0! py-2" aria-hidden="true">
    <span>{hint.name}</span>
    {#if hint.text}<span class="font-normal text-pretty opacity-75">{hint.text}</span>{/if}
    {#if hint.days}
      <span class="mt-2.5 grid w-56 grid-cols-7 gap-1 text-center text-[11px] font-normal tabular-nums">
        {#each bars as { n, day } (day)}
          <span class="flex min-w-0 flex-col">
            <span class="flex h-16 flex-col justify-end gap-0.5">
              <span class="h-4 opacity-75">{n ? compact(n) : ""}</span>
              <span class="shrink-0 rounded-[3px] {n ? 'bg-info' : 'bg-current opacity-15'}" style:height="{n ? Math.max(3, (n / peak) * 44) : 2}px"></span>
            </span>
            <span class="mt-1 opacity-60">{day}</span>
          </span>
        {/each}
      </span>
    {/if}
  </TooltipContent>
</Tooltip>
