<script>
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import {
  Button,
  Checkbox,
  Empty,
  PageHeader,
  RangePicker,
  ScoreRing,
  Select,
  toast,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import AccountListDialog from "./AccountListDialog.svelte";
import { applyBlocks, openBlock } from "./blocking.svelte.js";
import { clusterName, clusterTargets, linkText } from "./clusters.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import { RANGES } from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import Section from "./Section.svelte";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv } from "./selection.js";

const PAGE = 50;
const SORTS = [
  ["risk", "Riskiest first"],
  ["size", "Largest first"],
  ["recent", "Newest first"],
];
const nf = new Intl.NumberFormat();
const sk = app.key.siteKey;

let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let sort = $state("risk");
let page = $state(1);
let data = $state(null);
let error = $state(null);
let loading = $state(false);
let busy = $state(false);
let adding = $state(null);
let request = 0;
const selected = new SvelteSet();

const load = async () => {
  const current = ++request;
  loading = true;
  const r = await api(
    "GET",
    `/keys/${sk}/clusters${qs({ range, sort, limit: PAGE, offset: (page - 1) * PAGE })}`,
  );
  if (current !== request) return;
  loading = false;
  if (r?.rows) {
    data = r;
    error = null;
  } else error = r?.error ?? "Couldn't load clusters";
};

$effect(() => {
  range;
  sort;
  page;
  untrack(() => {
    selected.clear();
    load();
  });
});

const rows = $derived(data?.rows ?? []);
const allPicked = $derived(
  rows.length > 0 && rows.every((c) => selected.has(c.id)),
);
const pickedName = $derived(
  `${nf.format(selected.size)} ${selected.size === 1 ? "cluster" : "clusters"}`,
);

const members = async () => {
  busy = true;
  const found = await Promise.all(
    [...selected].map((id) =>
      api(
        "GET",
        `/keys/${sk}/clusters/${encodeURIComponent(id)}${qs({ range })}`,
      ),
    ),
  );
  busy = false;
  const ok = found.filter((c) => c?.id);
  if (ok.length < found.length)
    toast.error("Couldn't load every selected cluster, try again");
  return ok.length < found.length ? [] : ok;
};

const targetsOf = (clusters) => [
  ...new Map(
    clusters.flatMap(clusterTargets).map((t) => [`${t.kind}:${t.value}`, t]),
  ).values(),
];

const done = () => {
  selected.clear();
  load();
};

const blockPicked = async (action) => {
  const clusters = await members();
  if (!clusters.length) return;
  const targets = targetsOf(clusters);
  const users = targets.filter((t) => t.kind === "user").length;
  openBlock({
    siteKey: sk,
    action,
    targets,
    name: pickedName,
    summary: `This covers ${nf.format(users)} ${users === 1 ? "user" : "users"} and ${nf.format(targets.length - users)} devices and IPs.`,
    onapplied: done,
  });
};

const unblockPicked = async () => {
  const clusters = await members();
  if (!clusters.length) return;
  busy = true;
  await applyBlocks(
    sk,
    { action: "unblock", targets: targetsOf(clusters) },
    { onapplied: done },
  );
  busy = false;
};

const addPicked = async () => {
  const clusters = await members();
  if (!clusters.length) return;
  adding = [
    ...new Set(clusters.flatMap((c) => c.nodes.users.map((u) => u.account))),
  ];
};

const exportPicked = async () => {
  const clusters = await members();
  if (!clusters.length) return;
  downloadCsv(
    "cap-clusters-selected.csv",
    ["cluster", "user", "email", "takeover", "abuse", "bot", "events"],
    clusters.flatMap((c) =>
      c.nodes.users.map((u) => [
        c.id,
        u.account,
        u.label ?? "",
        u.scores?.ato,
        u.scores?.abuse,
        u.scores?.bot,
        u.events,
      ]),
    ),
  );
};

const long = $derived(RANGES.find((r) => r.id === range)?.long);
const pages = $derived(Math.max(1, Math.ceil((data?.total ?? 0) / PAGE)));
const varies = (pick) => new Set(rows.map(pick)).size > 1;
const cols = $derived({
  risky: varies((c) => c.risky),
  fresh: varies((c) => Math.round((c.fresh / c.size) * 100)),
  burst: varies((c) => (c.burst >= 3 ? c.burst : 0)),
  formed: varies((c) => (c.formed ? ago(c.formed) : "")),
  size: varies((c) => c.size),
  risk: varies((c) => c.score),
});
const stats = $derived.by(() => {
  if (!data) return [];
  const s = data.skipped;
  const left = (s?.devices ?? 0) + (s?.ips ?? 0);
  return [
    { label: "Clusters", value: data.total },
    { label: "Accounts", value: data.accounts },
    {
      label: "Likely rings",
      value: data.rings ?? 0,
      tone: "text-destructive",
    },
    ...(left
      ? [
          {
            label: "Links excluded",
            value: left,
            title: `${nf.format(s.devices ?? 0)} devices and ${nf.format(s.ips ?? 0)} IPs that too many accounts share, like kiosks and carrier networks`,
          },
        ]
      : []),
  ];
});
const head = "w-16 shrink-0 text-end text-xs text-muted-foreground";
const cell = "w-16 shrink-0 text-end text-[13px] tabular-nums";
</script>

<PageHeader title="Clusters">
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => { range = r; page = 1; }} />
  {/snippet}
</PageHeader>

{#if adding}
  <AccountListDialog
    kind="account"
    values={adding}
    name="{nf.format(adding.length)} {adding.length === 1 ? 'user' : 'users'}"
    onclose={() => (adding = null)}
    onadded={done}
  />
{/if}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 md:px-6 {selected.size ? 'pb-28' : 'pb-16'}">
  {#if error}
    <Empty art="offline" title="Couldn't load clusters">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else if data && !data.rows.length}
    <Empty art="people" title="No linked accounts in {long}">
      Accounts that share a device, an IP or an email alias show up here.
      {#snippet action()}
        {#if range !== "90d"}<Button size="sm" onclick={() => (range = "90d")}>Show the past 90 days</Button>{/if}
      {/snippet}
    </Empty>
  {:else if !data}
    <div class="flex flex-col gap-2" aria-busy="true">
      <div class="h-16 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"></div>
      {#each Array(6) as _, i (i)}
        <span class="block h-11 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style:opacity={1 - i * 0.12}></span>
      {/each}
    </div>
  {:else}
    <StatStrip items={stats} />

    <Section title="All clusters">
      {#snippet aside()}
        <Select size="sm" aria-label="Sort by" bind:value={sort} options={SORTS} onchange={() => (page = 1)} />
      {/snippet}
      <div class="@container min-w-0 {loading ? 'pointer-events-none opacity-60' : ''}" aria-busy={loading}>
      <div class="flex min-h-8 items-center gap-3 border-b border-border pb-1.5">
        <Checkbox label="Select every cluster on this page" disabled={loading} checked={allPicked} indeterminate={selected.size > 0 && !allPicked} onchange={(on) => { for (const c of rows) on ? selected.add(c.id) : selected.delete(c.id); }} />
        <span class="me-auto text-xs text-muted-foreground">Cluster</span>
        {#if cols.size}<span class="{head} @max-[400px]:hidden">Accounts</span>{/if}
        {#if cols.risky}<span class="{head} @max-[520px]:hidden">Risky</span>{/if}
        {#if cols.fresh}<span class="{head} @max-[620px]:hidden" title="Accounts that are new in this range">New</span>{/if}
        {#if cols.burst}<span class="{head} w-24 @max-[720px]:hidden" title="Most signups within one hour">Signup burst</span>{/if}
        {#if cols.formed}<span class="{head} @max-[860px]:hidden">First seen</span>{/if}
        {#if cols.risk}<span class="w-8 shrink-0 text-end text-xs text-muted-foreground">Risk</span>{/if}
      </div>
      <EntityList size={rows.length} class="[&>li>span.flex>.truncate]:whitespace-normal [&>li>span.flex>.truncate]:[overflow-wrap:anywhere] [&>li]:py-2.5 [&>li>span>a]:min-h-6 [&>li>span>a]:leading-5">
        {#each rows as c (c.id)}
          {@const name = clusterName(c)}
          <EntityRow href={pageHref(`/keys/${sk}/clusters/${c.id}`)} primary={name} title={name}>
            {#snippet lead()}
              <Checkbox label="Select {name}" disabled={loading} checked={selected.has(c.id)} onchange={(on) => (on ? selected.add(c.id) : selected.delete(c.id))} />
              <span class="grid size-6 shrink-0 place-items-center rounded-md bg-foreground/8 text-muted-foreground @max-[520px]:hidden" aria-hidden="true"><Icon name="affiliate" size={13} /></span>
            {/snippet}
            {#snippet sub()}{#if c.ring}<span class="text-destructive">Likely ring</span>{", "}{/if}<span title={linkText(c.links)}>{c.ring ? linkText(c.links).replace(/^./, (letter) => letter.toLowerCase()) : linkText(c.links)}</span>{#if c.infra}{", "}<span class="text-warning-ink">{nf.format(c.infra)} datacenter or proxy {c.infra === 1 ? "IP" : "IPs"}</span>{/if}{/snippet}
            {#snippet end()}
              {#if cols.size}<span class="{cell} @max-[400px]:hidden">{nf.format(c.size)}</span>{/if}
              {#if cols.risky}<span class="{cell} @max-[520px]:hidden {c.risky ? 'text-destructive' : 'text-faint-foreground'}">{nf.format(c.risky)}</span>{/if}
              {#if cols.fresh}<span class="{cell} @max-[620px]:hidden" title="{Math.round((c.fresh / c.size) * 100)}% of {nf.format(c.size)}">{nf.format(c.fresh)}</span>{/if}
              {#if cols.burst}<span class="{cell} w-24 @max-[720px]:hidden {c.burst >= 3 ? '' : 'text-faint-foreground'}">{c.burst >= 3 ? `${nf.format(c.burst)} in 1 hour` : "None"}</span>{/if}
              {#if cols.formed}<span class="{cell} text-muted-foreground @max-[860px]:hidden" title={c.formed ? new Date(c.formed).toLocaleString() : undefined}>{c.formed ? ago(c.formed) : ""}</span>{/if}
              {#if cols.risk}<span class="flex w-8 shrink-0 justify-end"><ScoreRing value={c.score} label="Risk" size="xs" /></span>{/if}
            {/snippet}
          </EntityRow>
        {/each}
      </EntityList>

      {#if data.total > PAGE}
        <div class="flex items-center gap-3 border-t border-border pt-3 text-sm">
          <span class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)}</span>
          {#if pages > 1}
          <Pagination class="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious disabled={page <= 1 || loading} onclick={() => (page -= 1)} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext disabled={page >= pages || loading} onclick={() => (page += 1)} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          {/if}
        </div>
      {/if}
      </div>
    </Section>
  {/if}
</div>

{#if selected.size}
  <SelectionBar
    label="{pickedName} selected"
    {busy}
    onblock={() => blockPicked("block")}
    onchallenge={() => blockPicked("challenge")}
    onunblock={unblockPicked}
    onadd={addPicked}
    onexport={exportPicked}
    onclear={() => selected.clear()}
  />
{/if}
