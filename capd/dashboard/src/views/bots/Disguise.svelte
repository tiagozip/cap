<script>
import { Icon } from "../../components/cap/index.js";
import Creature from "./Creature.svelte";
import { DAY } from "./days.js";

let { disguise, since, onopen } = $props();

const gap = $derived(Math.floor((disguise.first - since) / DAY));
const arrived = $derived(
  gap < 1
    ? "less than a day after the block"
    : `${gap} ${gap === 1 ? "day" : "days"} after the block`,
);
</script>

<section class="flex flex-col gap-2.5">
  <h3 class="text-sm font-semibold">Maybe back in disguise</h3>
  <button
    type="button"
    class="touch flex w-full cursor-pointer items-center gap-3.5 rounded-lg p-3 text-start text-sm ring-1 ring-border outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
    onclick={() => onopen(disguise.id)}
  >
    <Creature id={disguise.id} size={36} />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="font-medium break-words">{disguise.name}</span>
      <span class="text-[13px] leading-5 text-pretty text-muted-foreground">First seen {arrived}, on the same network.</span>
    </span>
    <Icon name="right" size={16} class="-me-1 shrink-0 text-muted-foreground" />
  </button>
</section>
