<script>
import { cn } from "../../../lib/utils.js";

let { class: className, children, ...rest } = $props();
</script>

<div
  data-slot="input-group"
  role="group"
  class={cn(
    "group/input-group relative flex h-8 w-full min-w-0 items-center rounded-lg field-control not-rtl:has-[>[data-align=inline-end]]:[&>input]:pr-1.5 not-rtl:has-[>[data-align=inline-start]]:[&>input]:pl-1.5 rtl:has-[>[data-align=inline-end]]:[&>input]:pl-1.5 rtl:has-[>[data-align=inline-start]]:[&>input]:pr-1.5",
    className,
  )}
  {...rest}
>
  {@render children?.()}
</div>
