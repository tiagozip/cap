<script>
import { setContext } from "svelte";

let { label, children } = $props();
setContext("aside", true);
</script>

<aside class="flex min-w-0 flex-col" aria-label={label}>{@render children()}</aside>
