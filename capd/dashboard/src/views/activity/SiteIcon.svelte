<script module>
const FILES = ["favicon.ico", "favicon.svg", "apple-touch-icon.png"];
const tried = $state({});
</script>

<script>
import Icon from "../../components/Icon.svelte";
import { siteFile } from "../../lib/api.js";

let { host, trusted } = $props();

const file = $derived(trusted && FILES[tried[host] ?? 0]);
</script>

<span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
  {#if file}
    <img
      class="size-4 rounded-[3px] object-contain"
      src={siteFile(host, file)}
      alt=""
      width="16"
      height="16"
      referrerpolicy="no-referrer"
      decoding="async"
      onerror={() => (tried[host] = (tried[host] ?? 0) + 1)}
    />
  {:else}
    <Icon name="globe" size={15} />
  {/if}
</span>
