<script>
import { Dialog } from "../../components/cap/index.js";
import { me } from "../../lib/me.svelte.js";
import Sessions from "./Sessions.svelte";

let {
  open = $bindable(),
  of,
  browsers = $bindable(),
  people,
  reload,
} = $props();

const person = $derived(people.find((p) => p.id === of));
const title = $derived(
  of === "all"
    ? "All sessions"
    : of === me.person?.id
      ? "Your sessions"
      : `Sessions for ${person?.name || person?.email || "this user"}`,
);
</script>

<Dialog bind:open {title} size={of === "all" ? "lg" : "md"}>
  {#if of}
    <div class="-mt-2.5"><Sessions {of} bind:browsers {people} {reload} /></div>
  {/if}
</Dialog>
