<script>
import { cn } from "../../lib/utils.js";
import Button from "./Button.svelte";

let { message, onretry, class: className } = $props();

let busy = $state(false);
let failed = $state(0);

const retry = async () => {
  if (busy) return;
  busy = true;
  await Promise.allSettled([Promise.resolve().then(onretry)]);
  busy = false;
  failed += 1;
};
</script>

<div class={cn("flex flex-wrap items-center gap-3 py-5", className)} role="alert">
  {#key failed}<p class={["text-sm text-destructive", failed > 0 && "is-shaking [--shake-distance:3px] [--shake-overshoot:1px]"]}>{message}</p>{/key}
  <Button size="sm" loading={busy} onclick={retry}>Try again</Button>
</div>
