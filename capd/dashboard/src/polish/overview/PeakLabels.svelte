<script>
import { compact } from "../../lib/format.js";

let { values, max, format = compact } = $props();

const size = $derived(values.length);
const labels = $derived.by(() => {
  const runs = [];
  values.forEach((v, i) => {
    if (v <= max) return;
    if (runs.at(-1)?.at(-1) === i - 1) runs.at(-1).push(i);
    else runs.push([i]);
  });
  return runs.flatMap((run) => {
    const first = run[0];
    const last = run.at(-1);
    if (run.length > 2 || first < size * 0.06 || last >= size * 0.94)
      return { i: run.reduce((a, b) => (values[b] > values[a] ? b : a)) };
    const right = { i: last, left: last + 1 };
    return last > first ? [{ i: first, right: size - first }, right] : right;
  });
});
const at = (n) => (n == null ? null : `${(n / size) * 100}%`);
</script>

{#each labels as { i, left, right } (i)}
  <span class="pointer-events-none absolute mx-1 text-[11px] leading-none font-medium text-foreground tabular-nums {left ?? right ? 'top-1' : 'bottom-full mx-0! mb-1 -translate-x-1/2'}" style:left={at(left ?? (right ? null : i + 0.5))} style:right={at(right)} aria-hidden="true">{format(values[i])}</span>
{/each}
