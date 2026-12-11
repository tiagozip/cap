<script>
import { untrack } from "svelte";
import {
  Button,
  Dialog,
  Field,
  Input,
  Segmented,
  Textarea,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { toast } from "../../lib/ui.svelte.js";
import { HOLDS } from "./list-kinds.js";

let { list = null, onclose, onsaved } = $props();

const initial = untrack(() => list);
const editing = !!initial;
let name = $state(initial?.name ?? "");
let description = $state(initial?.description ?? "");
let holds = $state(initial?.kind ?? "user");
let nameError = $state("");
let saving = $state(false);
let nameInput = $state(null);

const PLACEHOLDERS = {
  user: "Users to watch",
  device: "Blocked devices",
  ip: "Challenged IPs",
};

async function save() {
  if (!name.trim()) {
    nameError = "Give the list a name.";
    nameInput?.focus();
    return;
  }
  saving = true;
  const body = { name: name.trim(), description: description.trim() };
  const res = editing
    ? await api("PUT", `/lists/${list.id}`, body)
    : await api("POST", "/lists", { ...body, kind: holds });
  saving = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't save the list", "error");
    return;
  }
  toast(editing ? `Saved ${body.name}` : `Created ${body.name}`);
  onsaved?.(editing ? list.id : res.id);
  onclose();
}
</script>

<Dialog
  title={editing ? "Edit list" : "New list"}
  description="Lists are shared by every key on this server and do nothing until a rule uses them."
  {onclose}
>
  <form id="listForm" class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); save(); }}>
    {#if !editing}
      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-medium" id="listHoldsLabel">Holds</span>
        <Segmented label="What the list holds" bind:value={holds} options={Object.entries(HOLDS).map(([id, h]) => [id, h.label])} />
      </div>
    {/if}
    <Field label="Name" for="listName" error={nameError}>
      <Input
        id="listName"
        maxlength={80}
        placeholder={PLACEHOLDERS[holds] ?? "List name"}
        bind:ref={nameInput}
        bind:value={name}
        invalid={!!nameError}
        aria-describedby={nameError ? "listName-error" : undefined}
        oninput={() => (nameError = "")}
      />
    </Field>
    <Field label="Description" for="listDescription" optional help="Why entries go on this list.">
      <Textarea id="listDescription" maxlength={300} class="min-h-16" bind:value={description} />
    </Field>
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" type="submit" form="listForm" loading={saving}>{editing ? "Save list" : "Create list"}</Button>
  {/snippet}
</Dialog>
