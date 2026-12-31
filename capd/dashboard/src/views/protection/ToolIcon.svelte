<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import { Icon } from "../../components/cap/index.js";

let { name, size = 12 } = $props();

const FILES = import.meta.glob("../../assets/tools/*.{svg,webp}", {
  eager: true,
  import: "default",
});
const AGENTS = { Brave: "brave-leo", Puppeteer: "cdp-automation" };

const slug = $derived(name.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
const file = $derived(
  FILES[`../../assets/tools/${slug}.svg`] ??
    FILES[`../../assets/tools/${slug}.webp`],
);
</script>

{#if AGENTS[name]}
  <AgentIcon id={AGENTS[name]} {size} />
{:else if file}
  <img src={file} alt="" width={size} height={size} class="shrink-0 {size > 16 ? "rounded-md" : "rounded-[3px]"}" />
{:else}
  <Icon name="puzzle" {size} class="shrink-0 text-muted-foreground" />
{/if}
