<script>
import { tick, untrack } from "svelte";
import { backOut, cubicOut, quartOut } from "svelte/easing";
import { Button, Icon } from "../../components/cap/index.js";
import { calm } from "../settings-c/motion.js";
import Unfold from "../settings-c/Unfold.svelte";
import RollingNumber from "./RollingNumber.svelte";

let {
  dirty = false,
  items = [],
  detail = "",
  invalid = false,
  error = "",
  saving = false,
  class: className = "",
  onsave,
  ondiscard,
  onjump,
  bar = $bindable(),
  undo = $bindable(null),
  note = $bindable(""),
} = $props();

let open = $state(false);
let ended = $state("");
let held = $state(false);
let save = $state(null);
let haze = $state();
let tallness = $state(48);
let undoing = $state(false);
let settling = false;
let lastCount = 0;
let row = $state(null);
let tall = $state(0);
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const count = $derived(
  Math.max(1, saving ? untrack(() => lastCount) : items.length),
);
const phase = $derived(
  undoing && !error && !invalid
    ? "undoing"
    : saving
      ? "saving"
      : ended && !dirty
        ? ended
        : invalid
          ? "invalid"
          : error
            ? "error"
            : "dirty",
);
const done = $derived(phase === "saved" || phase === "undone");
const SAYS = {
  saved: "Changes saved",
  undoing: "Changes saved",
  undone: "Changes undone",
  discarded: "Changes discarded",
  invalid: "Fix the marked fields to save",
};
const summary = $derived(phase === "error" ? error : (SAYS[phase] ?? ""));
const over = $derived(
  ["saved", "undoing", "undone", "discarded"].includes(phase),
);
const bad = $derived(phase === "error" || phase === "invalid");
const spoken = $derived(
  { saving: "Saving changes", undoing: "Undoing changes" }[phase] ??
    (summary || `${count} unsaved ${count === 1 ? "change" : "changes"}`),
);

$effect(() => {
  note = over ? summary : "";
});

$effect(() => {
  if (!saving) lastCount = items.length;
  else tall = untrack(() => row)?.offsetHeight ?? 0;
});

$effect(() => {
  if (phase !== "dirty") open = false;
});

$effect(() => {
  if (saving) {
    ended = undoing ? "undone" : "saved";
    if (!undoing) undo = null;
    return;
  }
  if (!ended || undoing) return;
  if (dirty) {
    if (settling) return;
    ended = "";
    undo = null;
    return;
  }
});

$effect(() => {
  if (phase !== "error" || calm()) return;
  untrack(() => bar)?.animate(
    { translate: ["0", "-4px", "3px", "-2px", "1px", "0"] },
    { duration: 300, easing: "ease-out" },
  );
});

export const discard = async () => {
  if (saving) return;
  tall = row?.offsetHeight ?? 0;
  settling = true;
  ended = "discarded";
  const back = ondiscard();
  await tick();
  settling = false;
  if (!back || dirty) {
    ended = "";
    return;
  }
  undo = back;
};

export const restore = async () => {
  if (!undo || undoing) return;
  const put = undo;
  const resave = ended === "saved";
  undoing = resave;
  undo = null;
  put();
  await tick();
  if (!resave) {
    ended = "";
    return;
  }
  await onsave();
  await tick();
  undo = null;
  undoing = false;
};

const back = (e) => {
  if (e.detail > 1) return;
  if (over) restore();
  else discard();
};

const countdown = (line) => {
  held = false;
  const run = line.animate([{ scale: "1 1" }, { scale: "0 1" }], {
    duration: undo ? 4000 : 1600,
    fill: "forwards",
  });
  run.onfinish = () => {
    ended = "";
    undo = null;
  };
  $effect(() => {
    if (held) run.pause();
    else run.play();
  });
  return () => {
    run.onfinish = null;
    run.cancel();
  };
};

const roll =
  (node) =>
  ({ direction }) => {
    if (calm()) return { duration: 120, css: (t) => `opacity:${t}` };
    const far = row.offsetHeight * (direction === "out" ? -0.75 : 0.75);
    const frame = row.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const moved = new DOMMatrix(getComputedStyle(node).transform).m42;
    const ghost = node.cloneNode(true);
    for (const el of ghost.querySelectorAll("[id], [role]"))
      for (const name of ["id", "role"]) el.removeAttribute(name);
    Object.assign(ghost.style, {
      position: "absolute",
      left: `${box.left - frame.left}px`,
      top: `${box.top - frame.top - moved}px`,
      width: `${Math.ceil(box.width) + 1}px`,
    });
    const path = [`translateY(${far}px)`, "none"];
    if (direction === "out") path.reverse();
    for (const layer of haze.children) {
      const copy = ghost.cloneNode(true);
      layer.firstElementChild.append(copy);
      copy.animate(
        { transform: path },
        {
          duration: 480,
          easing: "cubic-bezier(0.25, 1, 0.5, 1)",
          fill: "both",
        },
      ).onfinish = () => copy.remove();
    }
    row.style.setProperty("--save", `${save.offsetWidth + 16}px`);
    return {
      duration: 480,
      easing: quartOut,
      css: (_t, u) => `transform:translateY(${u * far}px)`,
    };
  };

const float =
  () =>
  ({ direction }) => {
    const out = direction === "out";
    if (calm()) return { duration: 120, css: (t) => `opacity:${t}` };
    return {
      duration: out ? 180 : 360,
      easing: out ? cubicOut : backOut,
      css: (t, u) =>
        `opacity:${Math.min(1, t * 1.4)};transform:translateY(${u * (out ? 10 : 22)}px) scale(${1 - u * 0.04});filter:blur(${Math.max(0, u) * 4}px)`,
    };
  };

const jump = async (item) => {
  const { target, folded } = item;
  await onjump?.(item);
  const el = document.getElementById(target) ?? document.getElementById(folded);
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  if (el.matches("input, button, select, textarea, [tabindex]"))
    el.focus({ preventScroll: true });
};
</script>

<svelte:window
  onkeydown={(e) => {
    const key = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !e.defaultPrevented && e.key.toLowerCase();
    if (key === "s" && dirty && !document.querySelector("[role=dialog], [role=alertdialog]")) {
      e.preventDefault();
      onsave();
    } else if (key === "z" && undo && !e.target.closest?.("input, textarea, select, [contenteditable]")) {
      e.preventDefault();
      restore();
    }
    if (e.key !== "Escape" || !open || !bar?.contains(document.activeElement)) return;
    open = false;
    bar.querySelector("[aria-controls=ks-review]")?.focus();
  }}
/>

{#if dirty || saving || ended}
  <div data-save-bar class="ks-float pointer-events-none sticky bottom-5 z-40 mx-auto mt-auto h-0 w-[calc(100%-1.5rem)] max-w-md {className}" transition:float>
    <div class="absolute inset-x-0 bottom-0">
    <div
      bind:this={bar}
      class="ks-bar pointer-events-auto flex flex-col bg-popover text-sm text-popover-foreground w-full"
      role="region"
      aria-label="Unsaved changes"
      onpointerenter={() => (held = over)}
      onpointerleave={() => (held = false)}
      onfocusin={(e) => (held = over && e.target.matches(":focus-visible"))}
      onfocusout={() => (held = false)}
    >
      <Unfold {open} id="ks-review">
        <ul class="flex max-h-64 scroll-slim flex-col overflow-y-auto border-b border-border p-1.5 scroll-end-1.5">
          {#each items as item (item.key)}
            <li>
              <button
                type="button"
                disabled={!item.target}
                class="ks-item flex w-full cursor-pointer disabled:cursor-default items-baseline gap-4 rounded-lg px-2.5 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onclick={() => {
                  open = false;
                  jump(item);
                }}
              >
                <span class="shrink-0 text-muted-foreground">{item.label}</span>
                <span class="ms-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-end">
                  {#if item.added}
                    {#each item.removed as r (r)}<s class="truncate text-muted-foreground decoration-muted-foreground/60">{r}</s>{/each}
                    {#each item.added as a (a)}<span class="truncate">{a}</span>{/each}
                    {#if item.cleared}<span>{item.empty}</span>{/if}
                  {:else}
                    <s class="truncate text-muted-foreground decoration-muted-foreground/60">{item.from}</s>
                    <span class="truncate">{item.to}</span>
                  {/if}
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </Unfold>
      <div bind:this={row} bind:offsetHeight={tallness} class="ks-row flex min-h-12 items-center gap-2 p-2" style:min-height={over && tall ? `${tall}px` : undefined}>
        <div class="me-auto grid min-w-0 items-center">
          {#key summary}
            <span class="ks-rolls flex min-w-0 [grid-area:1/1]" transition:roll>
              {#if summary}
                <span class="min-w-0 ps-2 text-pretty [overflow-wrap:anywhere] {bad ? 'text-destructive' : ''}">{summary}</span>
              {:else}
                <button
                  type="button"
                  class="ks-toggle flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-expanded={open}
                  aria-controls="ks-review"
                  disabled={saving || !items.length}
                  onclick={() => (open = !open)}
                >
                  <span class="flex min-w-0 flex-col leading-4">
                    <span class="whitespace-nowrap"><RollingNumber value={count} /> unsaved change<span class="ks-plural" class:ks-one={count === 1}>s</span></span>
                    {#if detail}<span class="text-xs leading-4 text-pretty text-muted-foreground tabular-nums">{detail}</span>{/if}
                  </span>
                  <Icon name="up" size={14} class="chevron shrink-0 text-muted-foreground {open ? 'rotate-180' : ''}" />
                </button>
              {/if}
            </span>
          {/key}
          <span class="sr-only" role="status">{spoken}</span>
        </div>
        <div class="flex shrink-0 gap-2">
          <Button variant="ghost" size="sm" class={over && !undo && !undoing ? "invisible" : ""} disabled={saving && !undoing || over && !undo && !undoing} loading={undoing} progress="Undoing" onclick={back}>
            <span class="grid justify-items-center">
              <span class="invisible [grid-area:1/1]" aria-hidden="true">Discard</span>
              {#key over}<span class="ks-rolls [grid-area:1/1]" transition:roll>{over ? "Undo" : "Discard"}</span>{/key}
            </span>
          </Button>
          <Button bind:ref={save} variant="primary" size="sm" disabled={phase === "discarded" || undoing} loading={phase === "saving"} complete={done} progress="Saving" completed="Saved" aria-keyshortcuts={mac ? "Meta+S" : "Control+S"} onclick={() => dirty && onsave()}>
            Save
            <kbd class="hidden font-sans text-xs opacity-60 md:inline" aria-hidden="true">{mac ? "⌘S" : "Ctrl S"}</kbd>
          </Button>
        </div>
      </div>
      <div bind:this={haze} class="ks-haze" style:height="{tallness}px" aria-hidden="true" inert>
        {#each [[2, 0.5, 0.8], [4, 1, 0.55], [6, 2, 0.3]] as [at, blur, strength] (at)}
          <div style:--at="{at}px" style:--blur="{blur}px" style:--ink="rgb(0 0 0 / {strength})"><div></div></div>
        {/each}
      </div>
      {#if over && !undoing && !saving}
        {#key `${phase}${!!undo}`}<div class="ks-left" class:invisible={!undo} aria-hidden="true"><span {@attach (line) => untrack(() => countdown(line))}></span></div>{/key}
      {/if}
    </div>
    </div>
  </div>
{/if}

<style>
  .ks-float {
    transform-origin: bottom;
  }

  .ks-haze {
    position: absolute;
    inset: auto 0 0;
    pointer-events: none;

    > div {
      --in: calc(0.5rem - var(--at));
      position: absolute;
      inset: 0;
      mask-image: linear-gradient(
        transparent calc(var(--in) - 2px),
        var(--ink) var(--in),
        transparent calc(var(--in) + 2px),
        transparent calc(100% - var(--in) - 2px),
        var(--ink) calc(100% - var(--in)),
        transparent calc(100% - var(--in) + 2px)
      );

      > div {
        position: absolute;
        inset: 0;
        filter: blur(var(--blur));
      }
    }
  }

  .ks-left {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    overflow: clip;
    pointer-events: none;

    > span {
      position: absolute;
      inset: auto 0 0;
      height: 2px;
      background: var(--muted-foreground);
      opacity: 0.6;
      transform-origin: left;
    }
  }

  .ks-bar {
    position: relative;
    border-radius: var(--radius-xl);
    box-shadow:
      0 0 0 1px var(--border),
      0 1px 2px rgb(0 0 0 / 0.05),
      0 4px 8px -2px rgb(0 0 0 / 0.07),
      0 12px 24px -6px rgb(0 0 0 / 0.12),
      0 28px 56px -12px rgb(0 0 0 / 0.22);

    :global([data-button]) {
      border-radius: calc(var(--radius-xl) - 0.5rem);
    }
  }

  :global(.dark) .ks-bar {
    box-shadow:
      0 0 0 1px var(--border),
      inset 0 1px 0 rgb(255 255 255 / 0.05),
      0 2px 4px rgb(0 0 0 / 0.3),
      0 8px 16px -4px rgb(0 0 0 / 0.4),
      0 20px 40px -8px rgb(0 0 0 / 0.5),
      0 36px 72px -12px rgb(0 0 0 / 0.6);
  }

  .ks-plural {
    display: inline-block;
    max-width: 1ch;
    vertical-align: bottom;
    overflow: clip;
  }

  .ks-one {
    max-width: 0;
    opacity: 0;
  }

  @media (hover: hover) {
    .ks-item:not(:disabled):hover,
    .ks-toggle:not(:disabled):hover {
      background: var(--accent);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .ks-row:has(.ks-rolls:global([inert])) {
      mask:
        linear-gradient(#000 0 0) right / var(--save) 100% no-repeat,
        linear-gradient(
          transparent 6px,
          #000 8px,
          #000 calc(100% - 8px),
          transparent calc(100% - 6px)
        );
    }

    .ks-plural {
      transition:
        max-width 240ms var(--ease-out),
        opacity 240ms var(--ease-out);
    }
  }
</style>
