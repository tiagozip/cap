<script>
import { Button, Empty, Icon, PageHeader } from "../../components/cap/index.js";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { app, navigate } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { accountsOn } from "../keyTabs.js";
import ChoiceHint from "../protection/ChoiceHint.svelte";
import { rulesOf } from "../rules/list-actions.js";
import { createRules } from "../rules/store.svelte.js";
import { ask, forgetAnswers, recall, warm } from "./answers.js";
import { isKeyList } from "./blocking.svelte.js";
import { deleteList } from "./delete-list.js";
import ListAddDialog from "./ListAddDialog.svelte";
import ListCard from "./ListCard.svelte";
import ListFormDialog from "./ListFormDialog.svelte";
import { lazy } from "./lazy.js";
import {
  createdOn,
  HOLDS,
  holdsFor,
  holdsLabel,
  sameNames,
} from "./list-kinds.js";
import { LIST_RANGE, listPath, refreshEntityLists } from "./lists.svelte.js";

const sk = app.key.siteKey;
const unused = (l) =>
  l.id.startsWith("frd_") && !Object.values(l.counts ?? {}).some(Boolean);
const path = `/keys/${sk}/lists`;
const kinds = holdsFor(accountsOn(sk));
const visible = (res) =>
  res && { ...res, lists: res.lists.filter((l) => !l.source && !unused(l)) };
let data = $state.raw(visible(recall(path)));
let error = $state("");
let creating = $state(null);
let query = $state("");
async function load() {
  const res = await ask(path);
  if (!res?.lists) {
    error = res?.error || "Couldn't load lists";
    return;
  }
  error = "";
  data = visible(res);
}
load();

const store = createRules(sk, { rulesOnly: true });
const loadEditor = lazy(() => import("../lists/ListEditor.svelte"));
let dialog = $state.raw(null);
const close = () => {
  dialog = null;
};
const changed = () => {
  forgetAnswers();
  load();
  refreshEntityLists(sk);
};
const addTo = async (list) => {
  const kinds = Object.values(list.counts ?? {}).filter(Boolean).length;
  if (HOLDS[list.holds] && kinds < 2) {
    dialog = { list, adding: true };
    return;
  }
  try {
    dialog = { list, Editor: await loadEditor() };
  } catch {
    toast("Couldn't open the list editor, try again", "error");
  }
};
const remove = async (list) =>
  (await deleteList({
    ...list,
    ruled: rulesOf(store.rules, list.id).length > 0,
  })) && changed();

const aim = (e) => {
  const link = e.target.closest?.("li")?.querySelector("a[href*='/lists/']");
  const id = link && decodeURIComponent(link.href.split("/lists/")[1]);
  if (!id) return;
  if (e.target.closest("button")) loadEditor().catch(() => {});
  warm(listPath(sk, id, { range: LIST_RANGE }));
};

const twins = $derived(sameNames(data?.lists ?? []));
const shown = $derived.by(() => {
  const q = query.trim().toLowerCase();
  const lists = (data?.lists ?? []).toSorted(
    (a, b) => isKeyList(sk, b.id) - isKeyList(sk, a.id),
  );
  return q
    ? lists.filter((l) =>
        `${l.name} ${l.description} ${holdsLabel(l.holds)}`
          .toLowerCase()
          .includes(q),
      )
    : lists;
});

const created = (id) => {
  refreshEntityLists(sk);
  navigate({ view: "key", siteKey: sk, tab: "lists", id });
};
</script>

<PageHeader title="Lists" />

{#if creating}
  <ListFormDialog kind={creating} onclose={() => (creating = null)} onsaved={created} />
{/if}
{#if dialog?.adding}
  <ListAddDialog list={dialog.list} siteKey={sk} onclose={close} onadded={changed} />
{:else if dialog?.Editor}
  <dialog.Editor id={dialog.list.id} onchange={changed} onclose={close} />
{:else if dialog}
  <ListFormDialog list={dialog.list} onclose={close} onsaved={changed} />
{/if}
<ChoiceHint />

{#if error && !data}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art="offline" title="Couldn't load lists">
      {error}
      {#snippet action()}<Button view size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  </div>
{:else if data && !data.lists.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art="lists" title="No lists yet">
      Put people, IPs, countries or websites on a list, then match them in a rule.
      {#snippet action()}<Button size="sm" onclick={() => (creating = kinds[0][0])}>Create a list</Button>{/snippet}
    </Empty>
  </div>
{:else}
  <div class="flex items-center gap-2 px-4 pt-5 md:px-5">
    <InputGroup class="h-9 min-w-0 flex-1">
      <InputGroupAddon><Icon name="search" size={15} /></InputGroupAddon>
      <InputGroupInput bind:value={query} type="search" placeholder="Search lists" aria-label="Search lists" autocomplete="off" data-page-search />
    </InputGroup>
    <Button size="md" variant="primary" class="ps-3" onclick={() => (creating = kinds[0][0])}><Icon name="plus" size={14} />New list</Button>
  </div>
  {#if data && !shown.length}
    <div class="flex flex-1 items-center justify-center p-6">
      <Empty art="search" variant="filtered">
        No list name or description has "{query.trim()}" in it.
        {#snippet action()}<Button view size="sm" onclick={() => (query = "")}>Clear search</Button>{/snippet}
      </Empty>
    </div>
  {:else}
    <ul class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] pointer-coarse:grid-cols-[repeat(auto-fill,minmax(min(100%,23rem),1fr))] gap-3 px-4 pt-4 pb-16 md:px-5" aria-busy={!data} onpointerover={aim}>
      {#each shown as l (l.id)}
        <ListCard list={l} {store} title={[l.description, twins.has(l.name) && createdOn(l.created)].filter(Boolean).join(", ")} onadd={() => addTo(l)} onedit={() => (dialog = { list: l })} ondelete={() => remove(l)} />
      {/each}
    </ul>
  {/if}
{/if}
