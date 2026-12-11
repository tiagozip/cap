<script>
import {
  Button,
  Dialog,
  Field,
  Input,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { toast } from "../../lib/ui.svelte.js";
import { TTL_OPTIONS } from "../events/labels.js";

let {
  kind = "account",
  value,
  values,
  name,
  onLists = [],
  onclose,
  onadded,
} = $props();

const COPY = {
  account: [
    "A list does nothing until a rule uses it, and never locks anyone out.",
    "Accounts to watch",
    "Add account to list",
  ],
  ip: [
    "A list does nothing until a rule uses it.",
    "IPs to watch",
    "Add IP to list",
  ],
  visitor: [
    "A list does nothing until a rule uses it.",
    "Devices to watch",
    "Add device to list",
  ],
  asn: [
    "A list does nothing until a rule uses it.",
    "Networks to watch",
    "Add network to list",
  ],
};
const [blurb, placeholder, confirmLabel] = $derived(COPY[kind] ?? COPY.account);

let lists = $state(null);
let pick = $state("__new");
let newName = $state("");
let nameError = $state("");
let ttl = $state("0");
let note = $state("");
let saving = $state(false);
let nameInput = $state(null);
let all = $state(false);
const SHOWN = 6;

api("GET", "/lists").then((l) => {
  lists = Array.isArray(l)
    ? l.filter(
        (x) =>
          !x.id.startsWith("blk_") &&
          !x.source &&
          !onLists.some((o) => o.id === x.id),
      )
    : [];
  pick = lists[0]?.id ?? "__new";
});

async function add() {
  if (pick === "__new" && !newName.trim()) {
    nameError = "Give the new list a name.";
    nameInput?.focus();
    return;
  }
  saving = true;
  let id = pick;
  const listName =
    pick === "__new" ? newName.trim() : lists.find((l) => l.id === pick)?.name;
  if (id === "__new") {
    const created = await api("POST", "/lists", { name: listName });
    if (!created?.id) {
      saving = false;
      toast(created?.error || "Couldn't create the list", "error");
      return;
    }
    id = created.id;
  }
  const r = await api("POST", `/lists/${id}/items`, {
    items: (values ?? [value]).map((v) => ({
      kind,
      value: String(v),
      ttl: Number(ttl),
      ...(note.trim() && { note: note.trim() }),
    })),
  });
  saving = false;
  if (!r?.success) {
    toast(r?.error || `Couldn't add ${name} to the list`, "error");
    return;
  }
  toast(r.added ? `Added ${name} to ${listName}` : `Already in ${listName}`);
  onadded?.({ id, name: listName, added: r.added });
  onclose();
}
</script>

<Dialog title="Add to a list" description={blurb} {onclose}>
  <fieldset class="flex flex-col">
    <legend class="mb-1.5 text-sm font-medium">List</legend>
    <div class="-mx-2 flex flex-col" role="radiogroup">
      {#if lists === null}
        {#each [0, 1] as i (i)}
          <div class="flex h-9 items-center gap-2.5 px-2" aria-hidden="true">
            <span class="size-4 rounded-full bg-muted"></span>
            <span class="h-3 w-28 rounded-sm bg-muted"></span>
          </div>
        {/each}
      {:else}
        {#each [...(all || lists.length <= SHOWN + 1 ? lists : lists.slice(0, SHOWN)).map((l) => [l.id, l.name, l.count]), ["__new", "New list", null]] as [lid, label, count] (lid)}
          <label class="trail flex h-9 min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm transition-[background-color] duration-100 [@media(hover:hover)]:hover:bg-muted">
            <input
              type="radio"
              name="acctListPick"
              value={lid}
              bind:group={pick}
              class="peer size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-background outline-none checked:border-[5px] checked:border-primary focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-[border-width,border-color] motion-safe:duration-150"
              onchange={() => {
                if (lid === "__new") queueMicrotask(() => nameInput?.focus());
              }}
            />
            <span class="min-w-0 flex-1 truncate {lid === '__new' ? 'text-muted-foreground peer-checked:text-foreground' : ''}">{label}</span>
            {#if count != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(count)}<span class="sr-only">{" "}entries</span></span>{/if}
          </label>
        {/each}
      {/if}
    </div>
    {#if lists && !all && lists.length > SHOWN + 1}
      <button type="button" class="mt-1 self-start rounded-sm text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={() => (all = true)}>Show {lists.length - SHOWN} more</button>
    {/if}
  </fieldset>
  {#if pick === "__new"}
    <Field label="Name" for="acctListName" error={nameError}>
      <Input
        id="acctListName"
        maxlength={80}
        {placeholder}
        bind:ref={nameInput}
        bind:value={newName}
        invalid={!!nameError}
        aria-describedby={nameError ? "acctListName-error" : undefined}
        oninput={() => (nameError = "")}
      />
    </Field>
  {/if}
  <Field label="Note" for="acctListNote">
    <Input id="acctListNote" maxlength={200} placeholder="Why it's on the list" bind:value={note} />
  </Field>
  <Field label="Remove after" for="acctListTtl">
    <Select id="acctListTtl" class="w-full" bind:value={ttl} options={TTL_OPTIONS.map(([v, l]) => [String(v), l])} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" disabled={lists === null || saving} onclick={add}>{values ? `Add ${name} to list` : confirmLabel}</Button>
  {/snippet}
</Dialog>
