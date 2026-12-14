<script>
import { Button, Drawer, Empty, Icon } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { actorDetail, actorName } from "../history/history.js";
import { ruleSentence } from "./rules.js";

let { open = $bindable(false), siteKey, lists = [], onrestored } = $props();

let list = $state(null);
let current = $state(0);
let picked = $state(null);
let error = $state("");
let restoring = $state(false);

const changeText = (c) => {
  const n =
    (c?.added?.length ?? 0) +
    (c?.removed?.length ?? 0) +
    (c?.changed?.length ?? 0);
  if (!n) return c?.moved ? "Reordered the rules" : "No rule changes";
  if (n > 1) return `Changed ${n} rules`;
  if (c.added.length) return `Added ${c.added[0]}`;
  if (c.removed.length) return `Removed ${c.removed[0]}`;
  return `Changed ${c.changed[0].name}`;
};

async function loadList() {
  const res = await api("GET", `/keys/${siteKey}/rules/revisions`);
  if (!Array.isArray(res?.revisions)) {
    error = res?.error || "Couldn't load the revisions";
    list = [];
    return;
  }
  error = "";
  current = res.current;
  list = res.revisions;
}

async function pick(n) {
  picked = { n, loading: true };
  const res = await api("GET", `/keys/${siteKey}/rules/revisions/${n}`);
  if (!Array.isArray(res?.rules)) {
    toast(res?.error || "Couldn't load that revision", "error");
    picked = null;
    return;
  }
  picked = res;
}

async function restore() {
  const n = picked.n;
  const ok = await confirm({
    title: `Restore revision ${n}?`,
    message:
      "The live rules go back to this revision. Cap saves it as a new revision, so you can undo it the same way.",
    confirmText: `Restore revision ${n}`,
  });
  if (!ok) return;
  restoring = true;
  const res = await api(
    "POST",
    `/keys/${siteKey}/rules/revisions/${n}/restore`,
  );
  restoring = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't restore that revision", "error");
    return;
  }
  toast(`Restored revision ${n} as revision ${res.revision}`);
  picked = null;
  await loadList();
  onrestored?.();
}

$effect(() => {
  if (!open) return;
  picked = null;
  list = null;
  loadList();
});

const diff = $derived(picked?.diff);
const pending = $derived(
  diff ? diff.added.length + diff.removed.length + diff.changed.length : 0,
);
const named = (names) =>
  (picked?.rules ?? []).filter((r) => names.includes(r.name));
const liveNamed = (names) =>
  (picked?.live ?? []).filter((r) => names.includes(r.name));
</script>

<Drawer
  bind:open
  title={picked ? `Revision ${picked.n}` : "Rule history"}
  description={picked?.at
    ? `${actorName(picked.by)}, ${fullFmt.format(new Date(picked.at))}`
    : "Every save of the rules, newest first."}
>
  {#if picked}
    <div class="flex flex-col gap-5">
      <div class="flex items-center justify-between gap-3">
        <Button size="sm" variant="ghost" class="-ms-2 pl-1.5" onclick={() => (picked = null)}>
          <Icon name="left" size={14} />
          All revisions
        </Button>
        {#if !picked.loading && picked.n !== current && pending}
          <Button size="sm" variant="primary" disabled={restoring} aria-busy={restoring} onclick={restore}>
            {restoring ? "Restoring" : "Restore this revision"}
          </Button>
        {/if}
      </div>
      {#if picked.loading}
        <p class="text-sm text-muted-foreground" role="status">Loading revision</p>
      {:else}
        {#if picked.n === current}
          <p class="text-sm text-muted-foreground">These are the live rules.</p>
        {:else if !pending}
          <p class="text-sm text-muted-foreground">The live rules match this revision.</p>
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
            </ul>
          </section>
        {/if}
        <section class="flex flex-col gap-2">
          <h3 class="text-sm font-medium">Rules in this revision</h3>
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
            <p class="text-sm text-muted-foreground">This revision had no rules.</p>
          {/if}
        </section>
      {/if}
    </div>
  {:else if list === null}
    <p class="text-sm text-muted-foreground" role="status">Loading revisions</p>
  {:else if error}
    <p class="text-sm text-destructive" role="alert">{error}</p>
  {:else if !list.length}
    <Empty art="history" title="No saved versions yet">Save the rules once and you can compare and restore versions here.</Empty>
  {:else}
    <ol class="-mx-2 flex flex-col">
      {#each list as rev (rev.n)}
        <li>
          <button
            type="button"
            class="trail flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted/60"
            onclick={() => pick(rev.n)}
          >
            <span class="flex items-baseline gap-2 text-sm">
              <span class="font-medium tabular-nums">Revision {rev.n}</span>
              {#if rev.n === current}<span class="text-xs text-muted-foreground">Live</span>{/if}
              <span class="ms-auto text-xs text-muted-foreground tabular-nums" title={fullFmt.format(new Date(rev.at))}>{ago(rev.at)}</span>
            </span>
            <span class="text-xs text-muted-foreground">
              {rev.by ? actorName(rev.by) : "Rules from before history started"}{#if actorDetail(rev.by)}, {actorDetail(rev.by)}{/if}. {rev.by ? changeText(rev.changes) : `${rev.count} rules`}
            </span>
          </button>
        </li>
      {/each}
    </ol>
  {/if}
</Drawer>
