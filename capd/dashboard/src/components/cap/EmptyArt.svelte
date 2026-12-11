<script>
let { name, size = 64, class: className = "" } = $props();
</script>

<svg class="cap-art {className}" width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === "events"}
    <rect x="10" y="13" width="44" height="11" rx="3" />
    <circle class="accent-fill" cx="16.5" cy="18.5" r="1.75" />
    <path d="M23 18.5h17" />
    <g class="faint">
      <rect x="10" y="28" width="44" height="11" rx="3" />
      <circle cx="16.5" cy="33.5" r="1.75" />
      <path d="M23 33.5h22" />
    </g>
    <g class="fainter">
      <rect x="10" y="43" width="44" height="11" rx="3" />
      <circle cx="16.5" cy="48.5" r="1.75" />
      <path d="M23 48.5h13" />
    </g>
  {:else if name === "people"}
    <circle cx="26" cy="25" r="7.5" />
    <path d="M13 48c0-7.2 5.8-13 13-13s13 5.8 13 13" />
    <g class="faint">
      <circle cx="41" cy="20" r="6" />
      <path d="M43.5 31.5c5.2 1.2 8.5 5.6 8.5 11" />
    </g>
  {:else if name === "devices"}
    <rect x="6" y="14" width="34" height="24" rx="3" />
    <path d="M23 38v7M17 45h12" />
    <g class="faint">
      <path d="M12 21h12M12 27h18" />
    </g>
    <rect x="44" y="24" width="14" height="26" rx="3" />
    <path class="faint" d="M49.5 45h3" />
  {:else if name === "lists"}
    <path class="faint" d="M20 8h25a5 5 0 0 1 5 5v33" />
    <rect x="13" y="14" width="31" height="42" rx="4" />
    <circle class="accent-fill" cx="20" cy="25" r="1.5" />
    <circle cx="20" cy="33" r="1.5" />
    <circle cx="20" cy="41" r="1.5" />
    <g class="faint">
      <path d="M25 25h12M25 33h9M25 41h11" />
    </g>
  {:else if name === "blocks"}
    <circle class="faint" cx="32" cy="32" r="22" stroke-dasharray="2 5" />
    <circle cx="32" cy="32" r="13" />
    <path d="M22.8 22.8l18.4 18.4" />
  {:else if name === "rules"}
    <path d="M32 8l18 6.5v13c0 12.5-7.6 21.5-18 26.5-10.4-5-18-14-18-26.5v-13z" />
    <circle class="accent-fill" cx="25" cy="25" r="1.5" />
    <g class="faint">
      <path d="M29 25h10M25 32h14M25 39h9" />
    </g>
  {:else if name === "webhooks"}
    <rect x="7" y="24" width="16" height="16" rx="4" />
    <circle class="accent-fill" cx="15" cy="32" r="2" stroke="none" />
    <path d="M27 32h10" />
    <path d="M34 28.5l3.5 3.5-3.5 3.5" />
    <rect x="41" y="19" width="16" height="26" rx="3.5" />
    <path d="M41 32h16" />
    <g class="faint">
      <path d="M48.5 25.5h4.5M48.5 38.5h4.5" />
    </g>
    <circle cx="45.25" cy="25.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="45.25" cy="38.5" r="1" fill="currentColor" stroke="none" />
  {:else if name === "keys"}
    <g transform="rotate(-35 32 32)">
      <circle cx="19" cy="32" r="11" />
      <circle class="faint" cx="19" cy="32" r="3.5" />
      <path d="M30 32h27M46 32v7M52 32v6" />
    </g>
  {:else if name === "history"}
    <path d="M33 55H19a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4h15l11 11v13" />
    <path class="faint" d="M34 8v8a3 3 0 0 0 3 3h8" />
    <g class="faint">
      <path d="M21 26h14M21 32h10M21 38h7" />
    </g>
    <circle cx="46" cy="46" r="10" />
    <path d="M46 40.5V46l3.5 2.5" />
  {:else if name === "signals"}
    <g class="faint">
      <path d="M8 52h48M16 52v-7M28 52v-10M40 52v-6M52 52v-12" />
    </g>
    <path d="M8 30h9l4-11 6 21 5-15 3 5h15" />
    <circle class="accent-fill" cx="51" cy="30" r="2" />
  {:else if name === "inbox"}
    <path d="M10 37l5.6-15a3 3 0 0 1 2.8-2h27.2a3 3 0 0 1 2.8 2l5.6 15v11a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z" />
    <path class="faint" d="M10 37h12l3 5h14l3-5h12" />
    <path class="accent-stroke" d="M26.5 30l4 4 7.5-8" />
    <g class="faint">
      <path d="M32 7v4M20.5 10.5l2 3M43.5 10.5l-2 3" />
    </g>
  {:else if name === "search"}
    <circle cx="28" cy="28" r="14" />
    <path d="M38 38l13 13" />
    <g class="faint">
      <path d="M22 25.5h12M22 31h7" />
    </g>
  {:else if name === "offline"}
    <rect x="6" y="25" width="15" height="14" rx="3.5" />
    <path d="M21 28.5h5M21 35.5h5" />
    <rect x="43" y="25" width="15" height="14" rx="3.5" />
    <path class="faint" d="M38 28.5h5M38 35.5h5" />
    <g class="faint">
      <path d="M32 18v4M32 42v4M26 20l1.5 2.5M38 20l-1.5 2.5" />
    </g>
  {:else if name === "link"}
    <g transform="rotate(-45 32 32)">
      <rect x="8" y="25" width="28" height="14" rx="7" />
      <rect x="28" y="25" width="28" height="14" rx="7" />
    </g>
  {:else if name === "location"}
    <circle cx="32" cy="32" r="20" />
    <g class="faint">
      <ellipse cx="32" cy="32" rx="8.5" ry="20" />
      <path d="M12 32h40M15 22h34M15 42h34" />
    </g>
    <circle class="accent-fill" cx="40" cy="24" r="2" />
  {/if}
</svg>

<style>
  .cap-art {
    flex-shrink: 0;
    color: var(--muted-foreground);
    pointer-events: none;
  }

  .cap-art :global(*) {
    vector-effect: non-scaling-stroke;
  }

  .faint {
    opacity: 0.4;
  }

  .fainter {
    opacity: 0.2;
  }

  .accent-fill {
    fill: var(--info);
    stroke: none;
  }

  .accent-stroke {
    stroke: var(--success);
  }
</style>
