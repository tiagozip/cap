<script>
let { tone = "ok", class: className = "", children } = $props();
</script>

<span class="health {className}" data-tone={tone}>
  <span class="light" aria-hidden="true"></span>
  <span class="label">{@render children()}</span>
</span>

<style>
  .health {
    --tone: var(--color-success);
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: var(--text-sm);
    line-height: var(--text-sm--line-height);
    white-space: nowrap;
  }

  .health[data-tone="warn"] {
    --tone: var(--color-warning);
  }

  .health[data-tone="bad"] {
    --tone: var(--color-destructive);
  }

  .health[data-tone="info"] {
    --tone: var(--color-info);
  }

  .health[data-tone="off"] {
    --tone: var(--color-muted-foreground);
  }

  .light {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    corner-shape: round;
    background: var(--tone);
    transition: background-color 180ms ease-out;
  }

  .label {
    color: var(--color-foreground);
  }

  .health[data-tone="warn"] .label,
  .health[data-tone="bad"] .label {
    color: var(--tone);
  }
</style>
