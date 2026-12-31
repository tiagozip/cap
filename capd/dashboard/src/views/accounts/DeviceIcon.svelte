<script>
import Icon from "../../components/Icon.svelte";
import { Tip } from "../../components/ui/index.js";
import { BROWSER_LOGOS, LOGO_HUES, LOGOS, OS_LOGOS } from "./logos.js";
import { deviceName } from "./profile.js";

let { device, size = "sm", tip = true, centered = false } = $props();

const browser = $derived(BROWSER_LOGOS[device?.browser]);
const os = $derived(OS_LOGOS[device?.os]);
const bot = $derived(
  ["HeadlessChrome", "Non-browser"].includes(device?.browser),
);
const big = $derived(size === "lg");
const xs = $derived(size === "xs");
const px = $derived(big ? 30 : centered ? 20 : xs ? 15 : 18);
const box = $derived(centered ? px : big ? 40 : xs ? 20 : 24);
const badge = $derived(big ? 17 : centered ? 11 : xs ? 9 : 10);
const out = $derived(centered ? 5 : 0);
const center = $derived(box + out - badge / 2);
const hole = $derived(
  `radial-gradient(circle ${badge / 2 + (big ? 3 : 2)}px at ${center}px ${center}px, transparent 97%, #000)`,
);
</script>

{#snippet logo(id, px)}
  {@const [h, c] = LOGO_HUES[id] ?? [0, 0]}
  <span class="grid size-full place-items-center fill-[oklch(0.5_var(--c)_var(--h))] dark:fill-[oklch(0.8_calc(var(--c)*0.8)_var(--h))]" style:--h={h} style:--c={c}>
    <svg viewBox="0 0 24 24" class="size-full" width={px} height={px}><path d={LOGOS[id]} /></svg>
  </span>
{/snippet}

{#snippet stack(props = {})}
  <span {...props} type={null} class="relative block shrink-0 text-foreground" style:width="{box}px" style:height="{box}px" role="img" aria-label={deviceName(device)}>
    <span class="absolute top-0 left-0 grid place-items-center" style:width="{px}px" style:height="{px}px" style:mask={os ? hole : null}>
      {#if browser}
        {@render logo(browser, px)}
      {:else}
        <Icon name={bot ? "bot" : "monitor"} size={px} class="text-muted-foreground" />
      {/if}
    </span>
    {#if os}
      <span class="absolute grid place-items-center" style:right="{-out}px" style:bottom="{-out}px" style:width="{badge}px" style:height="{badge}px">
        {@render logo(os, badge)}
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
