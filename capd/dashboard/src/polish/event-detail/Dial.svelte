<script>
let {
  parts = [],
  text = "",
  size = 32,
  stroke = 3,
  mark = null,
  label = "",
  class: klass = "",
} = $props();

const r = $derived((size - stroke) / 2);
const arcs = $derived.by(() => {
  const cap = (stroke / (2 * Math.PI * r)) * 100;
  const shown = parts.filter((p) => p.share >= (parts.length > 1 ? 3 : 0.01));
  if (shown.length === 1) {
    const [p] = shown;
    const length = p.share >= 100 ? 100 : Math.max(p.share - cap, 0.01);
    return [{ ...p, from: cap / 2, length }];
  }
  const least = Math.min(cap * 1.6, 100 / shown.length);
  const sizes = shown.map((p) => Math.max(p.share, least));
  const total = sizes.reduce((sum, n) => sum + n, 0);
  let from = 0;
  return shown.map((p, i) => {
    const size = (sizes[i] / total) * 100;
    const arc = {
      ...p,
      from: from + cap * 0.8,
      length: Math.max(size - cap * 1.6, 0.01),
    };
    from += size;
    return arc;
  });
});
</script>

<span class="relative grid shrink-0 place-items-center {klass}" style:width="{size}px" style:height="{size}px" role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : "true"}>
  <svg class="absolute inset-0 -rotate-90" width={size} height={size} viewBox="0 0 {size} {size}" fill="none" aria-hidden="true">
    <circle cx={size / 2} cy={size / 2} {r} stroke="var(--border)" stroke-width={stroke} />
    {#each arcs as a (a.id)}
      <circle cx={size / 2} cy={size / 2} {r} stroke={a.color} stroke-width={stroke} stroke-linecap="round" pathLength="100" stroke-dasharray="{a.length} {100 - a.length}" stroke-dashoffset={-a.from} />
    {/each}
    {#if mark != null}
      <line x1={size - stroke - 1} x2={size} y1={size / 2} y2={size / 2} stroke="var(--foreground)" stroke-width="2" transform="rotate({mark * 3.6} {size / 2} {size / 2})" />
    {/if}
  </svg>
  {#if text !== ""}<span class="relative font-semibold tabular-nums" style:font-size="{size >= 56 ? 22 : 11}px" aria-hidden="true">{text}</span>{/if}
</span>
