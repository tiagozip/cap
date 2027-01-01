<script>
import { reason } from "../../lib/reason.js";
import Button from "./Button.svelte";
import Empty from "./Empty.svelte";

let {
  what = "this page",
  title = `Couldn't load ${what}`,
  error,
  onretry,
  variant = "page",
  class: className = "",
} = $props();

let busy = $state(false);

const why = $derived(reason(error, title));

const retry = async () => {
  if (busy) return;
  if (!onretry) return location.reload();
  busy = true;
  await Promise.allSettled([Promise.resolve().then(onretry)]);
  busy = false;
};
</script>

{#snippet said()}{why}{/snippet}

<Empty art="offline" alarm {variant} {title} class={className} children={why ? said : undefined}>
  {#snippet action()}<Button view size={variant === "page" ? "md" : "sm"} loading={busy} onclick={retry}>{onretry ? "Try again" : "Reload page"}</Button>{/snippet}
</Empty>
