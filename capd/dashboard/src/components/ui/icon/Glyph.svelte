<script>
import { untrack } from "svelte";

const { name, paths, swap = true, class: className, ...rest } = $props();

let last = { name: untrack(() => name), prev: undefined, turn: 0 };
const look = $derived.by(() => {
  if (name === last.name) return last;
  last = swap
    ? { name, prev: last.name, turn: last.turn + 1 }
    : { ...last, name };
  return last;
});
</script>

{#snippet draw(id)}
  {@const shape = [paths[id] ?? []].flat()}
  {@const solid = shape[0]?.fill}
  <path d={shape.map((p) => p.d ?? p).join("")} fill={solid && "currentColor"} stroke={solid && "none"} />
{/snippet}

{#key look.turn}
  <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class={[className, look.turn && "swapped"]} {...rest}>
    {#if look.turn}
      <g class="leave">{@render draw(look.prev)}</g>
    {/if}
    <g class={look.turn ? "enter" : undefined}>{@render draw(name)}</g>
  </svg>
{/key}

<style>
  g {
    transform-box: view-box;
    transform-origin: center;
  }

  .leave {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .swapped {
      animation: glyph-focus 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .enter {
      animation: glyph-enter 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .leave {
      animation: glyph-leave 140ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  @keyframes glyph-enter {
    from {
      opacity: 0;
      scale: 0.5;
    }
  }

  @keyframes glyph-leave {
    from {
      opacity: 1;
      scale: 1;
    }
    to {
      opacity: 0;
      scale: 0.5;
    }
  }

  @keyframes glyph-focus {
    from {
      filter: blur(3px);
    }
  }
</style>
