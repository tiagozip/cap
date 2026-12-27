<script>
import { cn } from "../../../lib/utils.js";
import Icon from "../icon/Icon.svelte";
import PaginationLink from "./PaginationLink.svelte";

let { class: className, text = "Next", ...rest } = $props();
</script>

<PaginationLink aria-label="Go to next page" size="default" class={cn("-me-2.5 pe-1.5!", className)} {...rest}>
  <span class="hidden sm:block">{text}</span>
  <Icon name="chevron-right" data-icon="inline-end" class="rtl:-scale-x-100" />
</PaginationLink>
