<script>
import { LoadError } from "../../components/cap/index.js";
import { samples } from "../../lib/samples.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import UpdateCheck from "./UpdateCheck.svelte";

let { about, error, onretry } = $props();
</script>

<Ready form data={about} sample={samples.about} {error}>
  {#snippet errorMessage()}
    <LoadError what="the version" message={error} {onretry} />
  {/snippet}
  {#snippet children(a)}
    <dl class="flex flex-col divide-y divide-border text-sm [&>div]:flex [&>div]:min-h-14 [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&>div]:py-3">
      <div>
        <dt class="font-medium">Cap</dt>
        <dd class="text-muted-foreground tabular-nums">v{a.ver}</dd>
      </div>
      <div>
        <dt class="font-medium">Bun</dt>
        <dd class="text-muted-foreground tabular-nums">v{a.bun}</dd>
      </div>
      <div><UpdateCheck /></div>
    </dl>
  {/snippet}
</Ready>
