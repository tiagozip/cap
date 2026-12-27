<script>
import { untrack } from "svelte";
import Unfold from "../settings-c/Unfold.svelte";
import { drafts, unsaved } from "./dirty.svelte.js";

let {
  section,
  dirty = false,
  error = "",
  changes = [],
  onsave,
  ondiscard,
  draft,
  onrestore,
} = $props();

untrack(() => {
  if (drafts.has(section)) onrestore(drafts.get(section));
});

$effect(() => {
  if (dirty) drafts.set(section, $state.snapshot(draft()));
  else drafts.delete(section);
});

$effect(() => {
  if (!dirty) return;
  const id = section;
  unsaved.set(id, {
    get changes() {
      return changes;
    },
    save: () => onsave(),
    discard: () => ondiscard(),
  });
  const warn = (e) => e.preventDefault();
  window.addEventListener("beforeunload", warn);
  return () => {
    unsaved.delete(id);
    window.removeEventListener("beforeunload", warn);
  };
});
</script>

<Unfold open={!!error}>
  <p class="py-4 text-sm text-pretty text-destructive" role="alert">{error}</p>
</Unfold>
