<script>
import Icon from "../../components/Icon.svelte";
import { Tip } from "../../components/ui/index.js";
import { BROWSER_LOGOS, LOGO_HUES, LOGOS, OS_LOGOS } from "./logos.js";
import { deviceName } from "./profile.js";

let { device, size = "sm", tip = true } = $props();

const browser = $derived(BROWSER_LOGOS[device?.browser]);
const os = $derived(OS_LOGOS[device?.os]);
const bot = $derived(
  ["HeadlessChrome", "Non-browser"].includes(device?.browser),
);
const big = $derived(size === "lg");
const xs = $derived(size === "xs");
const px = $derived(big ? 14 : xs ? 8 : 9);
</script>

{#snippet logo(id)}
  {@const [h, c] = LOGO_HUES[id] ?? [0, 0]}
  <span class="grid size-full place-items-center rounded-full fill-[oklch(0.5_var(--c)_var(--h))] dark:fill-[oklch(0.8_calc(var(--c)*0.8)_var(--h))]" style:--h={h} style:--c={c}>
    <svg viewBox="0 0 24 24" width={px} height={px}><path d={LOGOS[id]} /></svg>
  </span>
{/snippet}

{#snippet stack(props = {})}
  <span {...props} type={null} class="relative shrink-0 text-foreground {big ? 'size-10' : xs ? 'size-5' : 'size-6'}" role="img" aria-label={deviceName(device)}>
    <span class="absolute top-0 left-0 grid place-items-center rounded-full bg-background {big ? 'size-6' : xs ? 'size-3' : 'size-3.5'}">
      {#if browser}
        {@render logo(browser)}
      {:else}
        <Icon name={bot ? "bot" : "monitor"} size={px} class="text-muted-foreground" />
      {/if}
    </span>
    {#if os}
      <span class="absolute right-0 bottom-0 grid place-items-center rounded-full bg-background {big ? 'size-6' : xs ? 'size-3' : 'size-3.5'}">
        {@render logo(os)}
      </span>
    {/if}
  </span>
{/snippet}

{#if tip}
  <Tip side="top" label={deviceName(device)}>
    {#snippet children(props)}{@render stack(props)}{/snippet}
  </Tip>
{:else}
  {@render stack()}
{/if}
