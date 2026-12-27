<script>
import { cn } from "../../../lib/utils.js";
import Button from "../button/Button.svelte";

let { class: className, size, children, ...rest } = $props();
</script>

<Button data-size={size} variant="ghost" class={cn("flex size-6 items-center gap-2 rounded-[calc(var(--radius)-4px)] p-0 text-sm shadow-none", className)} {...rest}>
  {@render children?.()}
</Button>
