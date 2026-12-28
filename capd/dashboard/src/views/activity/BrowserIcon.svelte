<script module>
const ICONS = {
  "Samsung Internet": "planet",
  HeadlessChrome: "hollowChrome",
  "Non-browser": "terminal",
};
</script>

<script>
import Icon from "../../components/Icon.svelte";
import { BROWSER_LOGOS, LOGOS } from "../accounts/logos.js";

let { name } = $props();

const logo = $derived(LOGOS[BROWSER_LOGOS[name]]);
</script>

<span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
  {#if logo}<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d={logo} /></svg>{:else}<Icon name={ICONS[name] ?? "globe"} size={16} />{/if}
</span>
