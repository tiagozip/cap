<script>
import { reason } from "../../lib/reason.js";
import { cn } from "../../lib/utils.js";
import Icon from "../Icon.svelte";
import Button from "./Button.svelte";

let { what, message, onretry, class: className } = $props();

let busy = $state(false);
let failed = $state(0);

const title = $derived(`Couldn't load ${what}`);
const why = $derived(reason(message, title));

const retry = async () => {
  if (busy) return;
  busy = true;
  await Promise.allSettled([Promise.resolve().then(onretry)]);
  busy = false;
  failed += 1;
};
</script>

<div class={cn("flex min-w-0 items-center gap-3 py-4 text-start text-sm", className)} role="alert">
  {#key failed}
    <div class={["flex min-w-0 flex-1 gap-2.5", failed > 0 && "is-shaking [--shake-distance:3px] [--shake-overshoot:1px]"]}>
      <Icon name="alert" size={16} class="mt-0.5 shrink-0 text-destructive" />
      <div class="min-w-0">
        <p class="font-medium text-foreground">{title}</p>
        {#if why}<p class="text-pretty wrap-anywhere text-muted-foreground">{why}</p>{/if}
      </div>
    </div>
  {/key}
  <Button view size="sm" class="shrink-0" loading={busy} onclick={retry}>Try again</Button>
</div>
