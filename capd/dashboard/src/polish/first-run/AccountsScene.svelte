<script>
import { Button, Empty, Icon } from "../../components/cap/index.js";
import { CopyButton } from "../../components/ui/index.js";

let { prompt = null } = $props();
</script>

<div class="grid flex-1 place-items-center px-4 py-6">
  <Empty art="people" title="Catch account takeovers">
    Cap works with your server to catch account takeovers and fake signups. Send the account with each siteverify call to start.
    {#snippet action()}
      <div class="flex flex-wrap justify-center gap-2">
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
    {/snippet}
  </Empty>
</div>
