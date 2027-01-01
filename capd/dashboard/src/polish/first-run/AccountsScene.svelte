<script>
import { Button, Icon } from "../../components/cap/index.js";
import { Card, CopyButton } from "../../components/ui/index.js";

let { prompt = null } = $props();
</script>

<Card variant="layered" role="region" aria-labelledby="accountsSetup">
  <div class="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-lg bg-background p-4">
    <div class="min-w-0 flex-1 basis-80">
      <h2 id="accountsSetup" class="text-[15px] font-medium">Catch account takeovers</h2>
      <p class="mt-1 max-w-xl text-sm text-pretty text-muted-foreground">Cap works with your server to catch account takeovers and fake signups. Send the account with each siteverify call to start.</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button href="https://trycap.dev/guide/capd/accounts" target="_blank" rel="noopener">
        Read the guide
        <Icon name="external" size={14} />
      </Button>
      {#if prompt}
        <CopyButton text={prompt} variant="default" size="lg">
          {#snippet children(copied)}<span>{copied ? "Copied" : "Copy setup prompt"}</span>{/snippet}
        </CopyButton>
      {/if}
    </div>
  </div>
</Card>
