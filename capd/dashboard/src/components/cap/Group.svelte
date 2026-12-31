<script>
import { getContext, untrack } from "svelte";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/index.js";
import { SECTION } from "./Section.svelte";

let { title, description, id, action, children, flush = false } = $props();

const section = getContext(SECTION);
const titled = $derived(section?.title === title);
$effect.pre(() => {
  if (titled && action) return untrack(() => section.hand(action));
});
</script>

<Card variant="layered" class="cap-card" role="region" aria-labelledby={titled ? section.id : id}>
  {#if !titled || description}
  <CardHeader class={[action && !titled && "sm:grid-cols-[1fr_auto]", description ? !titled && "grid-rows-[auto_auto]" : "min-h-11 content-center items-center pt-1 pb-2"]}>
    {#if !titled}<CardTitle><svelte:element this={section ? "h3" : "h2"} {id} class="scroll-mt-24">{title}</svelte:element></CardTitle>{/if}
    {#if description}<CardDescription class="max-w-xl text-pretty">{description}</CardDescription>{/if}
    {#if action && !titled}<CardAction class={description ? "" : "row-span-1"}>{@render action()}</CardAction>{/if}
  </CardHeader>
  {/if}
  <CardContent class={flush ? "px-0" : "divide-y divide-border max-sm:px-4"}>
    {@render children()}
  </CardContent>
</Card>
