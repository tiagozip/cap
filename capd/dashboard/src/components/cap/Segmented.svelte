<script>
import { tick } from "svelte";
import { lockState } from "../../lib/locked.js";

let {
  value = $bindable(),
  options,
  label,
  danger = [],
  size = "md",
  onchange,
  class: className = "",
} = $props();

const locked = lockState();
const items = $derived(
  options.map((o) =>
    Array.isArray(o)
      ? { id: o[0], label: o[1] }
      : { id: o.value, label: o.label },
  ),
);

let root = $state(null);
const buttons = {};
let box = $state(null);
let drag = $state(null);
let still = $state(false);
let swallow = false;

const current = $derived(drag?.moved ? drag.id : value);
const stop = $derived(
  (items.find((item) => item.id === value) ?? items[0])?.id,
);

const place = (id) => {
  const el = buttons[id];
  return el ? { x: el.offsetLeft, width: el.offsetWidth } : null;
};

const pick = (id) => {
  if (!id || id === value) return;
  value = id;
  onchange?.(id);
};

const step = (event, from) => {
  const ids = items.map((item) => item.id);
  const at = ids.indexOf(from);
  const flip = getComputedStyle(root).direction === "rtl" ? -1 : 1;
  const to = {
    ArrowRight: ids[(at + flip + ids.length) % ids.length],
    ArrowLeft: ids[(at - flip + ids.length) % ids.length],
    Home: ids[0],
    End: ids.at(-1),
  }[event.key];
  if (to == null || to === from) return;
  event.preventDefault();
  still = true;
  buttons[to]?.focus();
  pick(to);
};

const nearest = (spots, center) =>
  spots.reduce((a, b) =>
    Math.abs(b.x + b.width / 2 - center) < Math.abs(a.x + a.width / 2 - center)
      ? b
      : a,
  );

const grab = (event, id) => {
  swallow = false;
  still = false;
  if (event.button || id !== value || !box || drag) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag = {
    id,
    from: event.clientX,
    start: box,
    x: box.x,
    began: event.timeStamp,
    moved: false,
  };
};

const follow = (event) => {
  if (!drag) return;
  const dx = event.clientX - drag.from;
  if (!drag.moved && Math.abs(dx) < 4) return;
  const center = drag.start.x + drag.start.width / 2 + dx;
  const spots = items.map((item) => ({ id: item.id, ...place(item.id) }));
  const near = nearest(spots, center);
  const first = Math.min(...spots.map((s) => s.x));
  const last = Math.max(...spots.map((s) => s.x + s.width));
  drag.moved = true;
  drag.id = near.id;
  drag.x = Math.min(
    last - near.width,
    Math.max(first, center - near.width / 2),
  );
  box = { x: near.x, width: near.width };
};

const drop = (event) => {
  const done = drag;
  drag = null;
  if (!done?.moved) return;
  swallow = true;
  setTimeout(() => {
    swallow = false;
  });
  const elapsed = event.timeStamp - done.began;
  const speed = (event.clientX - done.from) / Math.max(elapsed, 1);
  const spots = items.map((item) => ({ id: item.id, ...place(item.id) }));
  const landed =
    elapsed < 250
      ? nearest(spots, done.x + box.width / 2 + speed * 120).id
      : done.id;
  pick(landed);
  buttons[landed]?.focus({ preventScroll: true });
  tick().then(() => {
    box = place(value);
  });
};

const cancel = () => {
  drag = null;
  box = place(value);
};

$effect(() => {
  items;
  const id = value;
  let live = true;
  tick().then(() => {
    if (live && box && !drag) box = place(id);
  });
  return () => {
    live = false;
  };
});

$effect(() => {
  if (!root) return;
  items;
  const observer = new ResizeObserver(() => {
    if (!drag) box = place(value);
  });
  observer.observe(root);
  for (const el of root.querySelectorAll("button")) observer.observe(el);
  return () => observer.disconnect();
});
</script>

<div role="group" aria-label={label} class="flex shrink-0 {className}">
  <div bind:this={root} class="relative inline-flex w-full overflow-clip rounded-lg bg-track p-[3px]">
    <span
      aria-hidden="true"
      data-dragging={drag?.moved || undefined}
      data-pressed={drag ? "" : undefined}
      data-still={still || undefined}
      class="seg-thumb sliding-tab-face pointer-events-none absolute inset-y-[3px] left-0 rounded-[calc(var(--radius)-3px)]"
      style:display={box ? null : "none"}
      style:translate="{(drag?.moved ? drag.x : box?.x) ?? 0}px"
      style:width="{box?.width ?? 0}px"
    ></span>
    {#each items as item (item.id)}
      <button
        bind:this={buttons[item.id]}
        type="button"
        data-slot="sliding-tabs-item"
        data-current={item.id === current || undefined}
        aria-pressed={item.id === value}
        disabled={locked()}
        tabindex={item.id === stop ? 0 : -1}
        class="seg-item relative flex-1 cursor-pointer rounded-[calc(var(--radius)-3px)] text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring {size === 'sm' ? 'h-[26px] px-2.5' : 'h-[30px] px-3'} max-[23rem]:px-2 {item.id === current ? `touch-pan-y font-medium ${danger.includes(item.id) ? 'text-destructive' : 'text-foreground'}` : 'text-muted-foreground [@media(hover:hover)]:hover:text-foreground'}"
        onpointerdown={(event) => grab(event, item.id)}
        onpointermove={follow}
        onpointerup={drop}
        onpointercancel={cancel}
        onkeydown={(event) => step(event, item.id)}
        onclick={() => {
          if (swallow) return;
          pick(item.id);
        }}
      >
        <span class="grid">
          <span class="col-start-1 row-start-1">{item.label}</span>
          <span aria-hidden="true" class="invisible col-start-1 row-start-1 font-medium" data-text={item.label}></span>
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  [data-text]::after {
    content: attr(data-text);
  }

  @media (prefers-reduced-motion: no-preference) {
    .seg-thumb {
      transition:
        translate var(--tabs-duration) var(--tabs-ease),
        width var(--tabs-duration) var(--tabs-ease),
        scale 0.25s var(--spring);
      will-change: translate, width;
    }

    .seg-thumb[data-pressed] {
      scale: 1.02 0.94;
      transition-duration: var(--tabs-duration), var(--tabs-duration), 0.1s;
    }

    .seg-thumb[data-dragging] {
      transition-duration: 0.08s, 0.2s, 0.1s;
      transition-timing-function: var(--ease-out);
    }

    .seg-thumb[data-still] {
      transition: none;
    }

    .seg-item {
      transition: color 0.15s var(--ease-out);
    }
  }
</style>
