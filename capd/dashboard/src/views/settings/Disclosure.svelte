<script>
import { Icon } from "../../components/cap/index.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { id, label, onintent, children } = $props();

let open = $state(false);
</script>

<div>
  <button
    type="button"
    class="group flex w-full cursor-pointer items-start justify-between gap-6 rounded-md py-4 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    aria-label={label}
    aria-expanded={open}
    aria-controls={id}
    onpointerenter={onintent}
    onfocus={onintent}
    onclick={() => (open = !open)}
  >
    <span class="min-w-0 text-sm font-medium">{label}</span>
    <span class="flex h-[1.125rem] shrink-0 items-center">
      <Icon name="down" size={16} class="text-muted-foreground chevron [@media(hover:hover)]:group-hover:text-foreground {open ? 'rotate-180' : ''}" />
    </span>
  </button>
  <Unfold {open} {id} class="pt-1 pb-5">{@render children()}</Unfold>
</div>
