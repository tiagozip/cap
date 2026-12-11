<script>
import { Spinner } from "../spinner/index.js";

let { busy = false, children } = $props();
</script>

<span data-busy={busy || undefined} class="grid place-items-center gap-[inherit]">
  <span class="busy-face busy-label col-start-1 row-start-1 inline-flex items-center justify-center gap-[inherit]">{@render children?.()}</span>
  <span aria-hidden="true" class="busy-face busy-spinner col-start-1 row-start-1 inline-flex items-center justify-center">
    <Spinner variant="bars" class="text-current" />
  </span>
</span>
