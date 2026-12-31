<script>
import { slide } from "svelte/transition";
import { Icon } from "../../components/cap/index.js";
import { latency } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { CHALLENGE_TTL } from "../../views/events/labels.js";
import { decisionOf, issued, titleOf } from "./outcome.js";
import Panel from "./Panel.svelte";
import StepDetails from "./StepDetails.svelte";

let {
  event: e,
  siteKey,
  steps = [],
  focus = null,
  told = false,
  named = false,
  ip = null,
  average = null,
  onfilter,
} = $props();

const time = new Intl.DateTimeFormat(locale, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const opening = $derived(steps.some((x) => x.id === focus) ? focus : e.id);
let shown = $derived(new Set([opening]));
const toggle = (id) => {
  const next = new Set(shown);
  if (!next.delete(id)) next.add(id);
  shown = next;
};

const between = (a, b) => {
  const ms = Math.max(0, b.ts - a.ts);
  return ms >= 100 && ms < 1000 ? `${(ms / 1000).toFixed(1)}s` : latency(ms);
};

const waiting = $derived.by(() => {
  if (steps.every(issued))
    return Date.now() - e.ts < CHALLENGE_TTL
      ? "Not solved yet"
      : "Never solved";
  const solved = steps.some((x) => x.type === "redeem" && x.outcome === "pass");
  return solved && !steps.some((x) => x.type === "siteverify")
    ? "Not checked by your server yet"
    : "";
});
const solve = $derived(steps.find((x) => x.solve_ms != null));
const pace = $derived(
  solve
    ? [
        ["Solve time", solve.solve_ms, "var(--chart-plain)"],
        average && ["Average, 7 days", average, "var(--faint-foreground)"],
      ].filter(Boolean)
    : [],
);
const slowest = $derived(Math.max(...pace.map(([, ms]) => ms), 1));
</script>

<Panel title="Timeline" flush>
  <ol>
    {#each steps as x, i (x.id)}
      {@const d = decisionOf(x)}
      {@const next = steps[i + 1]}
      {@const open = shown.has(x.id)}
      <li class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 ps-2">
        <span class="flex flex-col items-center pt-1.5" aria-hidden="true">
          <span class="grid size-5 shrink-0 place-items-center rounded-full {d[3] ?? 'bg-muted text-muted-foreground'}"><Icon name={issued(x) ? "check" : (d[2] ?? "minus")} size={11} stroke={2.5} /></span>
          {#if next || waiting}
            <span class="mt-1 min-h-1.5 w-px flex-1 bg-border"></span>
            {#if next}
              <span class="py-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{between(x, next)}</span>
              <span class="-mb-0.5 min-h-1.5 w-px flex-1 bg-border"></span>
            {/if}
          {/if}
        </span>
        <div class={next || waiting ? "pb-5" : ""}>
          <button type="button" class="trail flex h-8 w-full cursor-pointer items-center gap-2 rounded-[calc(var(--radius)-4px)] px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/6" aria-expanded={open} onclick={() => toggle(x.id)}>
            <span class="min-w-0 flex-1 truncate font-medium">{titleOf(x)}<span class="sr-only">, {d[0]}</span></span>
            <span class="shrink-0 text-muted-foreground tabular-nums">{time.format(new Date(x.ts))}</span>
            <Icon name="down" size={14} class="shrink-0 text-muted-foreground transition-[rotate] duration-150 motion-reduce:transition-none {open ? 'rotate-180' : ''}" />
          </button>
          {#if open}
            <div class="px-2 pt-1.5 pb-2" transition:slide|local={{ duration: still ? 0 : 150 }}>
              <StepDetails event={x.id === e.id ? e : x} {siteKey} told={told && x.id === e.id} {named} {ip} {onfilter} />
            </div>
          {/if}
        </div>
      </li>
    {/each}
    {#if waiting}
      <li class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 ps-2 items-center text-muted-foreground"><span class="flex justify-center"><Icon name="clock" size={15} /></span><span class="flex h-8 items-center px-2">{waiting}</span></li>
    {/if}
  </ol>
  {#if pace.length}
    <dl class="mx-2 mt-2 space-y-1.5 border-t border-border pt-3 pb-1.5">
      {#each pace as [name, ms, color], i (name)}
        <div class="grid grid-cols-[7.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 {i ? 'text-muted-foreground' : ''}">
          <dt>{name}</dt>
          <dd class="contents">
            <span class="h-2 rounded-full bg-muted" aria-hidden="true"><span class="block h-full rounded-full" style:width="{Math.max(2, (ms / slowest) * 100)}%" style:background={color}></span></span>
            <span class="text-end tabular-nums {i ? '' : 'font-medium'}">{latency(ms)}</span>
          </dd>
        </div>
      {/each}
    </dl>
  {/if}
</Panel>
