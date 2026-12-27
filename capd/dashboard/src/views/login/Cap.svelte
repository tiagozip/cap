<script>
import { CAP, CUTS } from "./cap-shape.js";
import { LENGTH, pickFlag } from "./parade.js";

let { parade = false, wrong = false } = $props();

let flag = $state(pickFlag());

const reroll = (event) => {
  if (!event.currentTarget.closest("a").matches(":hover")) flag = pickFlag();
};

const id = $props.id();
</script>

<svg class="cap" class:parade viewBox="0 84 514 282" aria-hidden="true">
  <defs>
    <mask id="{id}-cuts" maskUnits="userSpaceOnUse" x="-10" y="50" width="540" height="330">
      <path d="M-10 50H530V380H-10Z" fill="#fff" />
      <path d={CUTS} fill="none" stroke="#000" stroke-width="13" />
    </mask>
    <filter id="{id}-pressed" filterUnits="userSpaceOnUse" x="-30" y="30" width="580" height="370" color-interpolation-filters="sRGB">
      <feComponentTransfer in="SourceAlpha"><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>
      <feGaussianBlur stdDeviation="7" />
      <feOffset dy="9" result="shade" />
      <feFlood class="soft" /><feComposite in2="shade" operator="in" /><feComposite in2="SourceAlpha" operator="in" result="inside" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inside" /></feMerge>
    </filter>
    <linearGradient id="{id}-fade">
      <stop offset="0.78" stop-color="#fff" /><stop offset="1" stop-color="#fff" stop-opacity="0" />
    </linearGradient>
    <clipPath id="{id}-cap"><path d={CAP} /></clipPath>
  </defs>
  <g filter="url(#{id}-pressed)">
    <g mask="url(#{id}-cuts)">
      <path class="shape" class:wrong d={CAP} />
      {#if parade}
        <g clip-path="url(#{id}-cap)">
          <g class="flags" ontransitionend={reroll}>
            <mask id="{id}-flag" maskUnits="userSpaceOnUse" x={-LENGTH} y="0" width={LENGTH} height="420">
              <rect x={-LENGTH} width={LENGTH} height="420" fill="url(#{id}-fade)" />
            </mask>
            <g mask="url(#{id}-flag)">
              {#each flag as color, i}<rect x={-LENGTH} y={84 + (i * 282) / flag.length} width={LENGTH} height={282 / flag.length + 1} fill={color} />{/each}
            </g>
          </g>
        </g>
      {/if}
    </g>
  </g>
</svg>

<style>
  .cap {
    --fill: var(--cap-fill, #b3b6be);
    --soft: var(--cap-soft, rgb(20 22 40 / 0.38));
    display: block;
    width: var(--cap);
    overflow: visible;
    pointer-events: none;
  }

  :global(.dark) .cap {
    --fill: var(--cap-fill, #5b5e67);
    --soft: var(--cap-soft, rgb(0 0 0 / 0.55));
  }

  .shape {
    fill: var(--fill);
  }

  .shape.wrong {
    fill: var(--destructive);
  }

  .cap.parade {
    pointer-events: auto;
  }

  .flags {
    transform: translateX(-20px) skewX(-14deg);
  }

  @media (hover: hover) {
    :global(a:hover) > .cap.parade .flags {
      transform: translateX(920px) skewX(-14deg);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .shape {
      transition: fill 200ms ease-out;
    }

    .flags {
      transition: transform 450ms cubic-bezier(0.3, 0.6, 0.4, 1);
    }
  }
</style>
