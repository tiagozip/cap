<script>
import { Button, Icon } from "../../components/cap/index.js";
import { CopyButton } from "../../components/ui/index.js";

let { prompt = null } = $props();

const ROWS = [
  ["check", "text-success-ink", "Allowed", "w-20"],
  ["shield", "text-warning-ink", "Asked for a code", "w-14"],
  ["ban", "text-destructive", "Denied", "w-24"],
];
</script>

<div class="grid flex-1 place-items-center px-4 py-6">
  <div class="flex w-full max-w-[25rem] flex-col items-center gap-6 lg:max-w-4xl lg:flex-row lg:gap-14">
    <div class="scene relative w-full max-w-[25rem] shrink-0 p-4" aria-hidden="true">
      <div class="window overflow-hidden rounded-[20px] bg-muted">
        <div class="flex h-9 items-center gap-1.5 px-3.5">
          <span class="size-2 rounded-full bg-foreground/15"></span>
          <span class="size-2 rounded-full bg-foreground/15"></span>
          <span class="size-2 rounded-full bg-foreground/15"></span>
          <span class="mx-auto h-5 w-36 rounded-md bg-foreground/8"></span>
          <span class="w-9"></span>
        </div>
        <div class="flex flex-col gap-3 rounded-t-[14px] bg-background px-6 pt-5 pb-6 ring-1 ring-border">
          <span class="h-2 w-10 rounded-full bg-foreground/15"></span>
          <span class="field flex h-8 items-center gap-1 rounded-lg bg-muted/60 px-2.5 ring-1">
            <span class="h-1.5 w-24 rounded-full bg-foreground/40"></span>
          </span>
          <span class="h-2 w-14 rounded-full bg-foreground/15"></span>
          <span class="field flex h-8 items-center gap-0.5 rounded-lg bg-muted/60 px-2.5 ring-1">
            {#each { length: 8 } as _, i (i)}<span class="size-[5px] rounded-full bg-foreground/55"></span>{/each}
          </span>
          <span class="mt-1 grid h-8 place-items-center rounded-lg bg-primary text-[13px] font-medium text-primary-foreground">Log in</span>
        </div>
      </div>

      <svg class="mx-auto block h-6 w-px overflow-visible" viewBox="0 0 1 36" preserveAspectRatio="none">
        <line class="wire" x1="0.5" y1="0" x2="0.5" y2="36" />
      </svg>

      <div class="host mx-auto flex h-11 w-fit items-center gap-2.5 rounded-xl bg-card ps-3 pe-4 ring-1">
        <Icon name="server" size={16} class="text-muted-foreground" />
        <span class="text-[13px] font-medium">Your server</span>
      </div>

      <svg class="mx-auto block h-6 w-px overflow-visible" viewBox="0 0 1 36" preserveAspectRatio="none">
        <line class="wire" x1="0.5" y1="0" x2="0.5" y2="36" />
      </svg>

      <div class="log flex flex-col gap-0.5 rounded-[14px] bg-card p-1.5 ring-1">
        {#each ROWS as [icon, color, label, width], i (label)}
          <div class="row flex h-9 items-center gap-2.5 rounded-lg px-2" style:--i={i}>
            <span class="size-5 shrink-0 rounded-full bg-foreground/12"></span>
            <span class="h-1.5 {width} rounded-full bg-foreground/25"></span>
            <span class="ms-auto flex items-center gap-1.5 text-xs font-medium {color}">
              <Icon name={icon} size={13} />
              {label}
            </span>
          </div>
        {/each}
      </div>
    </div>

    <div class="flex flex-col items-center gap-6 lg:items-start">
      <div class="flex flex-col items-center gap-1.5 text-center lg:items-start lg:text-start">
        <h2 class="text-lg font-semibold text-balance">Catch account takeovers</h2>
        <p class="max-w-xs text-sm text-pretty text-muted-foreground lg:leading-6">Cap works with your server to catch account takeovers and fake signups. Send the account with each siteverify call to start.</p>
      </div>

      <div class="flex flex-wrap justify-center gap-2 lg:justify-start">
        {#if prompt}
          <CopyButton text={prompt} variant="default" size="lg">
            {#snippet children(copied)}<span>{copied ? "Copied" : "Copy setup prompt"}</span>{/snippet}
          </CopyButton>
        {/if}
        <Button href="https://trycap.dev/guide/capd/accounts" target="_blank" rel="noopener">
          Read the guide
          <Icon name="external" size={14} />
        </Button>
      </div>
    </div>
  </div>
</div>

<style>
  .field,
  .host,
  .log {
    --tw-ring-color: var(--border);
  }

  .window {
    box-shadow:
      0 0 0 1px var(--border),
      0 1px 2px rgb(0 0 0 / 0.04),
      0 4px 10px -4px rgb(0 0 0 / 0.08),
      0 10px 16px -8px rgb(0 0 0 / 0.1);
  }

  .wire {
    stroke: color-mix(in oklab, var(--foreground) 22%, transparent);
    stroke-width: 1.5;
    stroke-dasharray: 3 4;
    vector-effect: non-scaling-stroke;
  }

  @media (prefers-reduced-motion: no-preference) {
    .wire {
      animation: flow 900ms linear infinite;
    }

    .row {
      animation: arrive 6s cubic-bezier(0.25, 1, 0.5, 1) infinite;
      animation-delay: calc(var(--i) * 700ms);
      animation-fill-mode: backwards;
    }
  }

  @keyframes flow {
    to {
      stroke-dashoffset: -7;
    }
  }

  @keyframes arrive {
    0% {
      opacity: 0;
      translate: 0 -6px;
      filter: blur(3px);
    }
    8%,
    80% {
      opacity: 1;
      translate: 0 0;
      filter: none;
    }
    92%,
    100% {
      opacity: 0;
      translate: 0 0;
      filter: blur(3px);
    }
  }
</style>
