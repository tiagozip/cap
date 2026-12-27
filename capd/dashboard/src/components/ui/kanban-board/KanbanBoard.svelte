<script>
import { flushSync, onDestroy } from "svelte";
import { prefersReducedMotion } from "svelte/motion";
import { cn } from "../../../lib/utils.js";
import { Badge } from "../badge/index.js";

let {
  columns,
  disabled = false,
  canDrop = () => true,
  onmove,
  card: content,
  icon,
  action,
  class: className,
  ...rest
} = $props();

const LIFT = {
  scale: 1.05,
  duration: 200,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
};
const TILT = { perSpeed: 28, max: 10, duration: 150, still: 80 };
const LAND = {
  least: 180,
  perPixel: 0.3,
  most: 300,
  easing: "cubic-bezier(0.23, 1, 0.32, 1)",
};
const RETURN = { duration: 300, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const REFLOW = { duration: 320, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" };
const DRAG_THRESHOLD = 4;
const TOUCH_HOLD = 280;
const EDGE = { size: 56, speed: 14 };

const COLUMN_DIVIDER =
  "before:pointer-events-none before:absolute before:inset-y-0 before:start-0 before:w-px before:bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--muted-foreground)_45%,transparent)_1px,transparent_1px)] before:bg-size-[1px_5px] dark:before:bg-[linear-gradient(to_bottom,var(--border)_1px,transparent_1px)]";

const hintId = $props.id();
let board = $state(null);
let scroller = $state(null);
let floating = $state(null);
let drag = $state.raw(null);
let keyboard = $state.raw(null);
let announcement = $state("");
let landing = false;
let stop = null;
const pointer = { x: 0, y: 0 };
const rects = new Map();
let boardHeight = null;

const find = (id) => {
  for (const [column, { cards }] of columns.entries()) {
    const index = cards.findIndex((c) => c.id === id);
    if (index >= 0) return { column, index };
  }
  return { column: 0, index: 0 };
};

const flippable = () => board?.querySelectorAll("[data-kanban-flip]") ?? [];

function snapshot() {
  boardHeight = board?.getBoundingClientRect().height ?? null;
  rects.clear();
  for (const node of flippable())
    rects.set(node.dataset.kanbanFlip, node.getBoundingClientRect());
}

function flip(skip) {
  const previous = boardHeight;
  boardHeight = null;
  if (!board || !rects.size) return;
  const still = prefersReducedMotion.current;
  if (previous !== null) {
    for (const animation of board.getAnimations()) animation.cancel();
    const height = board.offsetHeight;
    if (!still && Math.abs(previous - height) >= 1)
      board.animate(
        [{ height: `${previous}px` }, { height: `${height}px` }],
        REFLOW,
      );
  }
  for (const node of flippable()) {
    const rect = rects.get(node.dataset.kanbanFlip);
    for (const animation of node.getAnimations()) animation.cancel();
    if (still || node.dataset.kanbanFlip === skip || !rect) continue;
    const now = node.getBoundingClientRect();
    const x = rect.left - now.left;
    const y = rect.top - now.top;
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
    node.animate(
      [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
      REFLOW,
    );
  }
  rects.clear();
}

function change(update, skip) {
  snapshot();
  flushSync(update);
  flip(skip);
}

function endDrag() {
  document.documentElement.style.cursor = "";
  landing = false;
  drag = null;
}

function land(landed) {
  const slot = board?.querySelector('[data-kanban-flip="slot"]');
  if (!slot || !floating) return endDrag();
  for (const animation of slot.getAnimations()) animation.cancel();
  landing = true;
  const boardRect = board.getBoundingClientRect();
  const slotRect = slot.getBoundingClientRect();
  const dx =
    slotRect.left - boardRect.left - Number.parseFloat(floating.style.left);
  const dy =
    slotRect.top - boardRect.top - Number.parseFloat(floating.style.top);
  const timing =
    landed === undefined
      ? RETURN
      : {
          duration: Math.min(
            LAND.most,
            LAND.least + Math.hypot(dx, dy) * LAND.perPixel,
          ),
          easing: LAND.easing,
        };
  const rotate = floating.style.rotate || "0deg";
  const scale = floating.style.scale || "1";
  floating.style.transition = "none";
  const lifted = floating.firstElementChild;
  const resting = board.querySelector("[data-kanban-id]");
  if (lifted && resting)
    lifted.animate(
      [
        { boxShadow: getComputedStyle(lifted).boxShadow },
        { boxShadow: getComputedStyle(resting).boxShadow },
      ],
      { ...timing, fill: "forwards" },
    );
  floating.animate(
    [
      { translate: "0px 0px", rotate, scale },
      { translate: `${dx}px ${dy}px`, rotate: "0deg", scale: "1" },
    ],
    { ...timing, fill: "forwards" },
  ).onfinish = () => change(endDrag, landed);
}

function dropTarget(x, y, card, from) {
  const lists = [...(board?.querySelectorAll("[data-kanban-list]") ?? [])];
  const column = lists.findIndex((list) => {
    const rect = list.getBoundingClientRect();
    return x >= rect.left && x <= rect.right;
  });
  if (column < 0) return null;
  if (column !== from.column && !canDrop(card, columns[column])) return from;
  const cards = [...lists[column].querySelectorAll("[data-kanban-id]")];
  const index = cards.findIndex((node) => {
    const rect = node.getBoundingClientRect();
    return y < rect.top + rect.height / 2;
  });
  return { column, index: index < 0 ? cards.length : index };
}

function follow() {
  if (!floating || !board || !drag) return;
  const rect = board.getBoundingClientRect();
  const clamp = (value, max) => Math.min(Math.max(value, 0), Math.max(max, 0));
  floating.style.left = `${clamp(pointer.x - rect.left - drag.grab.x, board.offsetWidth - floating.offsetWidth)}px`;
  floating.style.top = `${clamp(pointer.y - rect.top - drag.grab.y, board.offsetHeight - floating.offsetHeight)}px`;
}

function startPointer(event, card) {
  if (event.button !== 0 || drag || keyboard || disabled || card.fixed) return;
  if (event.target.closest("[data-no-drag]")) return;
  const target = event.currentTarget;
  const origin = { x: event.clientX, y: event.clientY };
  const touch = event.pointerType === "touch";
  const from = find(card.id);
  let started = false;
  let holdTimer = 0;
  let tiltTimer = 0;
  let edgeFrame = 0;
  let last = { x: origin.x, t: 0 };
  const blockScroll = (e) => e.preventDefault();

  const aim = () => {
    const to = dropTarget(pointer.x, pointer.y, card, from);
    if (!to || (to.column === drag.to.column && to.index === drag.to.index))
      return;
    change(() => {
      drag = { ...drag, to };
    });
  };

  const edge = () => {
    const rect = scroller.getBoundingClientRect();
    const past = (distance) =>
      Math.min(1, Math.max(0, (EDGE.size - distance) / EDGE.size));
    const by =
      (past(rect.right - pointer.x) - past(pointer.x - rect.left)) * EDGE.speed;
    const before = scroller.scrollLeft;
    if (by) scroller.scrollLeft += by;
    if (scroller.scrollLeft !== before) aim();
    edgeFrame = requestAnimationFrame(edge);
  };

  const begin = () => {
    started = true;
    const rect = target.getBoundingClientRect();
    last = { x: pointer.x, t: performance.now() };
    document.documentElement.style.cursor = "grabbing";
    getSelection()?.removeAllRanges();
    if (touch)
      target.addEventListener("touchmove", blockScroll, { passive: false });
    change(() => {
      drag = {
        card,
        width: target.offsetWidth,
        height: target.offsetHeight,
        grab: { x: origin.x - rect.left, y: origin.y - rect.top },
        to: from,
      };
    });
    follow();
    edgeFrame = requestAnimationFrame(edge);
    if (prefersReducedMotion.current) return;
    floating.style.transition = `scale ${LIFT.duration}ms ${LIFT.easing}, rotate ${TILT.duration}ms ease-out`;
    void floating.offsetWidth;
    floating.style.scale = String(LIFT.scale);
  };

  const tilt = (x) => {
    if (!floating || prefersReducedMotion.current) return;
    const now = performance.now();
    const speed = (x - last.x) / Math.max(now - last.t, 1);
    last = { x, t: now };
    const angle = Math.max(
      -TILT.max,
      Math.min(TILT.max, speed * TILT.perSpeed),
    );
    floating.style.rotate = `${angle.toFixed(2)}deg`;
    clearTimeout(tiltTimer);
    tiltTimer = setTimeout(() => {
      if (floating) floating.style.rotate = "0deg";
    }, TILT.still);
  };

  const onMove = (e) => {
    if (e.pointerId !== event.pointerId) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    const moved =
      Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > DRAG_THRESHOLD;
    if (!started) {
      if (touch) return moved ? release() : undefined;
      if (!moved) return;
      begin();
    }
    follow();
    tilt(e.clientX);
    aim();
  };

  const release = () => {
    clearTimeout(holdTimer);
    clearTimeout(tiltTimer);
    cancelAnimationFrame(edgeFrame);
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onUp);
    removeEventListener("keydown", onKey, true);
    target.removeEventListener("touchmove", blockScroll);
    stop = null;
  };

  const onUp = (e) => {
    if (e.pointerId !== undefined && e.pointerId !== event.pointerId) return;
    release();
    if (!started) return;
    const rect = board.getBoundingClientRect();
    const inside =
      e.type === "pointerup" &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    const to = inside ? drag.to : from;
    change(() => {
      if (to.column !== from.column || to.index !== from.index) {
        onmove(card, columns[to.column].id, to.index);
        announcement = `${card.title} moved to ${columns[to.column].title}.`;
      }
      drag = { ...drag, to };
    });
    if (prefersReducedMotion.current) return endDrag();
    if (inside) document.documentElement.style.cursor = "";
    land(inside ? card.id : undefined);
  };

  const onKey = (e) => {
    if (e.key !== "Escape" || !started) return;
    e.preventDefault();
    e.stopPropagation();
    onUp(e);
  };

  pointer.x = origin.x;
  pointer.y = origin.y;
  if (touch) holdTimer = setTimeout(begin, TOUCH_HOLD);
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  addEventListener("keydown", onKey, true);
  stop = release;
}

onDestroy(() => {
  stop?.();
  if (drag) document.documentElement.style.cursor = "";
});

function step(card, column, index) {
  snapshot();
  flushSync(() => onmove(card, columns[column].id, index));
  const node = board?.querySelector(
    `[data-kanban-id="${CSS.escape(card.id)}"]`,
  );
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  node?.querySelector("[data-kanban-handle]")?.focus({ preventScroll: true });
  flip();
}

function onCardKeyDown(event, card) {
  if (card.fixed || disabled || drag || landing) return;
  if (!event.target.closest("[data-kanban-handle]")) return;
  const { key } = event;
  if (!keyboard) {
    if (key !== " ") return;
    event.preventDefault();
    keyboard = { id: card.id, from: find(card.id) };
    announcement = `Picked up ${card.title}. Arrow keys move it, Space drops it, Escape puts it back.`;
    return;
  }
  const from = find(card.id);
  if (key === " " || key === "Enter") {
    event.preventDefault();
    keyboard = null;
    announcement = `Dropped ${card.title} in ${columns[from.column].title}.`;
    return;
  }
  if (key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    const { column, index } = keyboard.from;
    step(card, column, index);
    keyboard = null;
    announcement = `${card.title} put back.`;
    return;
  }
  const rtl = getComputedStyle(board).direction === "rtl";
  const forward = rtl ? "ArrowLeft" : "ArrowRight";
  const backward = rtl ? "ArrowRight" : "ArrowLeft";
  let to = null;
  if (key === "ArrowUp") to = { ...from, index: Math.max(0, from.index - 1) };
  else if (key === "ArrowDown")
    to = {
      ...from,
      index: Math.min(columns[from.column].cards.length - 1, from.index + 1),
    };
  else if (key === forward || key === backward) {
    const by = key === forward ? 1 : -1;
    let column = from.column + by;
    while (columns[column] && !canDrop(card, columns[column])) column += by;
    if (!columns[column]) return event.preventDefault();
    to = { column, index: Math.min(from.index, columns[column].cards.length) };
  }
  if (!to) return;
  event.preventDefault();
  if (to.column === from.column && to.index === from.index) return;
  step(card, to.column, to.index);
  announcement = `${columns[to.column].title}, position ${to.index + 1}.`;
}

function onCardFocusOut(card) {
  if (keyboard?.id !== card.id) return;
  const id = card.id;
  setTimeout(() => {
    if (
      keyboard?.id === id &&
      !document.activeElement
        ?.closest("[data-kanban-id]")
        ?.matches(`[data-kanban-id="${CSS.escape(id)}"]`)
    )
      keyboard = null;
  });
}
</script>

{#snippet slot()}
  <div
    aria-hidden="true"
    data-kanban-flip="slot"
    style:height="{drag.height}px"
    class="shrink-0 rounded-xl bg-[repeating-linear-gradient(135deg,var(--border)_0_1px,transparent_1px_7px)] shadow-[inset_0_0_0_1px_var(--border)]"
  ></div>
{/snippet}

<div
  bind:this={board}
  data-slot="kanban-board"
  class={cn("relative flex flex-col gap-5 rounded-2xl bg-muted/50 p-5 text-foreground", className)}
  {...rest}
>
  <p id={hintId} class="sr-only">Press Space to pick a card up, the arrow keys to move it, Space to drop it and Escape to put it back.</p>
  <p aria-live="assertive" class="sr-only">{announcement}</p>
  <div bind:this={scroller} class="-mx-5 -mb-5 flex min-h-0 flex-1 overflow-x-auto px-2">
    {#each columns as column, columnIndex (column.id)}
      {@const cards = drag ? column.cards.filter((c) => c.id !== drag.card.id) : column.cards}
      {@const slotIndex = drag?.to.column === columnIndex ? drag.to.index : -1}
      <section
        aria-label={column.title}
        data-kanban-column={column.id}
        class={cn(
          "relative flex min-w-60 flex-1 basis-0 flex-col gap-3 overflow-y-clip px-3 pb-6 transition-opacity duration-150 ease-out motion-reduce:transition-none",
          columnIndex > 0 && COLUMN_DIVIDER,
          drag && !landing && !canDrop(drag.card, column) && find(drag.card.id).column !== columnIndex && "opacity-45",
        )}
      >
        <span aria-hidden="true" class={cn("h-1 shrink-0 rounded-full", column.bar)}></span>
        <div class="flex h-7 items-center gap-2 text-sm">
          {@render icon?.(column)}
          <h2 class="font-medium" title={column.text}>{column.title}</h2>
          <Badge variant="neutral" size="sm" class="tabular-nums">{column.cards.length}</Badge>
          {@render action?.(column)}
        </div>
        <div data-kanban-list class="flex min-h-24 flex-1 flex-col gap-3 pb-2">
          {#each cards as card, index (card.id)}
            {#if index === slotIndex}{@render slot()}{/if}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              data-slot="kanban-card"
              data-kanban-id={card.id}
              data-kanban-flip={card.id}
              onpointerdown={(e) => startPointer(e, card)}
              onkeydown={(e) => onCardKeyDown(e, card)}
              onkeyup={(e) => e.key === " " && !card.fixed && e.target.closest("[data-kanban-handle]") && e.preventDefault()}
              onfocusout={() => onCardFocusOut(card)}
              class={cn(
                "relative scroll-m-5 overflow-hidden rounded-xl bg-card text-start select-none shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/6%),0_4px_12px_-4px_rgb(0_0_0/10%)] transition-ring has-[[data-kanban-handle]:focus-visible]:ring-3 has-[[data-kanban-handle]:focus-visible]:ring-ring/50 dark:shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/4%)]",
                !card.fixed && "cursor-grab",
                keyboard?.id === card.id && "shadow-[0_0_0_1px_var(--border),0_12px_32px_-8px_rgb(0_0_0/22%)] ring-3 ring-ring/50",
              )}
            >
              {@render content(card, { hintId: card.fixed ? undefined : hintId, held: keyboard?.id === card.id })}
            </div>
          {/each}
          {#if drag && slotIndex >= cards.length}{@render slot()}{/if}
        </div>
      </section>
    {/each}
  </div>
  {#if drag}
    <div
      bind:this={floating}
      data-kanban-floating
      inert
      style:width="{drag.width}px"
      class="pointer-events-none absolute z-50 cursor-grabbing"
    >
      <div class="relative overflow-hidden rounded-xl bg-card text-start select-none shadow-[0_0_0_1px_var(--border),0_12px_32px_-8px_rgb(0_0_0/22%),0_4px_8px_-4px_rgb(0_0_0/10%)]">
        {@render content(drag.card, {})}
      </div>
    </div>
  {/if}
</div>
