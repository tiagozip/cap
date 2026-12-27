<script>
import { Button, Dialog, Field, Input } from "../../components/cap/index.js";
import { toast } from "../../lib/ui.svelte.js";
import { uid } from "../explore/fields.js";
import { loadViews, savedViews, saveViews } from "../explore/views.svelte.js";

let { open = $bindable(), siteKey, snapshot, onsaved } = $props();

let name = $state("");
let error = $state("");
let saving = $state(false);

$effect(() => {
  if (!open) return;
  name = "";
  error = "";
});

const ready = () => savedViews.siteKey === siteKey && savedViews.loaded;

async function save(e) {
  e.preventDefault();
  const label = name.trim();
  if (!label) {
    error = "Give this preset a name";
    return;
  }
  saving = true;
  if (!ready()) await loadViews(siteKey);
  if (!ready())
    error = "Couldn't load this key's other presets. Try again in a moment.";
  else if (savedViews.list.length >= 30)
    error = "A key can keep 30 presets. Delete one first.";
  else {
    const view = { id: uid(), name: label, ...snapshot() };
    error = (await saveViews(siteKey, [...savedViews.list, view])) ?? "";
    if (!error) {
      toast(`Saved ${label}`);
      onsaved(view);
      open = false;
    }
  }
  saving = false;
}
</script>

<Dialog bind:open title="Save as preset">
  <form id="evSave" class="flex flex-col gap-4" onsubmit={save}>
    <Field label="Name" for="evSaveName" {error}>
      <Input id="evSaveName" bind:value={name} maxlength="80" autocomplete="off" invalid={!!error} oninput={() => (error = "")} aria-describedby={error ? "evSaveName-error" : undefined} />
    </Field>
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>Cancel</Button>
    <Button variant="primary" type="submit" form="evSave" loading={saving}>Save preset</Button>
  {/snippet}
</Dialog>
