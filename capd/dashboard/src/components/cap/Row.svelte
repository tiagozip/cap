<script>
import { acting } from "../../lib/loading.svelte.js";
import Icon from "../Icon.svelte";
import { Tip } from "../ui/index.js";
import Tag from "./Tag.svelte";

let {
  label,
  tag,
  for: htmlFor,
  help,
  hint,
  warning,
  wide = false,
  inline = false,
  muted = false,
  below,
  dense = false,
  children,
} = $props();

const morph = (outer) => {
  const inner = outer.firstElementChild;
  const spots = new Map();
  let height = 0;
  let gliding = null;
  let ghosts = [];

  const measure = () => {
    height = inner.offsetHeight;
    spots.clear();
    for (const el of inner.children)
      spots.set(el, {
        top: el.offsetTop,
        left: el.offsetLeft,
        width: el.offsetWidth,
        leaving: el.getAnimations().length > 0,
      });
  };

  const settle = () => {
    for (const ghost of ghosts) ghost.remove();
    ghosts = [];
    gliding?.cancel();
    gliding = null;
    outer.style.removeProperty("overflow");
    outer.style.removeProperty("overflow-clip-margin");
  };

  const mutate = new MutationObserver((records) => {
    const added = records
      .flatMap((r) => [...r.addedNodes])
      .filter((n) => n.nodeType === 1 && n.isConnected && !spots.has(n));
    const gone = records
      .flatMap((r) => [...r.removedNodes])
      .filter((n) => n.nodeType === 1 && !n.isConnected && spots.has(n));
    if (!added.length && !gone.length) return;
    const places = new Map(gone.map((n) => [n, spots.get(n)]));
    const from = gliding ? outer.offsetHeight : height;
    settle();
    measure();
    const still =
      !from ||
      !acting() ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      added.some((n) => n.getAnimations().length) ||
      [...places.values()].some((spot) => spot.leaving) ||
      Math.abs(height - from) < 2;
    if (still) return;
    const opening = height > from;
    const timing = {
      duration: opening ? 140 : 100,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    };
    outer.style.overflow = "clip";
    outer.style.overflowClipMargin = "4px";
    for (const node of added) node.animate({ opacity: [0, 1] }, timing);
    for (const [node, { top, left, width }] of places) {
      node.inert = true;
      node.setAttribute("aria-hidden", "true");
      Object.assign(node.style, {
        position: "absolute",
        top: `${top}px`,
        left: `${left}px`,
        width: `${width}px`,
      });
      outer.append(node);
      ghosts.push(node);
      node.animate(
        { opacity: [1, 0] },
        { duration: 100, fill: "forwards", easing: "ease-out" },
      );
    }
    const run = outer.animate({ height: [`${from}px`, `${height}px`] }, timing);
    gliding = run;
    run.onfinish = settle;
  });
  const resize = new ResizeObserver(measure);
  mutate.observe(inner, { childList: true });
  resize.observe(inner);
  return () => {
    mutate.disconnect();
    resize.disconnect();
    settle();
  };
};
</script>

<div class="@container/row">
  <div data-inline={inline || undefined} class="row grid items-start [--below:-0.75rem] {dense ? 'gap-2 py-2' : help ? 'gap-3 py-5' : 'gap-1 py-2'} @2xl/row:grid-cols-[minmax(0,max(16rem,44%))_minmax(0,1fr)] @2xl/row:gap-10 {muted ? 'opacity-60' : ''}">
    <div class="{help ? '' : 'name'} flex min-w-0 flex-col gap-1 {help ? '' : 'justify-center @2xl/row:min-h-9'}">
      <div class="flex flex-wrap items-center gap-2">
        {#if htmlFor}
          <label for={htmlFor} title={hint} class="text-sm font-medium">{label}</label>
        {:else}
          <p class="text-sm font-medium" title={hint}>{label}</p>
        {/if}
        {#if warning}
          <Tip label={warning}>
            {#snippet children(props)}<span {...props} role="img" class="-m-1 flex cursor-help rounded-sm p-1 text-warning-ink outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={warning}><Icon name="alert" size={15} /></span>{/snippet}
          </Tip>
        {/if}
        {#if tag}<Tag tone="warning">{tag}</Tag>{/if}
      </div>
      {#if help}<p class="text-sm text-pretty text-muted-foreground">{help}</p>{/if}
    </div>
    <div class="flex min-w-0 flex-col gap-3 {wide ? '' : '@2xl/row:items-end'}">
      {#if help}
        {@render children?.()}
      {:else}
        <div class="flex min-h-9 w-full min-w-0 flex-col justify-center gap-3 {wide ? '' : '@2xl/row:items-end'}">
          {@render children?.()}
        </div>
      {/if}
      {#if below}
        <div {@attach morph} class="relative col-span-full mt-(--below) w-full min-w-0">
          <div class="flex w-full min-w-0 flex-col gap-3 pt-3 empty:pt-0 {wide ? '' : '@2xl/row:items-end'}">{@render below()}</div>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  @container row (width < 42rem) {
    .row:is([data-inline], :has(> div:last-child > :global(:is([role="switch"], [data-button]):only-child), > div:last-child > div > :global(:is([role="switch"], [data-button]):only-child), > div:last-child > div > div > :global(:is([role="switch"], [data-button]):only-child))) {
      --below: 0px;
      grid-template-columns: minmax(0, 1fr) auto;
      row-gap: 0;

      > .name {
        min-height: 2.25rem;
      }

      > div:last-child {
        display: contents;
      }
    }
  }
</style>
