<script>
import { untrack } from "svelte";
import { laneOrder } from "../../../../src/policy/rule-order.js";
import {
  Button,
  Dialog,
  Field,
  Icon,
  Input,
  Row,
  Select,
  Textarea,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { fetchRules } from "../../lib/catalog.svelte.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { accountsOn } from "../keyTabs.js";
import Choice from "../protection/Choice.svelte";
import { ruleCache } from "../rules/draft.svelte.js";
import { listOptions, withListAction } from "../rules/list-actions.js";
import Cadence from "../settings/Cadence.svelte";
import { HOLD_CHOICES, holdsFor, LIST_ICONS } from "./list-kinds.js";

let { list = null, kind = "user", onclose, onsaved } = $props();

const initial = untrack(() => list);
const editing = !!initial;
let name = $state(initial?.name ?? "");
let description = $state(initial?.description ?? "");
let holds = $state(untrack(() => initial?.kind ?? kind));
let action = $state("none");
let nameError = $state("");
let saving = $state(false);
let nameInput = $state(null);
let source = $state(initial?.url ? "url" : "");
let url = $state(initial?.url ?? "");
let hours = $state(initial?.hours ?? 24);
let urlError = $state("");

const fillable = !initial || !/^(blk|chl|alw|frd)_/.test(initial.id);

const kinds = $derived(holdsFor(accountsOn(app.key.siteKey)));
const placeholder = $derived(
  HOLD_CHOICES.find(([id]) => id === holds)?.[2] ?? "List name",
);
const options = $derived(listOptions([], holds));
const pickHolds = (id) => {
  holds = id;
  if (!listOptions([], id).includes(action)) action = "none";
};

async function addRule(id, listName) {
  const siteKey = app.key.siteKey;
  const rules = await fetchRules(siteKey);
  if (!Array.isArray(rules)) return { error: "Couldn't load the rules" };
  const res = await api("PUT", `/keys/${siteKey}/rules`, {
    rules: laneOrder(
      withListAction(rules, { id, name: listName, holds }, action),
    ).map(({ stage, ...r }) => r),
    base: rules,
  });
  ruleCache.delete(siteKey);
  return res;
}

const badUrl = (message) => {
  urlError = message;
  document.getElementById("listUrl")?.focus();
};

async function save() {
  if (!name.trim()) {
    nameError = "Give the list a name.";
    nameInput?.focus();
    return;
  }
  if (source && !/^https?:\/\/[^\s@]+$/.test(url.trim()))
    return badUrl("Enter a web address like https://example.com/list.txt.");
  saving = true;
  const body = {
    name: name.trim(),
    description: description.trim(),
    ...(source ? { url: url.trim(), hours } : initial?.url && { url: "" }),
  };
  const res = editing
    ? await api("PUT", `/lists/${list.id}`, body)
    : await api("POST", "/lists", {
        ...body,
        kind: holds,
        project: app.key.siteKey,
      });
  const ruled =
    !editing && res?.success && action !== "none"
      ? await addRule(res.id, body.name)
      : null;
  saving = false;
  if (!res?.success) {
    if (res?.field === "url") return badUrl(res.error);
    toast(res?.error || "Couldn't save the list", "error");
    return;
  }
  if (ruled && !ruled.success)
    toast(
      `Created ${body.name}, but its rule wasn't saved. ${ruled.error ?? ""}`,
      "error",
    );
  else toast(editing ? `Saved ${body.name}` : `Created ${body.name}`);
  onsaved?.(editing ? list.id : res.id);
  onclose();
}
</script>

<Dialog
  title={editing ? "Edit list" : "New list"}
  {onclose}
>
  <form id="listForm" class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); save(); }}>
    {#if !editing}
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm font-medium">What goes on it</legend>
        <div class="grid grid-cols-2 gap-2">
          {#each kinds as [id, label] (id)}
            <label class="flex h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 text-sm text-muted-foreground has-checked:border-foreground has-checked:bg-muted has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">
              <input type="radio" name="listHolds" value={id} checked={holds === id} class="sr-only" onchange={() => pickHolds(id)} />
              <Icon name={LIST_ICONS[id]} size={16} />
              <span class="truncate">{label}</span>
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}
    <Field label="Name" for="listName" error={nameError}>
      <Input
        id="listName"
        maxlength={80}
        {placeholder}
        bind:ref={nameInput}
        bind:value={name}
        invalid={!!nameError}
        aria-describedby={nameError ? "listName-error" : undefined}
        oninput={() => (nameError = "")}
      />
    </Field>
    {#if !editing}
      <div class="flex min-h-9 flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <span class="text-sm font-medium">What to do with them</span>
        <Choice value={action} {options} label="What to do with them" onpick={(id) => (action = id)} />
      </div>
    {/if}
    {#if fillable}
      <div>
        <div class="flex min-h-9 flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <label for="listSource" class="text-sm font-medium">Entries</label>
          <Select id="listSource" options={[["", "Added by hand"], ["url", "Downloaded from a URL"]]} bind:value={source} onchange={() => (urlError = "")} />
        </div>
        <Unfold open={!!source} class="pt-3">
          <Input id="listUrl" type="url" inputmode="url" aria-label="URL of the list" aria-describedby={urlError ? "listUrl-error" : "listUrl-help"} placeholder="https://example.com/list.txt" invalid={!!urlError} bind:value={url} oninput={() => (urlError = "")} />
          {#if urlError}
            <p id="listUrl-error" class="pt-1.5 text-sm text-pretty text-destructive" role="alert">{urlError}</p>
          {:else}
            <p id="listUrl-help" class="pt-1.5 text-xs text-pretty text-muted-foreground">A text file with one entry per line, or a crawler IP file like Googlebot's.</p>
          {/if}
          <Cadence id="listHours" bind:hours />
        </Unfold>
      </div>
    {/if}
    <Field label="Description" for="listDescription" optional>
      <Textarea id="listDescription" maxlength={300} class="min-h-16" bind:value={description} />
    </Field>
  </form>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" type="submit" form="listForm" loading={saving} progress={source ? "Downloading the list" : "Saving"}>{editing ? "Save list" : "Create list"}</Button>
  {/snippet}
</Dialog>
