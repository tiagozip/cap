<script>
import { Icon } from "../../components/cap/index.js";
import { Card, CardContent } from "../../components/ui/index.js";

let {
  id,
  title,
  icon,
  aside,
  children,
  class: className = "divide-y divide-border",
} = $props();
</script>

<Card variant="layered" role="region" aria-labelledby={id}>
  <div class="flex min-h-9.5 items-center gap-2 px-3.5">
    <Icon name={icon} size={15} class="-ms-0.5 shrink-0 text-muted-foreground" />
    <h3 {id} class="min-w-0 flex-1 scroll-mt-24 font-semibold">{title}</h3>
    {@render aside?.()}
  </div>
  <CardContent class="px-3.5! {className}">
    {@render children()}
  </CardContent>
</Card>
