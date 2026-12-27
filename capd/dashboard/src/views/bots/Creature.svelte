<script>
import { creature } from "./creature.js";

let {
  id,
  size = 36,
  blocked = false,
  caught = false,
  alive = false,
} = $props();

let el = $state();
let look = $state([0, 0]);
let poked = $state(0);

const px = $derived(Math.round((size * 0.64 * 2) / 9) / 2);
const c = $derived(creature(id));
const gaze = $derived(
  (alive && !blocked && [look, [look[0], 0], [0, look[1]]].find(c.canLook)) || [
    0, 0,
  ],
);
const lids = $derived(
  c.eyes.map(
    ([y, x]) => `M${x + gaze[0]} ${y + gaze[1]}h1v${blocked ? 0.55 : 1}h-1z`,
  ),
);

const toward = (gap, reach) => (Math.abs(gap) < reach ? 0 : Math.sign(gap));

const watch = (e) => {
  if (e.pointerType !== "mouse" || !el) return;
  const box = el.getBoundingClientRect();
  const x = toward(e.clientX - box.left - box.width / 2, box.width / 2);
  const y = toward(e.clientY - box.top - box.height / 2, box.height * 2);
  if (x !== look[0] || y !== look[1]) look = [x, y];
};

$effect(() => {
  if (!alive || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  addEventListener("pointermove", watch, { passive: true });
  return () => removeEventListener("pointermove", watch);
});
</script>

<span
  bind:this={el}
  class="creature grid shrink-0 place-items-center {c.move}"
  class:blocked
  class:alive
  class:caught={blocked && caught}
  style:width="{size}px"
  style:height="{size}px"
  style:border-radius="{Math.round(size * 0.27)}px"
  style:--tint={c.tint}
  aria-hidden="true"
  onpointerdown={alive ? () => poked++ : undefined}
>
  {#key poked}
    <svg class:poked={poked > 0} viewBox="0 0 {c.width} {c.height}" width={px * c.width} height={px * c.height} shape-rendering="crispEdges" fill="currentColor">
      <path class="leg" d={c.legs[0]} />
      <path class="leg far" d={c.legs[1]} />
      <g class="body">
        <path d={c.body(gaze)} />
        {#each lids as d, i (i)}<path class="lid" d={d} />{/each}
      </g>
    </svg>
  {/key}
</span>

<style>
  .creature {
    --beat: 0.5s;
    color: color-mix(in oklab, var(--tint) 72%, var(--foreground));
    background: color-mix(in oklab, var(--foreground) 6%, transparent);
  }

  svg {
    overflow: visible;
  }

  .blocked {
    color: color-mix(in oklab, var(--foreground) 38%, var(--background));
  }

  .caught {
    animation: drain 0.24s var(--ease-out) backwards;
  }

  .lid {
    opacity: 0;
  }

  .blocked .lid {
    opacity: 1;
  }

  @media (hover: hover) {
    :global(:is(a, button):hover) > .blocked .lid:last-child,
    :global(:is(a, button):hover > span) > .blocked .lid:last-child,
    .blocked.alive:hover .lid:last-child {
      opacity: 0;
    }
  }

  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    :global(:is(a, button):hover) > .creature:not(.blocked),
    :global(:is(a, button):hover > span) > .creature:not(.blocked) {
      &.hop svg {
        animation: hop var(--beat) steps(1);
      }

      &.shuffle svg {
        animation: shuffle var(--beat) steps(1);
      }

      &.duck .body {
        animation: duck var(--beat) steps(1);
      }

      &.stomp .leg {
        animation: stomp var(--beat) steps(1);
      }

      &.stomp .far {
        animation-name: stomp-far;
      }

      & .lid {
        animation: blink 0.14s steps(1) 0.62s;
      }
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .poked {
      animation: hop var(--beat) steps(1);
    }

    .blocked .poked {
      animation: shuffle 0.3s steps(1);
    }

    .caught {
      animation: drain 0.32s steps(4, jump-none) 0.86s backwards;
    }

    .caught svg:not(.poked) {
      animation: hop 0.5s steps(1) 0.42s;
    }

    .caught svg:not(.poked) .lid {
      animation: awake 0.92s steps(1);
    }
  }

  @keyframes drain {
    from {
      color: color-mix(in oklab, var(--tint) 72%, var(--foreground));
    }
  }

  @keyframes awake {
    from,
    to {
      opacity: 0;
    }
  }

  @keyframes blink {
    from,
    to {
      opacity: 1;
    }
  }

  @keyframes hop {
    0%,
    100% {
      translate: 0 0;
    }
    15% {
      translate: 0 -12.5%;
    }
    30% {
      translate: 0 -25%;
    }
    50% {
      translate: 0 -12.5%;
    }
    65% {
      translate: 0 0;
    }
    75% {
      translate: 0 -12.5%;
    }
    90% {
      translate: 0 0;
    }
  }

  @keyframes shuffle {
    0%,
    40%,
    80%,
    100% {
      translate: 0 0;
    }
    20% {
      translate: -11.111% 0;
    }
    60% {
      translate: 11.111% 0;
    }
  }

  @keyframes duck {
    0%,
    40%,
    85%,
    100% {
      translate: 0 0;
    }
    15%,
    60% {
      translate: 0 1px;
    }
  }

  @keyframes stomp {
    0%,
    50%,
    100% {
      translate: 0 -1px;
    }
    25%,
    75% {
      translate: 0 0;
    }
  }

  @keyframes stomp-far {
    0%,
    50%,
    100% {
      translate: 0 0;
    }
    25%,
    75% {
      translate: 0 -1px;
    }
  }
</style>
