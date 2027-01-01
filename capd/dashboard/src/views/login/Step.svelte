<script>
import Blocked from "./Blocked.svelte";
import Code from "./Code.svelte";

let { token, error, ...rest } = $props();
</script>

{#if token}
  {#key token}
    <Code {token} {...rest} />
  {/key}
{:else}
  <Blocked text={error} />
{/if}
