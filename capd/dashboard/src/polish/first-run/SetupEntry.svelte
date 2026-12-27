<script>
import { Icon } from "../../components/cap/index.js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  useSidebar,
} from "../../components/ui/index.js";
import { app } from "../../lib/state.svelte.js";
import {
  closeSetup,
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
const shown = $derived(
  app.route.tab !== "activity" &&
    pendingSetup(siteKey) &&
    (!finished || open || !setup[siteKey].told),
);

$effect(() => {
  if (!finished) return;
  const progress = setup[siteKey];
  const timer = setTimeout(() => {
    progress.told = true;
  }, 6000);
  return () => clearTimeout(timer);
});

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
</script>

{#if shown}
  <div class="setup relative mb-2">
    <Popover
      bind:open
    >
      <PopoverTrigger>
        {#snippet child({ props })}
          <button
            {...props}
            type="button"
            class="trail flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border ps-2 pe-9 text-start text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-nav-active data-[state=open]:bg-nav-active [@media(hover:hover)]:hover:bg-nav-hover"
            aria-label={finished ? "First token verified, see the receipt" : `Finish setup, ${count} of ${done.length} steps done`}
          >
            <svg class="shrink-0" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <circle cx="9" cy="9" r={R} fill="none" stroke="color-mix(in oklab, var(--foreground) 14%, transparent)" stroke-width="2" />
              <circle class="arc" cx="9" cy="9" r={R} fill="none" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - count / done.length)} transform="rotate(-90 9 9)" opacity={count ? 1 : 0} />
              {#if finished}<path class="mark" d="M6 9.3l2.1 2.1L12.2 7" pathLength="1" fill="none" stroke="var(--success)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />{/if}
            </svg>
            <span class="min-w-0 flex-1 truncate font-medium">{finished ? "First token verified" : "Finish setup"}</span>
            {#if !finished}<span class="count shrink-0 text-[13px] text-muted-foreground tabular-nums">{count} of {done.length}</span>{/if}
          </button>
        {/snippet}
      </PopoverTrigger>
      <PopoverContent
        side={sidebar.isMobile ? "top" : "right"}
        align={sidebar.isMobile ? "center" : "end"}
        sideOffset={sidebar.isMobile ? 8 : 12}
        collisionPadding={12}
        arrow={false}
        class="z-[60] max-h-[min(46rem,calc(100dvh-1.5rem))] w-[min(35rem,calc(100vw-1.5rem))] gap-0 overflow-y-auto overscroll-contain rounded-xl p-0"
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
      onclick={() => (finished ? closeSetup(siteKey) : skipSetup(siteKey))}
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
        stroke-dashoffset 180ms var(--ease-out),
        opacity 200ms ease-out;
    }

    .mark {
      stroke-dasharray: 1;
      animation: mark 220ms 180ms var(--ease-out) both;
    }

    .dismiss,
    .count {
      transition: opacity 120ms ease-out;
    }
  }

  @keyframes mark {
    from {
      stroke-dashoffset: 1;
    }
  }
</style>
