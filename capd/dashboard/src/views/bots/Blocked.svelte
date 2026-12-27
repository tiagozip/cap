<script>
import { ago } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { expiresText } from "../accounts/blocking.svelte.js";
import { stoppedSpan } from "./bots.js";

let { block } = $props();

const quiet = $derived(
  block.since != null && (block.last == null || block.last < block.since),
);
const passed = $derived(
  block.compare
    ? [block.compare.before.passed, block.compare.after.passed]
    : [],
);
const days = $derived(
  block.compare?.days === 1 ? "day" : `${block.compare?.days} days`,
);
</script>

<section class="flex min-w-0 flex-1 flex-col gap-1" aria-label="Since the block">
  {#if block.stopped}
    <p class="text-[15px] leading-6 text-pretty"><span class="font-semibold tabular-nums">{nf.format(block.stopped)}</span> {block.stopped === 1 ? "attempt" : "attempts"} blocked {stoppedSpan(block)}</p>
  {:else}
    <p class="text-[15px] leading-5 font-medium text-pretty">{quiet ? `Blocked ${ago(block.since)}, and it hasn't tried since` : `No attempts blocked ${stoppedSpan(block)}`}</p>
  {/if}
  {#if passed.some(Boolean)}
    <p class="text-sm text-pretty text-muted-foreground tabular-nums">Let in {nf.format(passed[0])} in the {days} before, <span class={passed[1] ? "font-medium text-warning-ink" : ""}>{passed[1] ? nf.format(passed[1]) : "none"}</span> after</p>
  {/if}
  {#if block.expires}
    <p class="text-sm text-muted-foreground tabular-nums">Lasts {expiresText({ expiresAt: block.expires })}</p>
  {/if}
</section>
