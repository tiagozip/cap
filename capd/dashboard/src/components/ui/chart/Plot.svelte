<script>
import { onMount, untrack } from "svelte";
import { compact } from "../../../lib/format.js";
import {
  createResolver,
  flagPicture,
  isFlagged,
  seriesTone,
} from "./colors.js";
import { createPlot, PAD } from "./engine.js";
import StillBars from "./StillBars.svelte";

let {
  rows,
  series,
  scale,
  xTicks = [],
  format = compact,
  pow = 1,
  mode = "bar",
  height = 160,
  label,
  readout,
  interactive = true,
  brushable = false,
  zoomed = false,
  tapPicks = false,
  snug = false,
  flag = null,
  cursor = "",
  hover = $bindable(null),
  brush = $bindable(null),
  focus = null,
  selected = null,
  plot = $bindable(),
  width = $bindable(0),
  onpick,
  onrange,
  onescape,
  tip,
  rangeTip,
  children,
  under,
  class: klass = "",
  ...rest
} = $props();

const TIP = 232;
const GAP = 10;

let canvas = $state();
let tall = $state(0);
let theme = $state(0);
let engine;
let tipAt = $state(0);
let side = $state("right");
let armed = $state(null);
let used = $state(false);
let touch = null;

const box = $derived(typeof height === "number" ? `${height}px` : null);
const heightClass = $derived(box ? "" : height);
const domain = $derived(rows.length ? [rows[0].from, rows.at(-1).to] : [0, 1]);
const range = $derived(
  brush
    ? [Math.min(brush.from, brush.to), Math.max(brush.from, brush.to)]
    : null,
);

const yMarks = $derived(
  scale.ticks
    .map((at) => ({ at, label: format(at), up: (at / scale.max) ** pow }))
    .filter((m) => m.up <= 1.01),
);
const xMarks = $derived(
  xTicks
    .map((t) => ({
      ...t,
      x: ((t.at - domain[0]) / (domain[1] - domain[0])) * 100,
    }))
    .filter((m) => m.x >= 0 && m.x <= 100),
);

const still = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

onMount(() => {
  engine = createPlot(canvas);
  const measure = () => {
    width = plot.clientWidth;
    tall = plot.clientHeight;
    if (width && tall) engine.size(width, tall);
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(plot);
  const themes = new MutationObserver(() => {
    theme += 1;
  });
  themes.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "data-flag"],
  });
  return () => {
    sizes.disconnect();
    themes.disconnect();
    engine.dispose();
  };
});

let painted = "";
let picture = null;
let drawn = "";
let shape = "";
let colors = new Map();
$effect(() => {
  const input = {
    rows,
    mode,
    pow,
    domain,
    max: scale.max,
    series,
  };
  const look = `${theme}:${flag}`;
  if (!width || !tall) return;
  untrack(() => {
    const found = flagPicture(plot, () => {
      theme += 1;
    });
    if (found === undefined) return;
    picture = found;
    const retint = painted !== look;
    if (retint) colors = new Map();
    const missing = series.filter((s) => !colors.has(s.color));
    if (retint || missing.length) {
      const resolver = createResolver(plot);
      for (const s of missing)
        colors.set(s.color, resolver.resolve(seriesTone(s)));
      if (retint) {
        const tone = (v) => resolver.resolve(v);
        engine.paints({
          surface: tone("var(--background)"),
          wash: tone("color-mix(in oklab, var(--foreground) 6%, transparent)"),
          select: tone(
            "color-mix(in oklab, var(--foreground) 6%, transparent)",
          ),
          handle: tone(
            "color-mix(in oklab, var(--foreground) 55%, transparent)",
          ),
          rule: tone("color-mix(in oklab, var(--foreground) 22%, transparent)"),
          before: tone(
            "color-mix(in oklab, var(--foreground) 70%, transparent)",
          ),
          mark: tone("var(--destructive)"),
          edge: picture && tone("var(--flag-edge)"),
        });
      }
      resolver.dispose();
    }
    const swap = retint && painted !== "";
    painted = look;
    const span = domain.join();
    const same = span === drawn;
    drawn = span;
    const next = [
      mode,
      rows.some((r) => r.before != null),
      ...series.map((s) => s.id),
    ].join();
    const picked = shape !== "" && next !== shape;
    shape = next;
    const moving = same && !swap && !still() && (picked || engine.moving());
    engine.set(
      {
        ...input,
        picture,
        side: picture && getComputedStyle(plot).getPropertyValue("--flag-side"),
        rows,
        series: series.map((s) => ({
          id: s.id,
          color: colors.get(s.color),
          flagged: !!picture && isFlagged(s),
        })),
      },
      { animate: moving },
    );
  });
});

$effect(() => {
  const next = {
    hover: hover != null && hover < rows.length ? hover : null,
    lit: selected,
    keep: selected,
    brush: range,
    focus,
    count: rows.length,
  };
  if (!width || !tall) return;
  untrack(() => engine?.point(next));
});

$effect(() => {
  if (hover != null && hover < rows.length) tipAt = hover;
  if (hover != null || brush) used = true;
});

const spotAt = (clientX) => {
  const rect = plot.getBoundingClientRect();
  return Math.floor(((clientX - rect.left) / rect.width) * rows.length);
};
const indexAt = (clientX) =>
  Math.min(rows.length - 1, Math.max(0, spotAt(clientX)));

const show = (i) => {
  hover = i;
};

const edgeAt = (clientX) => {
  if (!selected || !brushable) return null;
  const rect = plot.getBoundingClientRect();
  const x = clientX - rect.left;
  const slot = rect.width / rows.length;
  if (Math.abs(x - selected[0] * slot) < 7) return "from";
  if (Math.abs(x - (selected[1] + 1) * slot) < 7) return "to";
  return null;
};
let grip = $state(false);

const commit = () => {
  if (!range) return;
  const [a, b] = range;
  const moved = brush.moved || b > a;
  brush = null;
  hover = null;
  if (moved && onrange) onrange(a, b);
  else if (!moved) onpick?.(a);
};

const down = (e) => {
  rest.onpointerdown?.(e);
  if (!interactive || !rows.length) return;
  if (e.pointerType === "touch") {
    touch = { x: e.clientX, i: indexAt(e.clientX), id: e.pointerId };
    return;
  }
  armed = null;
  if (e.button !== 0) return;
  const i = indexAt(e.clientX);
  if (!brushable) {
    show(i);
    onpick?.(i);
    return;
  }
  plot.setPointerCapture(e.pointerId);
  const edge = edgeAt(e.clientX);
  brush = edge
    ? {
        from: edge === "from" ? selected[1] : selected[0],
        to: i,
        moved: true,
      }
    : { from: i, to: i };
};

const move = (e) => {
  rest.onpointermove?.(e);
  if (e.pointerType === "touch") {
    if (!interactive) show(indexAt(e.clientX));
    else if (brush) brush = { ...brush, to: indexAt(e.clientX) };
    else if (brushable && touch && Math.abs(e.clientX - touch.x) > 8) {
      plot.setPointerCapture(touch.id);
      brush = { from: touch.i, to: indexAt(e.clientX) };
      hover = null;
      armed = null;
    }
    return;
  }
  if (brush) {
    const to = indexAt(e.clientX);
    if (to !== brush.to) brush = { ...brush, to };
    return;
  }
  grip = !!edgeAt(e.clientX);
  const i = spotAt(e.clientX);
  if (i === hover) return;
  if (i >= 0 && i < rows.length) show(i);
  else hover = null;
};

const up = (e) => {
  rest.onpointerup?.(e);
  if (!interactive) return;
  const tapped = touch;
  touch = null;
  if (brush) {
    commit();
    return;
  }
  if (e.pointerType !== "touch" || !tapped) return;
  const i = indexAt(e.clientX);
  if (onpick && (tapPicks || (armed === i && hover === i))) {
    onpick(i);
    return;
  }
  show(i);
  armed = i;
};

const key = (e) => {
  if (!interactive || e.target !== e.currentTarget || !rows.length) return;
  const last = rows.length - 1;
  const moves = {
    ArrowLeft: (i) => Math.max(0, (i ?? last + 1) - 1),
    ArrowRight: (i) => Math.min(last, (i ?? -1) + 1),
    Home: () => 0,
    End: () => last,
  };
  if (e.key === "Escape" && (brush || zoomed || hover != null)) {
    if (!brush && !zoomed) {
      hover = null;
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (brush) brush = null;
    else onescape?.();
    return;
  }
  if (e.key === "Enter" && (brush || (onpick && rows[hover ?? -1]))) {
    e.preventDefault();
    if (brush) commit();
    else onpick(hover);
    return;
  }
  if (!moves[e.key]) return;
  e.preventDefault();
  if (e.shiftKey && brushable) {
    const start = brush?.from ?? hover ?? selected?.[0] ?? 0;
    brush = { from: start, to: moves[e.key](brush?.to ?? start) };
    hover = null;
    return;
  }
  brush = null;
  show(moves[e.key](hover ?? selected?.[0] ?? null));
};

const half = $derived(
  rows.length ? Math.floor((width - width / rows.length) / 2) - GAP : 0,
);
const tipWidth = $derived(
  snug && half >= 128 ? Math.min(TIP, half) : Math.min(TIP, width),
);
const spot = $derived.by(() => {
  if (!width || !rows.length) return null;
  const [lo, hi] = range ?? [tipAt, tipAt];
  const slot = width / rows.length;
  const start = lo * slot - GAP - tipWidth;
  const end = (hi + 1) * slot + GAP;
  const right = end + tipWidth <= width;
  const fits = start >= 0;
  if (!right && !fits)
    return {
      side: "above",
      x: Math.max(
        0,
        Math.min(((lo + hi + 1) / 2) * slot - tipWidth / 2, width - tipWidth),
      ),
    };
  const pick = right && fits ? side : right ? "right" : "left";
  const settled = pick === "above" ? "right" : pick;
  return { side: settled, x: settled === "right" ? end : start };
});
$effect(() => {
  if (spot) side = spot.side;
});
const open = $derived(
  range ? !!rangeTip : hover != null && hover < rows.length && !!tip,
);

const lifted = $derived.by(() => {
  if (spot?.side !== "above" || !open) return null;
  const rect = plot.getBoundingClientRect();
  const x = Math.round(
    Math.max(8, Math.min(rect.left + spot.x, innerWidth - tipWidth - 8)),
  );
  return rect.top > 200
    ? { x, top: "auto", bottom: `${Math.round(innerHeight - rect.top + 12)}px` }
    : { x, top: `${Math.round(rect.bottom + 28)}px`, bottom: "auto" };
});

const reading = $derived(
  interactive
    ? {
        role: "slider",
        tabindex: 0,
        "aria-roledescription": "chart",
        "aria-valuemin": 0,
        "aria-valuemax": Math.max(0, rows.length - 1),
        "aria-valuenow": Math.max(0, Math.min(hover ?? 0, rows.length - 1)),
        "aria-valuetext": readout,
      }
    : {},
);
</script>

<svelte:window onscrollcapture={() => spot?.side === "above" && open && (hover = null)} />

{#snippet body()}
  {#if range}{@render rangeTip?.(range[0], range[1])}{:else if rows[tipAt]}{@render tip?.(tipAt, armed === tipAt)}{/if}
{/snippet}

<div class="relative min-w-0 ps-11 {klass}">
  <div class="pointer-events-none absolute inset-x-0 top-0 {heightClass}" style:height={box} aria-hidden="true">
    {#each yMarks as m (`${scale.max}:${m.at}`)}
      <div class="absolute inset-x-0 h-0" style:bottom="{m.up * 100}%">
        <span class="absolute start-0 bottom-0 w-8 translate-y-1/2 text-end text-[11px] leading-none text-muted-foreground tabular-nums">{m.label}</span>
        <span class="absolute start-11 end-0 bottom-0 border-t {m.at ? 'border-border/60' : 'border-border'}"></span>
      </div>
    {/each}
  </div>

  <div
    bind:this={plot}
    class="relative min-w-0 touch-pan-y rounded-[3px] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card {heightClass} {grip || (brush?.moved && brushable) ? 'cursor-ew-resize' : cursor || (interactive && onpick ? 'cursor-pointer' : 'cursor-default')}"
    style:height={box}
    aria-label={label}
    {...reading}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={(e) => {
      brush = null;
      touch = null;
      rest.onpointercancel?.(e);
    }}
    onpointerleave={(e) => {
      grip = false;
      if (!brush && e.pointerType !== "touch") hover = null;
    }}
    onkeydown={key}
    onfocus={(e) => {
      if (e.target === plot && hover == null && plot.matches(":focus-visible"))
        show(selected?.[0] ?? rows.length - 1);
    }}
    onblur={(e) => {
      if (e.currentTarget.contains(e.relatedTarget)) return;
      hover = null;
      brush = null;
      armed = null;
    }}
  >
    <div class="pointer-events-none absolute inset-0">
{#if import.meta.env.SSR}<StillBars {rows} {series} max={scale.max} height={224} />{/if}
      <canvas bind:this={canvas} class="absolute start-0 w-full max-w-none" style:top="{-PAD}px" style:height="calc(100% + {PAD * 2}px)" aria-hidden="true"></canvas>
    </div>

    {@render children?.()}

    {#if spot && open && spot.side === "above"}
      <div
        class="lift pointer-events-none"
        popover="manual"
        {@attach (node) => node.showPopover()}
        style:left="{lifted.x}px"
        style:top={lifted.top}
        style:bottom={lifted.bottom}
        style:width="{tipWidth}px"
        aria-hidden="true"
      >
        <div class="rounded-lg bg-popover p-2.5 text-xs text-popover-foreground shadow-overlay">{@render body()}</div>
      </div>
    {:else if used && spot && spot.side !== "above" && (tip || rangeTip)}
      <div
        class="track pointer-events-none absolute start-0 top-0 z-30"
        style:translate="{Math.round(spot.x)}px 0"
        style:width="{tipWidth}px"
        aria-hidden="true"
      >
        <div
          class="tip @container rounded-lg bg-popover p-2.5 text-xs text-popover-foreground shadow-overlay"
          class:shown={open}
          style:transform-origin={spot.side === "right" ? "left top" : "right top"}
        >
          {@render body()}
        </div>
      </div>
    {/if}
  </div>

  {#if under}<div class="relative z-20 h-0 min-w-0">{@render under()}</div>{/if}
  <div class="pointer-events-none relative mt-2 h-4 [container-type:inline-size] overflow-hidden text-[11px] text-muted-foreground tabular-nums" aria-hidden="true">
    {#each xMarks as m (m.at)}
      <span class="absolute start-0 whitespace-nowrap" style:translate="clamp({-m.x}cqw, -50%, calc({100 - m.x}cqw - 100%))" style:left="{m.x}cqw">{m.label}</span>
    {/each}
  </div>
</div>

<style>
  .tip {
    opacity: 0;
    transition: opacity 90ms ease-out;
  }

  .tip.shown {
    opacity: 1;
    transition: none;
  }

  .lift {
    position: fixed;
    inset: auto;
    margin: 0;
    border: 0;
    padding: 0;
    overflow: visible;
    background: none;
  }
</style>
