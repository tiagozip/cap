<script>
import { drawnSize } from "../../../lib/drawn-size.js";
import { isFlagged, seriesTone } from "./colors.js";
import { stillBars } from "./still-bars.js";

let { rows, series, max, height } = $props();

const { chart: width, dpr, flag } = drawnSize;
const { blocks, marks } = $derived(
  stillBars({ rows, max, width, height, dpr }),
);
</script>

<svg class="absolute inset-0 size-full overflow-visible" viewBox="0 0 {width} {height}" preserveAspectRatio="none" aria-hidden="true">
  {#each series as s, j (s.id)}
    {#if !(flag && isFlagged(s))}
      <path fill={seriesTone(s)} d={blocks[j].solid} />
      {#if blocks[j].live}<path fill={seriesTone(s)} opacity="0.5" d={blocks[j].live} />{/if}
    {/if}
  {/each}
  {#each marks as m (m.x)}<circle cx={m.x} cy={m.y} r="2.5" fill="var(--destructive)" />{/each}
</svg>
{#if flag}
  {#each series as s, j (s.id)}
    {#if isFlagged(s)}
      <div class="absolute inset-0" style="--w: {width}" aria-hidden="true">
        {#each blocks[j].bars as [x, y, w, h, live] (x)}<i style="--x:{x};--b:{w};top:{(y / height) * 100}%;height:{(h / height) * 100}%{live ? ';opacity:.5' : ''}"></i>{/each}
      </div>
    {/if}
  {/each}
{/if}

<style>
  i {
    position: absolute;
    left: calc(var(--x) / var(--w) * 100%);
    width: calc(var(--b) / var(--w) * 100%);
    background: var(--flag-image) calc(var(--x) / (var(--w) - var(--b)) * 100%) 0 / calc(var(--w) / var(--b) * 100%) 100%;
  }
</style>
