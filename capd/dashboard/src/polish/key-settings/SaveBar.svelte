<script>
import { untrack } from "svelte";
import { Button, Icon } from "../../components/cap/index.js";
import { calm, rise } from "../settings-c/motion.js";
import Unfold from "../settings-c/Unfold.svelte";

let {
  dirty = false,
  items = [],
  invalid = false,
  error = "",
  saving = false,
  onsave,
  ondiscard,
  onjump,
  bar = $bindable(),
} = $props();

let open = $state(false);
let linger = $state(false);
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const count = $derived(items.length);
const saved = $derived(linger && !saving && !dirty);
const phase = $derived(
  saving
    ? "saving"
    : saved
      ? "saved"
      : invalid
        ? "invalid"
        : error
          ? "error"
          : "dirty",
);
const summary = $derived(
  {
    saving: "Saving changes",
    saved: "Changes saved",
    invalid: "Fix the marked fields to save",
    error,
  }[phase] ??
    (count
      ? `${count} unsaved ${count === 1 ? "change" : "changes"}`
      : "You have unsaved changes"),
);
const review = $derived(phase === "dirty" && count > 0);

$effect(() => {
  if (!review) open = false;
});

$effect(() => {
  if (saving) {
    linger = true;
    return;
  }
  if (!untrack(() => linger)) return;
  if (dirty) {
    linger = false;
    return;
  }
  const timer = setTimeout(() => {
    linger = false;
  }, 1400);
  return () => clearTimeout(timer);
});

$effect(() => {
  if (phase !== "error" || calm()) return;
  untrack(() => bar)?.animate(
    { translate: ["0", "-4px", "3px", "-2px", "1px", "0"] },
    { duration: 300, easing: "ease-out" },
  );
});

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
    if (e.key !== "Escape" || !open || !bar?.contains(document.activeElement)) return;
    open = false;
    bar.querySelector("[aria-controls=ks-review]")?.focus();
  }}
/>

{#if dirty || saving || linger}
  <div data-save-bar class="pointer-events-none sticky bottom-5 z-40 mx-auto mt-auto h-0 w-[calc(100%-1.5rem)] max-w-md" transition:rise>
    <div
      bind:this={bar}
      class="pointer-events-auto absolute inset-x-0 bottom-0 flex flex-col rounded-xl bg-popover text-sm text-popover-foreground shadow-overlay"
      role="region"
      aria-label="Unsaved changes"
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
      <div class="flex min-h-12 items-center gap-2 p-2">
        <div class="me-auto flex min-w-0 items-center">
          {#key phase}
            <span class="ks-phase flex min-w-0">
              {#if review}
                <button
                  type="button"
                  class="ks-toggle flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-expanded={open}
                  aria-controls="ks-review"
                  onclick={() => (open = !open)}
                >
                  <span class="tabular-nums">{summary}</span>
                  <Icon name="up" size={14} class="chevron text-muted-foreground {open ? 'rotate-180' : ''}" />
                </button>
              {:else}
                <span class="flex min-w-0 items-start gap-2 ps-2 {phase === 'error' || phase === 'invalid' ? 'text-destructive' : ''}">
                  {#if phase === "saved"}
                    <span class="ks-check flex h-lh items-center text-success-ink"><Icon name="check" size={16} /></span>
                  {:else if phase === "error" || phase === "invalid"}
                    <span class="flex h-lh items-center"><Icon name="alert" size={16} /></span>
                  {/if}
                  <span class="min-w-0 text-pretty [overflow-wrap:anywhere]">{summary}</span>
                </span>
              {/if}
            </span>
          {/key}
          <span class="sr-only" role="status">{summary}</span>
        </div>
        <div class="ks-actions flex shrink-0 gap-2" data-gone={saved || undefined} inert={saved}>
          <Button variant="ghost" size="sm" disabled={saving} onclick={ondiscard}>Discard</Button>
          <Button variant="primary" size="sm" loading={saving} aria-keyshortcuts={mac ? "Meta+S" : "Control+S"} onclick={onsave}>
            {phase === "error" ? "Try again" : "Save"}
            <kbd class="hidden font-sans text-xs opacity-60 md:inline" aria-hidden="true">{mac ? "⌘S" : "Ctrl S"}</kbd>
          </Button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .ks-actions {
    transition: opacity 150ms var(--ease-out);
  }

  .ks-actions[data-gone] {
    opacity: 0;
  }

  .ks-phase {
    animation: ks-phase 160ms var(--ease-out);
  }

  @media (hover: hover) {
    .ks-item:not(:disabled):hover,
    .ks-toggle:hover {
      background: var(--accent);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .ks-check {
      animation: ks-check 250ms var(--spring);
    }
  }

  @keyframes ks-phase {
    from {
      opacity: 0;
    }
  }

  @keyframes ks-check {
    from {
      scale: 0.4;
    }
  }
</style>
