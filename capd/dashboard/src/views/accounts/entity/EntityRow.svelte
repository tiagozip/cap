<script>
import { compact } from "../../../lib/format.js";
import TopRisk from "../TopRisk.svelte";
import { entityHover } from "./hover.svelte.js";
import { rowPress } from "./row-press.js";

let {
  href = null,
  onclick = null,
  primary,
  secondary = null,
  title = undefined,
  meta = null,
  count = null,
  unit = null,
  scores = null,
  wrap = false,
  hover = null,
  lead,
  sub,
  end,
} = $props();

const weight = $derived(secondary || sub || lead ? "font-medium" : "");
const link =
  "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const KINDS = { users: "user", devices: "device", ips: "ip" };
const linked = $derived(
  href?.match(/\/keys\/([^/]+)\/(users|devices|ips)\/([^/?]+)$/),
);
const about = $derived(
  hover ??
    (linked && [
      KINDS[linked[2]],
      decodeURIComponent(linked[3]),
      { siteKey: linked[1] },
    ]),
);
const card = $derived(about ? entityHover(...about) : undefined);
const tip = $derived(about ? undefined : title);
const opens = $derived(!!(href || onclick));
</script>

<li {@attach opens ? rowPress : undefined} class="flex min-w-0 items-center gap-3 py-1.5 {secondary || sub ? 'min-h-11' : 'min-h-9'}" class:opens>
  {#if lead}{@render lead()}{/if}
  <span class="flex min-w-0 flex-1 flex-col">
    {#if href}
      <a {href} data-open class="py-0.5 text-[13px] tabular-nums {weight} {wrap ? 'text-pretty' : 'truncate'} {link}" title={tip} {@attach card}>{primary}</a>
    {:else if onclick}
      <button type="button" data-open class="cursor-pointer py-0.5 text-start text-[13px] tabular-nums {weight} {wrap ? 'text-pretty' : 'truncate'} {link}" title={tip} {onclick} {@attach card}>{primary}</button>
    {:else}
      <span class="text-[13px] tabular-nums {weight} {wrap ? 'text-pretty' : 'truncate'}" title={tip} {@attach card}>{primary}</span>
    {/if}
    {#if sub}<span class="truncate text-xs text-muted-foreground tabular-nums">{@render sub()}</span>{:else if secondary}<span class="line-clamp-2 text-xs text-pretty text-muted-foreground tabular-nums">{secondary}</span>{/if}
  </span>
  {#if meta}<span class="shrink-0 text-xs text-muted-foreground tabular-nums {scores ? 'max-sm:hidden' : ''}">{meta}</span>{/if}
  {#if count != null}<span class="{unit ? 'whitespace-nowrap text-muted-foreground' : 'w-10'} shrink-0 text-[13px] text-end tabular-nums">{#if unit}<span class="font-medium text-foreground">{compact(count)}</span> {count === 1 ? unit.replace(/s$/, "") : unit}{:else}{compact(count)}{/if}</span>{/if}
  {#if scores}<TopRisk {scores} class="@max-md:w-auto" label="@max-md:sr-only" />{/if}
  {#if end}{@render end()}{/if}
</li>

<style>
  li {
    position: relative;
    isolation: isolate;
  }

  .opens {
    cursor: pointer;
  }

  li::before {
    position: absolute;
    inset: 0 -0.5rem;
    z-index: -1;
    border-radius: 0.375rem;
    background: var(--nav-hover);
    opacity: 0;
    content: "";
    pointer-events: none;
    transition: opacity var(--speed-highlight-out) var(--ease-out-quad);
  }

  @media (hover: hover) {
    .opens:hover::before {
      opacity: 1;
      transition-duration: var(--speed-highlight-in);
    }
  }
</style>
