<script>
import {
  Button,
  Dialog,
  DurationPicker,
  Field,
  Input,
  More,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { unfold } from "../../polish/settings-c/motion.js";
import { TTL_OPTIONS } from "../events/labels.js";
import { ask, recall } from "./answers.js";
import { foldAt } from "./profile.js";

let {
  kind = "account",
  value,
  values,
  name,
  onLists = [],
  onclose,
  onadded,
} = $props();

const HOLDS = {
  account: "user",
  visitor: "device",
  ip: "ip",
  asn: "asn",
  email_domain: "email_domain",
  country: "country",
};
const COPY = {
  account: ["Accounts to watch", "Add account to list"],
  ip: ["IPs to watch", "Add IP to list"],
  visitor: ["Devices to watch", "Add device to list"],
  email_domain: ["Email domains to watch", "Add domain to list"],
  asn: ["Networks to watch", "Add network to list"],
  country: ["Countries to watch", "Add country to list"],
};
const [placeholder, confirmLabel] = $derived(COPY[kind] ?? COPY.account);

let lists = $state.raw(null);
let pick = $state("__new");
let newName = $state("");
let nameError = $state("");
let ttl = $state("0");
let note = $state("");
let saving = $state(false);
let nameInput = $state(null);
let all = $state(false);
const SHOWN = 6;

const path = `/keys/${app.key.siteKey}/lists`;
const show = (res) => {
  if (saving || (lists && !res?.lists)) return;
  const first = !lists;
  lists = Array.isArray(res?.lists)
    ? res.lists.filter(
        (x) =>
          !/^(blk|chl|alw|frd)_/.test(x.id) &&
          !x.source &&
          ((kind === "email_domain" || kind === "country"
            ? [kind, "mixed"]
            : ["user", "device", "ip", "mixed"]
          ).includes(x.holds) ||
            (kind === "ip" && x.holds === "cidr") ||
            (kind === "asn" && ["asn", "org"].includes(x.holds))) &&
          !onLists.some((o) => o.id === x.id),
      )
    : [];
  if (first || (pick !== "__new" && !lists.some((l) => l.id === pick)))
    pick = lists[0]?.id ?? "__new";
};
const kept = recall(path);
if (kept) show(kept);
ask(path).then(show);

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
    const created = await api("POST", "/lists", {
      name: listName,
      project: app.key.siteKey,
      ...(HOLDS[kind] && { kind: HOLDS[kind] }),
    });
    if (!created?.id) {
      saving = false;
      toast(created?.error || "Couldn't create the list", "error");
      return;
    }
    id = created.id;
    lists = [{ id, name: listName, count: 0 }, ...lists];
    pick = id;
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

<Dialog title="Add to a list" {onclose}>
  <fieldset class="min-w-0 flex flex-col">
    <legend class="mb-1.5 text-sm font-medium">List</legend>
    <More more={!!lists && !all && foldAt(lists.length, SHOWN) < lists.length} label="Show {(lists?.length ?? 0) - SHOWN} more" onmore={() => (all = true)}>
    <div class="-mx-2 flex flex-col" role="radiogroup">
      {#if lists === null}
        <div class="h-18" aria-busy="true"></div>
      {:else}
        {#each [...(all ? lists : lists.slice(0, foldAt(lists.length, SHOWN))).map((l) => [l.id, l.name, l.count, !l.rules?.length && !l.otherKeys]), ["__new", "New list", null, false]] as [lid, label, count, unused] (lid)}
          <label class="trail flex h-9 min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm duration-100 [@media(hover:hover)]:hover:bg-muted">
            <input
              type="radio"
              name="acctListPick"
              value={lid}
              bind:group={pick}
              class="peer size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-background outline-none checked:border-[5px] checked:border-brand focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-[border-width,border-color] motion-safe:duration-150"
              onchange={() => {
                if (lid === "__new") queueMicrotask(() => nameInput?.focus());
              }}
            />
            <span class="min-w-0 flex-1 truncate {lid === '__new' ? 'text-muted-foreground peer-checked:text-foreground' : ''}">{label}</span>
            {#if unused}<span class="shrink-0 text-xs text-muted-foreground">No rule uses it</span>{/if}
            {#if count != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(count)}<span class="sr-only">{" "}entries</span></span>{/if}
          </label>
        {/each}
      {/if}
    </div>
    </More>
  </fieldset>
  {#if pick === "__new"}
    <div transition:unfold>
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
    </div>
  {/if}
  <Field label="Reason" for="acctListNote" optional>
    <Input id="acctListNote" maxlength={200} placeholder="Why it's on the list" bind:value={note} />
  </Field>
  <Field label="Remove after" for="acctListTtl">
    <DurationPicker id="acctListTtl" class="w-full" bind:value={ttl} options={TTL_OPTIONS.map(([v, l]) => [String(v), l])} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" onclick={onclose}>Cancel</Button>
    <Button variant="primary" disabled={lists === null || saving} onclick={add}>{values ? `Add ${name} to list` : confirmLabel}</Button>
  {/snippet}
</Dialog>
