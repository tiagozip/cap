<script>
let { series = [], tone = "var(--chart-3)", class: className = "" } = $props();

const MIN_PITCH = 4;
let width = $state(0);

const points = $derived.by(() => {
  const size = Math.max(
    1,
    Math.ceil(series.length / Math.max(1, Math.floor(width / MIN_PITCH))),
  );
  const out = [];
  for (let i = 0; i < series.length; i += size) {
    let sum = 0;
    for (let j = i; j < Math.min(series.length, i + size); j++)
      sum += series[j] ?? 0;
    out.push(sum);
  }
  return out;
});
const peak = $derived(Math.max(1, ...points));
</script>

<span bind:clientWidth={width} class="flex items-end {points.length > 40 ? 'gap-px' : 'gap-0.5'} {className}" aria-hidden="true">
  {#each points as n, i (i)}
    <span class="min-w-0 flex-1 rounded-t-[2px] {n ? '' : 'bg-foreground/10'}" style:height={n ? `max(3px, ${(n / peak) * 100}%)` : "2px"} style:background={n ? tone : undefined}></span>
  {/each}
</span>
