<script>
import { untrack } from "svelte";
import { dismissToast, pauseToasts, toasts } from "../toast.svelte.js";
import ToastPill from "./ToastPill.svelte";

let hovering = $state(false);
let focused = $state(false);
let hidden = $state(false);
let sizes = $state({});
const open = $derived(hovering || focused);
const notes = $derived(toasts.notes);
const piled = $derived(notes.length > 1 && !open);
const heights = $derived(notes.map((note) => sizes[note.id]?.height ?? 36));
const deck = $derived(notes[0] ? sizes[notes[0].id] : undefined);

$effect(() => {
  const pause = open || hidden;
  untrack(() => pauseToasts(pause));
});

const remembered = new Map();
const placements = $derived.by(() => {
  const out = {};
  let fan = 0;
  for (const [index, note] of notes.entries()) {
    const depth = Math.min(index, 2);
    const base = piled ? depth * 8 : fan;
    fan += (heights[index] ?? 36) + 8;
    const drop =
      piled && index > 0
        ? Math.max(0, (heights[0] ?? 36) - (heights[index] ?? 36))
        : 0;
    out[note.id] = remembered
      .set(note.id, {
        y: -(base + drop),
        scale: piled ? 1 - depth * 0.03 : 1,
        opacity: piled && index > 2 ? 0 : 1,
        layer: notes.length - index,
        behind: piled && index > 0,
      })
      .get(note.id);
  }
  return out;
});
const fallback = { y: 0, scale: 1, opacity: 0, layer: 0, behind: true };
const place = (id) => placements[id] ?? remembered.get(id) ?? fallback;

const measure = (node, id) => {
  const observer = new ResizeObserver(() => {
    const { maxWidth, maxHeight, minWidth } = node.style;
    node.style.maxWidth = "";
    node.style.maxHeight = "";
    node.style.minWidth = "";
    const next = { width: node.offsetWidth, height: node.offsetHeight };
    node.style.maxWidth = maxWidth;
    node.style.maxHeight = maxHeight;
    node.style.minWidth = minWidth;
    const current = sizes[id];
    if (current?.width === next.width && current?.height === next.height)
      return;
    sizes[id] = next;
  });
  observer.observe(node.firstElementChild ?? node);
  return () => {
    observer.disconnect();
    delete sizes[id];
    remembered.delete(id);
  };
};

const enter = (_node, params) => {
  const { y, scale } = params();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return { duration: 0 };
  return {
    duration: 180,
    easing: (t) => 1 - (1 - t) ** 3,
    css: (t, u) =>
      `opacity:${t};transform:translateY(${y + 8 * u}px) scale(${scale * (0.98 + 0.02 * t)});`,
  };
};
const leave = (_node, params) => {
  const { y, scale } = params();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return { duration: 0 };
  return {
    duration: 160,
    easing: (t) => 1 - (1 - t) ** 3,
    css: (t, u) =>
      `opacity:${t};transform:translateY(${y + 8 * u}px) scale(${scale * (0.96 + 0.04 * t)});filter:blur(${4 * u}px);`,
  };
};
</script>

<svelte:document onvisibilitychange={() => (hidden = document.hidden)} />

<section
  aria-label="Notifications"
  aria-live="polite"
  class="toaster pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-100"
  style:translate={toasts.lift ? `0 -${toasts.lift}px` : undefined}
  onpointerenter={() => (hovering = true)}
  onpointerleave={() => (hovering = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) focused = false;
  }}
>
  {#each notes as note (note.id)}
    <div
      class="toast-slot absolute inset-x-0 bottom-0 flex origin-bottom-right justify-end px-4"
      style:z-index={place(note.id).layer}
      style:transform={`translateY(${place(note.id).y}px) scale(${place(note.id).scale})`}
      style:opacity={place(note.id).opacity}
      aria-hidden={place(note.id).opacity === 0 || undefined}
      in:enter={() => place(note.id)}
      out:leave={() => place(note.id)}
    >
      <div
        class="toast-cap relative flex flex-col"
        class:toast-bridge={!piled && notes.length > 1}
        style:max-width={place(note.id).behind && deck ? `${deck.width}px` : undefined}
        style:max-height={place(note.id).behind && deck ? `${deck.height}px` : undefined}
        style:min-width={place(note.id).behind && deck ? `${deck.width}px` : undefined}
        {@attach (node) => measure(node, note.id)}
      >
        <ToastPill
          {note}
          behind={place(note.id).behind}
          onDismiss={() => dismissToast(note.id)}
          onAction={() => {
            note.action?.run();
            dismissToast(note.id);
          }}
        />
      </div>
    </div>
  {/each}
</section>

<style>
  :global(:root:has(#detail-pane > *)) .toaster {
    right: 30.5rem;
  }
  @media (min-width: 96rem) {
    :global(:root:has(#detail-pane > *)) .toaster {
      right: 34.5rem;
    }
  }
  :global(:root:has(#detail-pane > *):has([data-save-bar])) .toaster {
    bottom: 5.75rem;
  }

  @media (width >= 60rem) {
    :global(:root:has([data-slot="sheet-content"][data-side="right"][data-state="open"])) .toaster {
      right: 34.75rem;
    }
  }
  @media (width < 60rem) {
    :global(:root:has([data-slot="sheet-content"][data-state="open"])) .toaster {
      bottom: 5.25rem;
    }
  }

  @media (width < 64rem) {
    :global(:root:has([data-save-bar])) .toaster {
      bottom: 5.75rem;
    }
  }

  @media (width < 40rem) {
    :global(:root:has([data-slot="dialog-content"][data-state="open"])) .toaster {
      bottom: calc(100dvh - 4rem);
    }
  }

  .toast-slot,
  .toast-cap {
    transition:
      transform 180ms cubic-bezier(0.23, 1, 0.32, 1),
      opacity 180ms cubic-bezier(0.23, 1, 0.32, 1),
      max-width 180ms cubic-bezier(0.23, 1, 0.32, 1),
      min-width 180ms cubic-bezier(0.23, 1, 0.32, 1),
      max-height 180ms cubic-bezier(0.23, 1, 0.32, 1);
  }
  .toast-bridge::after {
    position: absolute;
    inset: -8px 0;
    z-index: -1;
    pointer-events: auto;
    content: "";
  }
  @media (prefers-reduced-motion: reduce) {
    .toast-slot,
    .toast-cap {
      transition: none;
    }
  }
</style>
