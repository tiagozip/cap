<script>
import { cubicOut } from "svelte/easing";
import { Icon } from "../../components/cap/index.js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  useSidebar,
} from "../../components/ui/index.js";
import { app } from "../../lib/state.svelte.js";
import {
  pendingSetup,
  setup,
  skipSetup,
  stepsDone,
  watchSetup,
} from "./setup.svelte.js";

const sidebar = useSidebar();
const siteKey = $derived(app.route.view === "key" ? app.key?.siteKey : null);

$effect(() => watchSetup(siteKey));

let open = $state(false);
let Checklist = $state(null);

const done = $derived(stepsDone(setup[siteKey]?.counts));
const count = $derived(done.filter(Boolean).length);
const finished = $derived(count === done.length);
const shown = $derived(pendingSetup(siteKey) && (!finished || open));

const R = 7;
const C = 2 * Math.PI * R;

$effect(() => {
  app.route;
  open = false;
});

$effect(() => {
  if (!shown || Checklist) return;
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500));
  idle(() =>
    import("./Checklist.svelte").then((m) => {
      Checklist = m.default;
    }),
  );
});

const toCard = () => {
  const card =
    app.route.tab === "activity" && document.getElementById("setup-checklist");
  if (!card) return false;
  sidebar.openMobile = false;
  card.scrollIntoView({
    block: "nearest",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
  card.focus({ preventScroll: true });
  return true;
};

const settle = (_node, { out = false } = {}) =>
  matchMedia("(prefers-reduced-motion: no-preference)").matches
    ? {
        duration: out ? 160 : 320,
        easing: cubicOut,
        css: (t, u) =>
          `opacity: ${t}; transform: translateY(${u * (out ? 2 : 6)}px); filter: blur(${u * 4}px)`,
      }
    : { duration: 0 };
</script>

{#if shown}
  <div class="setup relative mb-2" in:settle out:settle={{ out: true }}>
    <Popover
      bind:open={
        () => open,
        (v) => {
          if (v && toCard()) return;
          open = v;
        }
      }
    >
      <PopoverTrigger>
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            class="trail flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border ps-2 pe-9 text-start text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-nav-active data-[state=open]:bg-nav-active [@media(hover:hover)]:hover:bg-nav-hover"
            aria-label="Finish setup, {count} of {done.length} steps done"
          >
            <svg class="shrink-0" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <circle cx="9" cy="9" r={R} fill="none" stroke="color-mix(in oklab, var(--foreground) 14%, transparent)" stroke-width="2" />
              <circle class="arc" cx="9" cy="9" r={R} fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - count / done.length)} transform="rotate(-90 9 9)" opacity={count ? 1 : 0} />
            </svg>
            <span class="min-w-0 flex-1 truncate font-medium">Finish setup</span>
            <span class="count shrink-0 text-[13px] text-muted-foreground tabular-nums">{count} of {done.length}</span>
          </button>
        {/snippet}
      </PopoverTrigger>
      <PopoverContent
        side={sidebar.isMobile ? "top" : "right"}
        align={sidebar.isMobile ? "center" : "end"}
        sideOffset={sidebar.isMobile ? 8 : 12}
        collisionPadding={12}
        arrow={false}
        class="z-[60] max-h-[min(46rem,calc(100dvh-1.5rem))] w-[min(30rem,calc(100vw-1.5rem))] gap-0 overflow-y-auto overscroll-contain rounded-xl p-0"
      >
        {#if Checklist}
          {#key siteKey}
            <Checklist plain onnavigate={() => (open = false)} />
          {/key}
        {/if}
      </PopoverContent>
    </Popover>
    <button
      type="button"
      class="dismiss absolute end-1.5 top-1/2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-faint-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground"
      aria-label="Hide setup for this key"
      onclick={() => skipSetup(siteKey)}
    >
      <Icon name="x" size={13} />
    </button>
  </div>
{/if}

<style>
  .setup .count {
    margin-inline-end: -1.75rem;
  }

  .dismiss {
    opacity: 0;
  }

  .setup:has(:focus-visible) .dismiss,
  .dismiss:focus-visible {
    opacity: 1;
  }

  .setup:has(:focus-visible) .count {
    opacity: 0;
  }

  @media (hover: hover) {
    .setup:hover .dismiss {
      opacity: 1;
    }

    .setup:hover .count {
      opacity: 0;
    }
  }

  @media (hover: none) {
    .setup .count {
      margin-inline-end: 0;
    }

    .dismiss {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .arc {
      transition:
        stroke-dashoffset 600ms cubic-bezier(0.2, 0.7, 0.3, 1),
        opacity 200ms ease-out;
    }

    .dismiss,
    .count {
      transition: opacity 120ms ease-out;
    }
  }
</style>
