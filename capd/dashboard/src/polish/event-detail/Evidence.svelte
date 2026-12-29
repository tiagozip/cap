<script>
import { namedBotId } from "../../../../src/policy/bots.js";

let { signals, onfilter } = $props();

const LEVELS = [
  ["High impact", "bg-destructive"],
  ["Medium impact", "bg-warning"],
  ["", "bg-muted-foreground"],
  ["Low impact", "bg-muted-foreground"],
];
const rank = (s) => {
  if (s.strength === "strong" || s.w >= 40 || namedBotId([s.id])) return 0;
  if (s.w >= 15) return 1;
  return s.w == null && s.strength !== "weak" ? 2 : 3;
};
const sorted = $derived(signals.toSorted((a, b) => rank(a) - rank(b)));
</script>

{#if signals.length}
  <section class="-mx-5 flex flex-col border-t border-border px-5 py-4" aria-labelledby="ed-signals">
    <h3 id="ed-signals" class="pb-1.5 text-sm font-semibold">Signals</h3>
    <ul class="-mx-2 flex flex-col">
      {#each sorted as s (s.id)}
        {@const [level, tone] = LEVELS[rank(s)]}
        <li>
          <button
            type="button"
            class="trail flex w-full cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
            title="Show events with this signal"
            onclick={() => onfilter(`flag:${s.id}`)}
          >
            <span class="flex h-lh items-center" title={level || undefined}><span class="size-2 rounded-full {tone}" aria-hidden="true"></span></span>
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="text-pretty">{s.text}{#if level}<span class="sr-only">, {level.toLowerCase()}</span>{/if}</span>
              {#if s.detail}<span class="text-xs break-words text-muted-foreground">{s.detail.charAt(0).toUpperCase()}{s.detail.slice(1)}</span>{/if}
            </span>
            {#if s.w != null}<span class="flex h-lh shrink-0 items-center text-xs whitespace-nowrap text-muted-foreground tabular-nums">Weight {s.w}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}
