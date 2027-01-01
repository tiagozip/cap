<script>
import { getContext, untrack } from "svelte";
import { SECTION } from "../../components/cap/Section.svelte";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../components/ui/index.js";

let { title, id, action, children } = $props();

const uid = $props.id();
const section = getContext(SECTION);
$effect.pre(() => {
  if (!title && action) return untrack(() => section?.hand(action));
});
</script>

<div role="region" aria-labelledby={title ? uid : section?.id} {id} class="flex min-w-0 flex-col scroll-mt-20 max-md:scroll-mt-28">
  {#if title}
    <Card variant="layered" class="cap-card">
      <CardHeader class="-mt-1 flex! min-h-12 items-center justify-between py-2 pe-1!">
        <CardTitle><h3 id={uid}>{title}</h3></CardTitle>
        {#if action}<CardAction>{@render action()}</CardAction>{/if}
      </CardHeader>
      <CardContent class="divide-y divide-border max-sm:px-4">{@render children()}</CardContent>
    </Card>
  {:else}
    <div class="flex min-w-0 flex-col divide-y divide-border px-1 text-sm">{@render children()}</div>
  {/if}
</div>
