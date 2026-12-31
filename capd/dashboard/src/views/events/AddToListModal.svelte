<script module>
import { api } from "../../lib/api.js";
import { app } from "../../lib/state.svelte.js";
import {
  forgetEvents,
  heldLists,
  readLists,
} from "../../polish/event-detail/known.js";

const HOLDS = new Set(["user", "device", "ip", "asn", "mixed"]);

const usable = (lists) =>
  lists?.filter(
    (x) =>
      !/^(blk|chl|alw|frd)_/.test(x.id) &&
      !x.source &&
      (!x.kind || HOLDS.has(x.kind)),
  ) ?? null;

export const prefetchLists = () => readLists(app.key.siteKey);

const LAST = "cap.addToList.last";
const readLast = () => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
const writeLast = (id) => {
  try {
    localStorage.setItem(LAST, id);
  } catch {}
};
</script>

<script>
import { untrack } from "svelte";
import { Button, Checkbox, Dialog, DurationPicker, Field, Input, } from "../../components/cap/index.js";
import { compact } from "../../lib/format.js";
import { toast } from "../../lib/ui.svelte.js";
import { TTL_OPTIONS } from "./labels.js";

let {
  candidates,
  onLists = [],
  checkAll = false,
  siteKey = app.key.siteKey,
  onclose,
} = $props();

const latest = (found) =>
  found.find((x) => x.id === readLast())?.id ?? found[0]?.id ?? "__new";

const held = untrack(() => usable(heldLists(siteKey)));
let lists = $state.raw(held);
let pick = $state(held ? latest(held) : "__new");
let chosen = false;
let newName = $state("");
let nameError = $state("");
let pickError = $state("");
let saving = $state(false);
let saveError = $state("");
let checked = $state(
  untrack(() => candidates.map((_, i) => checkAll || i === 0)),
);
let ttl = $state("0");
let nameInput = $state(null);

untrack(() => readLists(siteKey)).then((found) => {
  if (saving) return;
  lists = usable(found) ?? lists ?? [];
  if (chosen && (pick === "__new" || lists.some((l) => l.id === pick))) return;
  pick = latest(lists);
});

const bare = (v) => String(v).replace(/^AS/i, "");
const already = (c) =>
  onLists.some(
    (l) => l.id === pick && l.kind === c.kind && bare(l.value) === bare(c.value),
  );

const mixed = $derived(new Set(candidates.map((c) => c.kind)).size > 1);

const noun = (k) => (k === "ip" ? "IP" : k === "asn" ? "network" : "device");

const picked = $derived(
  candidates.filter((c, i) => checked[i] && !already(c)).length,
);

const kindLabel = (k) =>
  k === "asn" ? "Network" : k === "visitor" ? "Device" : "IP";

async function add() {
  if (saving) return;
  saveError = "";
  if (pick === "__new" && !newName.trim()) {
    nameError = "Give the new list a name.";
    nameInput?.focus();
    return;
  }
  const items = candidates.filter((c, i) => checked[i] && !already(c));
  if (!items.length) {
    pickError = "Pick at least one thing to add.";
    return;
  }
  const name =
    pick === "__new" ? newName.trim() : lists.find((l) => l.id === pick)?.name;
  saving = true;
  let id = pick;
  if (id === "__new") {
    const created = await api("POST", "/lists", {
      name,
      project: siteKey,
    });
    if (!created?.id) {
      saveError = created?.error || "Couldn't create the list";
      saving = false;
      return;
    }
    id = created.id;
    lists = [...lists, { id, name, count: 0 }];
    pick = id;
    forgetEvents();
  }
  writeLast(id);
  const r = await api("POST", `/lists/${id}/items`, {
    items: items.map(({ kind, value }) => ({ kind, value, ttl: Number(ttl) })),
  });
  saving = false;
  if (!r?.success) {
    saveError = r?.error || "Couldn't add to the list";
    return;
  }
  forgetEvents();
  onclose();
  toast(
    r.added
      ? `Added ${r.added} ${r.added === 1 ? "entry" : "entries"} to ${name}`
      : `Already in ${name}`,
  );
}
</script>

<Dialog title="Add to a list" onclose={() => { if (!saving) onclose(); }}>
  <fieldset class="min-w-0 flex flex-col" disabled={saving}>
    <legend class="mb-1.5 text-sm font-medium">List</legend>
    <div class="-ms-2 -me-3.5 flex max-h-56 scroll-slim flex-col overflow-y-auto" role="radiogroup">
      {#if lists === null}
        <div class="h-18"></div>
      {:else}
        {#each [...lists.map((l) => [l.id, l.name, l.count]), ["__new", "New list", null]] as [lid, name, count] (lid)}
          <label class="trail flex h-9 min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm [@media(hover:hover)]:hover:bg-muted">
            <input
              type="radio"
              name="addListPick"
              value={lid}
              bind:group={pick}
              class="peer size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-background outline-none checked:border-[5px] checked:border-brand focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-[border-width,border-color] motion-safe:duration-150"
              onchange={() => {
                chosen = true;
                if (lid === "__new") queueMicrotask(() => nameInput?.focus());
              }}
            />
            <span class="min-w-0 flex-1 truncate {lid === '__new' ? 'text-muted-foreground peer-checked:text-foreground' : ''}">{name}</span>
            {#if count != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(count)}<span class="sr-only">{" "}entries</span></span>{/if}
          </label>
        {/each}
      {/if}
    </div>
  </fieldset>
  {#if pick === "__new"}
    <Field label="Name" for="addListName" error={nameError}>
      <Input
        id="addListName"
        maxlength={80}
        placeholder="Known scrapers"
        bind:ref={nameInput}
        bind:value={newName}
        invalid={!!nameError}
        aria-describedby={nameError ? "addListName-error" : undefined}
        oninput={() => (nameError = "")}
        onkeydown={(ev) => {
          if (ev.key !== "Enter" || ev.isComposing) return;
          ev.preventDefault();
          add();
        }}
      />
    </Field>
  {/if}
  <fieldset class="min-w-0 flex flex-col" disabled={saving}>
    <legend class="mb-1.5 text-sm font-medium">Add{#if !mixed && candidates[0]}<span class="ms-1 font-normal">{noun(candidates[0].kind)}{candidates.length > 1 ? "s" : ""}</span>{/if}{#if candidates.length > 3}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{picked} of {candidates.length}</span>{/if}</legend>
    <div class="-ms-2 -me-3.5 flex max-h-56 scroll-slim flex-col overflow-y-auto {candidates.length > 6 ? '[mask-image:linear-gradient(to_bottom,black_85%,transparent)] pb-6' : ''}">
      {#each candidates as c, i (i)}
        {@const on = already(c)}
        <div class="trail flex h-9 min-w-0 shrink-0 items-center gap-2.5 rounded-md px-2 {on ? '' : '[@media(hover:hover)]:hover:bg-muted'}">
          <Checkbox id="addCand{i}" disabled={on} bind:checked={() => checked[i] && !on, (v) => (checked[i] = v)} onchange={() => (pickError = "")} />
          <label for="addCand{i}" class="flex h-full min-w-0 flex-1 items-center gap-2 text-sm {on ? 'opacity-60' : 'cursor-pointer'}">
            {#if mixed}<span class="w-16 shrink-0 text-muted-foreground">{kindLabel(c.kind)}</span>{/if}
            <span class="truncate font-mono text-xs transition-[color] duration-150 {checked[i] ? 'text-foreground' : 'text-muted-foreground'}" title={c.value}>{c.kind === "asn" ? `AS${c.value}` : c.value}</span>
            {#if c.label}<span class="truncate text-muted-foreground" title={c.label}>{c.label}</span>{/if}
            {#if on}<span class="ms-auto shrink-0 text-xs text-muted-foreground">Already on it</span>{/if}
          </label>
        </div>
      {/each}
    </div>
    {#if pickError}<p class="text-sm text-destructive" role="alert">{pickError}</p>{/if}
  </fieldset>
  <Field label="Remove after" for="addListTtl">
    <DurationPicker id="addListTtl" class="w-full" bind:value={ttl} options={TTL_OPTIONS.map(([v, l]) => [String(v), l])} />
  </Field>
  {#if saveError}<p class="text-sm text-destructive" role="alert">{saveError}</p>{/if}
  {#snippet footer()}
    <Button variant="ghost" disabled={saving} onclick={onclose}>Cancel</Button>
    <Button variant="primary" disabled={lists === null || saving} aria-busy={saving} onclick={add}>{picked > 1 ? `Add ${picked} ${mixed ? "entries" : `${noun(candidates[0].kind)}s`}` : "Add to list"}</Button>
  {/snippet}
</Dialog>
