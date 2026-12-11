<script>
let {
  value = null,
  label = "",
  size = "md",
  showLabel = false,
  class: klass = "",
} = $props();

const SIZES = {
  xs: [24, 2.5, 11],
  sm: [30, 3, 11],
  md: [44, 3.5, 14],
  lg: [72, 5, 22],
};
const [px, stroke, font] = $derived(SIZES[size] ?? SIZES.md);
const r = $derived((px - stroke) / 2);
const c = $derived(2 * Math.PI * r);
const known = $derived(typeof value === "number" && Number.isFinite(value));
const v = $derived(known ? Math.max(0, Math.min(100, Math.round(value))) : 0);
const tone = $derived(
  !known ? "none" : v >= 70 ? "high" : v >= 40 ? "mid" : "low",
);
const word = $derived(
  !known ? "No score" : v >= 70 ? "High" : v >= 40 ? "Medium" : "Low",
);
</script>

<span class="ring-wrap {klass}" data-tone={tone}>
  <span class="dial" style:width="{px}px" style:height="{px}px" role="img" aria-label={known ? `${label ? `${label} ` : ""}${v} of 100, ${word.toLowerCase()}` : `${label ? `${label}, ` : ""}no score`}>
    <svg width={px} height={px} viewBox="0 0 {px} {px}" aria-hidden="true">
      <circle cx={px / 2} cy={px / 2} {r} fill="none" stroke-width={stroke} class="track" />
      {#if known && v > 0}
        <circle cx={px / 2} cy={px / 2} {r} fill="none" stroke-width={stroke} stroke-linecap="round" class="arc" stroke-dasharray={c} stroke-dashoffset={c * (1 - v / 100)} transform="rotate(-90 {px / 2} {px / 2})" />
      {/if}
    </svg>
    <span class="num" style:font-size="{font}px" aria-hidden="true">{known ? v : ""}</span>
  </span>
  {#if showLabel && label}
    <span class="lbl">{label}</span>
  {/if}
</span>

<style>
  .ring-wrap {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .dial {
    position: relative;
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
  }
  svg {
    position: absolute;
    inset: 0;
  }
  .track {
    stroke: var(--color-border);
  }
  .arc {
    transition: stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .num {
    position: relative;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    letter-spacing: -0.01em;
  }
  .lbl {
    font-size: 12px;
    color: var(--color-muted-foreground);
    white-space: nowrap;
  }
  [data-tone="high"] .arc {
    stroke: var(--color-destructive);
  }
  [data-tone="high"] .num {
    color: var(--color-destructive);
  }
  [data-tone="mid"] .arc {
    stroke: var(--color-warning);
  }
  [data-tone="mid"] .num {
    color: var(--color-warning);
  }
  [data-tone="low"] .arc {
    stroke: var(--color-success);
  }
  [data-tone="low"] .num {
    color: var(--color-foreground);
  }
  [data-tone="none"] .num {
    color: var(--color-faint-foreground);
  }
  @media (prefers-reduced-motion: reduce) {
    .arc {
      transition: none;
    }
  }
</style>
