<script>
import {
  Button,
  Drawer,
  Empty,
  Icon,
  Input,
  LoadError,
  Select,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { projectOf } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { actorDetail, actorName } from "../history/history.js";
import { dropHistory, readHistory } from "./history-ahead.js";
import { ruleSentence } from "./rules.js";

let {
  open = $bindable(false),
  siteKey,
  scopes = ["key", "project"],
  lists = [],
  onrestored,
} = $props();

let list = $state(null);
let live = $state({});
let picked = $state(null);
let error = $state("");
let restoring = $state(false);
let opening = $state(null);
const requests = new Map();
const keys = $derived(projectOf(siteKey)?.keys.length ?? 1);

let query = $state("");
let kind = $state("");
let actor = $state("");
let scope = $state("");

const KINDS = { added: "Added", changed: "Changed", removed: "Removed" };
const namesOf = (c, id) =>
  (c?.[id] ?? []).map((x) => (typeof x === "string" ? x : x.name));
const whose = (rev) =>
  rev.scope === "project" ? "Account rules" : "Key rules";

const titleOf = (rev) => {
  if (!rev.by) return ["", `${whose(rev)} when history began`];
  const used = Object.keys(KINDS).filter(
    (id) => namesOf(rev.changes, id).length,
  );
  if (!used.length)
    return ["", rev.changes?.moved ? "Reordered the rules" : "No rule changes"];
  const names = used.flatMap((id) => namesOf(rev.changes, id));
  const verb = used.length > 1 ? "Changed" : KINDS[used[0]];
  return [verb, names.length > 1 ? `${names.length} rules` : names[0]];
};

const matches = (rev) => {
  if (scope && rev.scope !== scope) return false;
  if (actor && (!rev.by || actorName(rev.by) !== actor)) return false;
  if (kind && !(rev.by && namesOf(rev.changes, kind).length)) return false;
  const text = [
    ...titleOf(rev),
    ...(rev.by
      ? Object.keys(KINDS).flatMap((id) => namesOf(rev.changes, id))
      : []),
    rev.by && actorName(rev.by),
    actorDetail(rev.by),
  ]
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};
const shown = $derived((list ?? []).filter(matches));
const filtering = $derived(!!(query.trim() || kind || actor || scope));
const actors = $derived([
  ...new Set((list ?? []).flatMap((r) => (r.by ? [actorName(r.by)] : []))),
]);
const scoped = $derived(new Set((list ?? []).map((r) => r.scope)).size > 1);
const clear = () => {
  query = kind = actor = scope = "";
};

async function loadList() {
  requests.clear();
  const found = await readHistory(siteKey, scopes);
  if (!found.every((res) => Array.isArray(res?.revisions))) {
    error =
      found.find((res) => res?.error)?.error ?? "Couldn't load the history";
    list = [];
    return;
  }
  error = "";
  live = Object.fromEntries(found.map((res) => [res.scope, res.current]));
  list = found
    .flatMap((res) => res.revisions)
    .toSorted((a, b) => b.at - a.at || b.n - a.n);
}

const warm = ({ scope, n }) => {
  const id = `${scope}/${n}`;
  if (!requests.has(id))
    requests.set(
      id,
      api("GET", `/keys/${siteKey}/rules/revisions/${n}?scope=${scope}`),
    );
  return requests.get(id);
};

async function pick(rev) {
  const { n, scope } = rev;
  const id = `${scope}/${n}`;
  opening = id;
  picked = rev;
  const res = await warm(rev);
  if (opening !== id) return;
  opening = null;
  if (!Array.isArray(res?.rules)) {
    requests.delete(id);
    picked = null;
    toast(res?.error || "Couldn't load those rules", "error");
    return;
  }
  picked = { ...rev, ...res };
}

async function restore() {
  const { n, scope } = picked;
  const ok = await confirm({
    title: "Restore these rules?",
    message: `${
      scope === "key"
        ? "This key's own rules go back to how they were. Account rules stay as they are."
        : keys > 1
          ? `The account rules of all ${keys} keys in this project go back to how they were.`
          : "The account rules go back to how they were. Your other rules stay as they are."
    } You can undo this from the history.`,
    confirmText: "Restore rules",
  });
  if (!ok) return;
  restoring = true;
  const res = await api(
    "POST",
    `/keys/${siteKey}/rules/revisions/${n}/restore?scope=${scope}`,
  );
  restoring = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't restore those rules", "error");
    return;
  }
  toast("Rules restored");
  dropHistory();
  picked = null;
  await loadList();
  onrestored?.();
}

$effect(() => {
  if (!open) return;
  picked = null;
  opening = null;
  clear();
  loadList();
});

const diff = $derived(picked?.diff);
const pending = $derived(
  diff
    ? diff.moved ||
        diff.added.length + diff.removed.length + diff.changed.length > 0
    : false,
);
const named = (names) =>
  (picked?.rules ?? []).filter((r) => names.includes(r.name));
const liveNamed = (names) =>
  (picked?.live ?? []).filter((r) => names.includes(r.name));
</script>

<Drawer bind:open title={picked ? titleOf(picked).filter(Boolean).join(" ") : "Rule history"}>
  {#if picked}
    <div class="flex flex-col gap-5">
      <div class="flex items-center justify-between gap-3">
        <Button size="sm" variant="ghost" class="-ms-2 pl-1.5" onclick={() => {
            picked = null;
            opening = null;
          }}>
          <Icon name="left" size={14} />
          All changes
        </Button>
        {#if picked.n !== live[picked.scope] && pending}
          <Button size="sm" variant="primary" loading={restoring} onclick={restore}>
            {picked.scope === "project" && keys > 1 ? `Restore for all ${keys} keys` : "Restore these rules"}
          </Button>
        {/if}
      </div>
      <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm [overflow-wrap:anywhere]">
        <dt class="text-muted-foreground">Saved</dt>
        <dd class="tabular-nums">{fullFmt.format(new Date(picked.at))}</dd>
        {#if picked.by}
          <dt class="text-muted-foreground">By</dt>
          <dd>{actorName(picked.by)}</dd>
          {#if picked.by.via}
            <dt class="text-muted-foreground">With</dt>
            <dd>{picked.by.via}</dd>
          {/if}
          {#if picked.by.device}
            <dt class="text-muted-foreground">Device</dt>
            <dd>{picked.by.device}</dd>
          {/if}
        {/if}
        {#if picked.scope === "project" && keys > 1}
          <dt class="text-muted-foreground">Applies to</dt>
          <dd>All {keys} keys in this project</dd>
        {/if}
        {#if picked.by}
          {#each Object.entries(KINDS) as [id, label] (id)}
            {#if picked.changes?.[id]?.length}
              <dt class="text-muted-foreground">{label}</dt>
              <dd class="flex flex-col gap-1">
                {#each picked.changes[id] as c, i (i)}
                  <span>{c.name ?? c}{#if c.fields?.length}<span class="text-muted-foreground"> ({c.fields.join(", ")})</span>{/if}</span>
                {/each}
              </dd>
            {/if}
          {/each}
        {/if}
      </dl>
        {#if !picked.rules}
        {:else if picked.n === live[picked.scope]}
          <p class="text-sm text-muted-foreground">These rules are in use now.</p>
        {:else if !pending}
          <p class="text-sm text-muted-foreground">These are the same as the rules in use now.</p>
        {:else}
          <section class="flex flex-col gap-2">
            <h3 class="text-sm font-medium">What restoring changes</h3>
            <ul class="flex flex-col gap-1.5 text-sm">
              {#each named(diff.removed) as r (r.id)}
                <li class="flex gap-2"><span class="w-20 shrink-0 text-success-ink">Brings back</span><span class="min-w-0 [overflow-wrap:anywhere]"><span class="font-medium">{r.name}</span><span class="block text-xs text-muted-foreground">{ruleSentence(r, lists)}</span></span></li>
              {/each}
              {#each liveNamed(diff.added) as r (r.id)}
                <li class="flex gap-2"><span class="w-20 shrink-0 text-destructive">Removes</span><span class="min-w-0 [overflow-wrap:anywhere]"><span class="font-medium">{r.name}</span><span class="block text-xs text-muted-foreground">{ruleSentence(r, lists)}</span></span></li>
              {/each}
              {#each diff.changed as c (c.name)}
                {@const was = picked.live.find((r) => r.name === c.name)}
                {@const then = picked.rules.find((r) => r.name === c.name)}
                <li class="flex gap-2">
                  <span class="w-20 shrink-0 text-warning-ink">Changes</span>
                  <span class="min-w-0 [overflow-wrap:anywhere]">
                    <span class="font-medium">{c.name}</span>
                    {#if c.fields?.includes("on or off")}
                      <span class="block text-xs text-muted-foreground">Turns it {then?.enabled === false ? "off" : "on"}</span>
                    {/if}
                    {#if was && then && ruleSentence(was, lists) !== ruleSentence(then, lists)}
                      <span class="block text-xs text-muted-foreground"><del>{ruleSentence(was, lists)}</del></span>
                      <span class="block text-xs"><ins class="no-underline">{ruleSentence(then, lists)}</ins></span>
                    {/if}
                  </span>
                </li>
              {/each}
              {#if diff.moved}<li>Puts the rules back in this order</li>{/if}
            </ul>
          </section>
        {/if}
        {#if picked.rules}
        <section class="flex flex-col gap-2">
          <h3 class="text-sm font-medium">Rules after this change</h3>
          {#if picked.rules.length}
            <ol class="flex flex-col divide-y divide-border rounded-lg border border-border">
              {#each picked.rules as r (r.id)}
                <li class="flex flex-col gap-0.5 px-3 py-2 text-sm">
                  <span class="font-medium {r.enabled === false ? 'text-muted-foreground' : ''}">{r.name}{#if r.enabled === false}<span class="font-normal">, off</span>{/if}</span>
                  <span class="text-xs text-muted-foreground [overflow-wrap:anywhere]">{ruleSentence(r, lists)}</span>
                </li>
              {/each}
            </ol>
          {:else}
            <p class="text-sm text-muted-foreground">There were no rules.</p>
          {/if}
        </section>
        {/if}
    </div>
  {:else if error}
    <LoadError class="py-0" message={error} onretry={loadList} />
  {:else if list?.length === 0}
    <Empty art="history" title="No saved versions yet">Save the rules once and you can compare and restore versions here.</Empty>
  {:else}
    {#if list?.length > 1}
      <div class="mb-4 flex flex-col gap-2" role="group" aria-label="Filter history">
        <Input type="search" icon="search" placeholder="Search history" aria-label="Search history" autocomplete="off" bind:value={query} />
        <div class="grid auto-cols-fr grid-flow-col gap-2">
          <Select size="sm" class="w-full" aria-label="Kind of change" options={[["", "Any change"], ...Object.entries(KINDS)]} bind:value={kind} />
          {#if scoped}
            <Select size="sm" class="w-full" aria-label="Which rules" options={[["", "All rules"], ["key", "Key rules"], ["project", "Account rules"]]} bind:value={scope} />
          {/if}
          {#if actors.length > 1}
            <Select size="sm" class="w-full" aria-label="Changed by" options={[["", "Anyone"], ...actors.map((a) => [a, a])]} bind:value={actor} />
          {/if}
        </div>
      </div>
    {/if}
    {#if list && !shown.length}
      <Empty art="search" variant="filtered">
        {#snippet action()}<Button view size="sm" onclick={clear}>Clear filters</Button>{/snippet}
      </Empty>
    {/if}
    <ol class="flex flex-col">
      {#each shown as rev, i (`${rev.scope}/${rev.n}`)}
        {@const [verb, what] = titleOf(rev)}
        {@const last = i === shown.length - 1}
        <li class="relative ps-5 {last ? 'pb-14' : ''}">
          <span aria-hidden="true" class="absolute start-[3px] top-[19px] size-[7px] rounded-full {rev === list[0] ? 'bg-foreground' : 'bg-faint-foreground'}"></span>
          <span aria-hidden="true" class="absolute start-[6px] top-[31px] w-px {last ? 'bottom-0 bg-linear-to-b from-input to-transparent' : '-bottom-[14px] bg-input'}"></span>
          <button
            type="button"
            class="trail touch flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted/60"
            onpointerenter={() => warm(rev)}
            onfocus={() => warm(rev)}
            onclick={() => pick(rev)}
          >
            <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{#if verb}<span class="text-muted-foreground">{verb}</span>{" "}{/if}<span class="font-medium">{what}</span></span>
            {#if rev === list[0]}<Tag class="shrink-0">Current</Tag>{/if}
            <span class="shrink-0 text-xs text-muted-foreground tabular-nums" title={fullFmt.format(new Date(rev.at))}>{ago(rev.at)}</span>
          </button>
        </li>
      {/each}
    </ol>
  {/if}
</Drawer>
