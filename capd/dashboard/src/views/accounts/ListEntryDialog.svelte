<script>
import {
  Button,
  Dialog,
  Field,
  Input,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { fullFmt } from "../../lib/format.js";
import { toast } from "../../lib/ui.svelte.js";
import { TTL_OPTIONS } from "../events/labels.js";

let { list, entry, name, onclose, onsaved } = $props();

const KEEP = "keep";
let note = $state(entry.note ?? "");
let expiry = $state(entry.expires ? KEEP : "0");
let saving = $state(false);

const options = $derived([
  ...(entry.expires ? [[KEEP, `Keep, ${fullFmt.format(entry.expires)}`]] : []),
  ...TTL_OPTIONS.map(([v, l]) => [String(v), v ? `In ${l}` : "Never"]),
]);

async function save() {
  saving = true;
  const res = await api("PATCH", `/lists/${list.id}/items`, {
    items: [
      {
        kind: entry.kind,
        value: entry.value,
        note: note.trim(),
        ...(expiry !== KEEP && { ttl: Number(expiry) }),
      },
    ],
  });
  saving = false;
  if (!res?.success || !res.updated) {
    toast(
      res?.error ||
        (res?.missing?.length
          ? `${name} isn't on ${list.name} anymore`
          : `Couldn't save ${name}`),
      "error",
    );
    return;
  }
  toast(`Saved ${name}`);
  onsaved?.();
  onclose();
}
</script>

<Dialog title="Edit {name}" {onclose}>
  <form id="listEntryForm" class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); save(); }}>
    <Field label="Note" for="listEntryNote" optional>
      <Input id="listEntryNote" maxlength={200} placeholder="Why it's on the list" bind:value={note} />
    </Field>
    <Field label="Expires" for="listEntryTtl" help="Cap takes it off the list when it expires.">
      <Select id="listEntryTtl" class="w-full" bind:value={expiry} {options} />
    </Field>
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" type="submit" form="listEntryForm" loading={saving}>Save entry</Button>
  {/snippet}
</Dialog>
