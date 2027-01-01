<script>
import { Icon } from "../../components/cap/index.js";
import { Tip } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { activity } from "./activity.svelte.js";

let { keys } = $props();

const fallen = $derived(keys.find((k) => activity.sites[k.siteKey]?.status));

const words = $derived.by(() => {
  if (!fallen) return "";
  const { kind, hours, usual } = activity.sites[fallen.siteKey].status;
  const { name, solvesLast24h: solves = 0 } = fallen;
  const key = keys.length > 1 ? `${name}: ` : "";
  if (kind === "down")
    return `${key}${Math.round((1 - solves / usual) * 100)}% fewer solves than the usual ${compact(usual)} a day`;
  return hours >= 48
    ? `${key}No solves for ${Math.floor(hours / 24)} days`
    : `${key}No solves for ${hours} ${hours === 1 ? "hour" : "hours"}`;
});
</script>

{#if keys.some((k) => k.secretOutdated)}<span class="shrink-0 text-xs text-destructive">Secret outdated</span>{/if}
{#if fallen}<Tip label={words}>
  {#snippet children(props)}<span {...props} tabindex="-1" role="img" aria-label={words} class="-m-1 flex shrink-0 p-1 text-destructive"><Icon name="trendUp" size={14} class="-scale-y-100" /></span>{/snippet}
</Tip>{/if}
