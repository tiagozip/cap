<script>
import { Button } from "../../components/cap/index.js";
import { api, qs } from "../../lib/api.js";
import { compact } from "../../lib/format.js";
import InsightCard from "./InsightCard.svelte";
import { topScore } from "./profile.js";

let { siteKey, range } = $props();
let users = $state(null);
let total = $state(0);
let error = $state(null);
let retries = $state(0);

$effect(() => {
  const params = { range, sort: "risk", limit: 100 };
  const key = siteKey;
  retries;
  let cancelled = false;
  users = null;
  error = null;
  (async () => {
    const rows = [];
    let count = 0;
    for (let page = 1; page <= 10; page++) {
      const res = await api(
        "GET",
        `/keys/${key}/entities/user${qs({ ...params, page })}`,
      );
      if (cancelled) return;
      if (!Array.isArray(res?.rows)) {
        error = res?.error ?? "The server didn't answer";
        return;
      }
      count = res.total ?? count;
      rows.push(...res.rows);
      if (res.rows.length < 100 || (count && rows.length >= count)) break;
    }
    total = Math.max(count, rows.length);
    users = rows;
  })();
  return () => {
    cancelled = true;
  };
});

const bands = $derived.by(() => {
  const groups = [
    { label: "High", span: "70 to 100", color: "bg-destructive" },
    { label: "Elevated", span: "40 to 69", color: "bg-warning" },
    { label: "Low", span: "0 to 39", color: "bg-faint-foreground" },
    { label: "Not scored", span: "", color: "bg-border" },
    { label: "Not loaded", span: "", color: "bg-muted" },
  ].map((b) => ({ ...b, n: 0, failed: 0 }));
  for (const u of users ?? []) {
    const [, score] = topScore(u.scores);
    const b = groups[score == null ? 3 : score >= 70 ? 0 : score >= 40 ? 1 : 2];
    b.n++;
    b.failed += u.failed ?? 0;
  }
  groups[4].n = Math.max(0, total - (users?.length ?? 0));
  groups[4].failed = null;
  return groups.filter((b) => b.n);
});
</script>

<InsightCard title="User risk distribution">
  {#snippet aside()}
    {#if users}<span class="text-xs text-muted-foreground tabular-nums">{users.length < total ? `Top ${users.length.toLocaleString()} of ${total.toLocaleString()} by risk` : `${total.toLocaleString()} ${total === 1 ? 'user' : 'users'}`}</span>{/if}
  {/snippet}
  {#if error}
    <div role="status" class="flex items-center justify-between gap-3 text-sm text-muted-foreground"><span class="min-w-0 flex-1 text-pretty">Couldn't load the risk distribution. {error.replace(/\.+$/, "")}.</span><Button size="sm" variant="secondary" onclick={() => retries++}>Try again</Button></div>
  {:else if !users}
    <div class="h-32 animate-pulse rounded-md bg-muted motion-reduce:animate-none" aria-label="Loading user scores" aria-busy="true"></div>
  {:else if !users.length}
    <p class="text-sm text-muted-foreground">No users in this period. Choose a longer range to see their scores.</p>
  {:else}
    <div class="flex h-2 gap-px overflow-hidden rounded-sm" aria-hidden="true">
      {#each bands.filter((b) => b.n) as b (b.label)}<span class={b.color} style:flex-grow={b.n}></span>{/each}
    </div>
    <table class="w-full text-[13px] tabular-nums">
      <caption class="sr-only">Users grouped by risk score</caption>
      <thead class="text-xs text-muted-foreground"><tr><th class="pb-2 text-start font-normal" scope="col">Risk score</th><th class="pb-2 text-end font-normal" scope="col">Users</th><th class="pb-2 text-end font-normal" scope="col">Share</th><th class="pb-2 text-end font-normal" scope="col">Failed attempts</th></tr></thead>
      <tbody>
        {#each bands as b (b.label)}
          <tr class="border-t border-border/60"><th scope="row" class="py-2 text-start font-normal"><span class="inline-flex flex-wrap items-center gap-x-2"><span class="size-2 shrink-0 rounded-[2px] {b.color}" aria-hidden="true"></span><span>{b.label}</span><span class="text-xs text-muted-foreground">{b.span}</span></span></th><td class="text-end">{compact(b.n)}</td><td class="text-end text-muted-foreground">{total > 0 ? (b.n && b.n / total < 0.01 ? '<1' : Math.round(100 * b.n / total)) + '%' : 'Unknown'}</td><td class="text-end {b.failed == null ? 'text-muted-foreground' : ''}">{b.failed == null ? "Unknown" : compact(b.failed)}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</InsightCard>
