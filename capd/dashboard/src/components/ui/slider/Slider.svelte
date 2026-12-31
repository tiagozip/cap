<script module>
const thumbClasses = {
  default: "[--slider-thumb:1.25rem] pointer-coarse:[--slider-thumb:1.75rem]",
  sm: "[--slider-thumb:18px] pointer-coarse:[--slider-thumb:1.5rem]",
};
</script>

<script>
import { Slider } from "bits-ui";
import { lockState } from "../../../lib/locked.js";
import { cn } from "../../../lib/utils.js";

let {
  class: className,
  value = $bindable(),
  min = 0,
  max = 100,
  size = "default",
  thumbLabel,
  ...rest
} = $props();

const locked = lockState();
let pointer = false;
let keyboardFocus = $state(false);
const detents = $derived((max - min) / (rest.step ?? 1) <= 40);
</script>

<Slider.Root
  type="single"
  bind:value={() => value ?? min, (v) => (value = v)}
  {min}
  {max}
  thumbPositioning="exact"
  data-slot="slider"
  class={cn(
    "relative flex items-center cursor-pointer data-disabled:cursor-not-allowed after:absolute after:-inset-y-3 after:inset-x-0 pointer-coarse:after:-inset-y-[19px] select-none data-disabled:opacity-50 data-[orientation=horizontal]:w-full",
    className,
  )}
  data-detents={detents || undefined}
  data-keys={keyboardFocus || undefined}
  onpointerdown={() => {
    pointer = true;
    keyboardFocus = false;
  }}
  {...rest}
  disabled={rest.disabled || locked()}
>
  {#snippet children({ thumbItems })}
    <span
      data-slot="slider-track"
      class="relative grow overflow-hidden rounded-full bg-input select-none h-1.5 w-full"
    >
      <Slider.Range data-slot="slider-range" class="slider-range bg-brand select-none h-full" />
    </span>
    {#each thumbItems as { index, value } (index)}
      <Slider.Thumb
        {index}
        style="--at: {(value - min) / (max - min)}"
        data-slot="slider-thumb"
        aria-label={thumbLabel}
        onfocus={() => {
          keyboardFocus = !pointer;
          pointer = false;
        }}
        onkeydown={() => {
          keyboardFocus = true;
        }}
        class={cn(
          "slider-thumb size-(--slider-thumb) relative z-10 block shrink-0 cursor-grab rounded-full border border-black/25 bg-white dark:border-transparent data-active:cursor-grabbing outline-none select-none after:absolute after:-inset-2 data-disabled:pointer-events-none",
          thumbClasses[size],
          keyboardFocus && "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      />
    {/each}
  {/snippet}
</Slider.Root>

<style>
  :global(.slider-thumb) {
    margin-inline-start: calc(var(--slider-thumb) * (0.5 - var(--at)));
  }

  @media (prefers-reduced-motion: no-preference) {
    :global([data-slot="slider"]) {
      --slide: 0.1s var(--ease-out);
    }

    :global([data-slot="slider"][data-detents]) {
      --slide: 0.24s var(--spring);
    }

    :global(.slider-thumb) {
      transition:
        scale 0.25s var(--spring),
        left var(--slide),
        right var(--slide);
    }

    :global(.slider-range) {
      transition:
        left var(--slide),
        right var(--slide);
    }

    :global(.slider-thumb[data-active]) {
      scale: 1.15;
    }

    :global([data-slot="slider"][data-keys]) {
      --slide: 0s;
    }
  }
</style>
