<script>
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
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
import {
  Badge,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "../../components/ui/index.js";
import { wantLabels } from "../../lib/account-labels.svelte.js";
import { qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import { PEOPLE_KINDS } from "../keyTabs.js";
import PageTabs from "../PageTabs.svelte";
import AccountListDialog from "./AccountListDialog.svelte";
import Avatar from "./Avatar.svelte";
import { ask, forgetAnswers, recall, warm } from "./answers.js";
import { applyBlocks, blockSummary, openBlock } from "./blocking.svelte.js";
import ClusterGlyph from "./ClusterGlyph.svelte";
import { clusterName, clusterTargets, targetSummary } from "./clusters.js";
import { pointer } from "./directory.js";
import { RANGES, userName } from "./profile.js";
import { rangeIn, rangeLong, setAccountRange } from "./range.svelte.js";
import SelectionBar from "./SelectionBar.svelte";
import { downloadCsv, pooled } from "./selection.js";

const PAGE = 50;
const SORTS = [
  ["risk", "Riskiest first"],
  ["size", "Largest first"],
  ["recent", "Newest first"],
];
const GHOST = {
  id: "ghost",
  size: 24,
  risky: 0,
  links: { device: 1, ip: 1, email: 1 },
};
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
const details = new SvelteMap();
const asked = new Set();

const show = (r) => {
  data = r;
  error = null;
  wantLabels(
    sk,
    r.rows.flatMap((c) => c.sample?.map((s) => s.account) ?? []),
  );
  const here = new Set(r.rows.map((c) => c.id));
  for (const id of selected) if (!here.has(id)) selected.delete(id);
};

const pathOf = (at, within = range) =>
  `/keys/${sk}/clusters${qs({ range: within, sort, limit: PAGE, offset: (at - 1) * PAGE })}`;

const load = async () => {
  const current = ++request;
  const path = pathOf(page);
  const kept = recall(path);
  if (kept) show(kept);
  loading = true;
  const r = await ask(path);
  if (current !== request) return;
  loading = false;
  if (!r?.rows) {
    error = r?.error ?? "Check your connection, then try again.";
    return;
  }
  if (!r.rows.length && page > 1) {
    page = Math.min(page - 1, Math.max(1, Math.ceil(r.total / PAGE)));
    return;
  }
  details.clear();
  asked.clear();
  show(r);
};

const detailPath = (id) =>
  `/keys/${sk}/clusters/${encodeURIComponent(id)}${qs({ range })}`;

const pick = (list, on) => {
  for (const { id } of list) on ? selected.add(id) : selected.delete(id);
  if (on)
    pooled(
      list.map((c) => c.id),
      need,
    );
};

const { rest, leave } = pointer();
const peekRange = (r) =>
  r && r !== range ? rest(() => warm(pathOf(1, r))) : leave();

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

const members = async (ids = [...selected], quiet = false) => {
  busy = !quiet;
  const found = await pooled(
    ids,
    (id) => details.get(id) ?? ask(detailPath(id)),
  );
  busy = false;
  const ok = found.filter((c) => c?.id);
  if (ok.length < found.length && !quiet)
    toast.error(
      ids.length > 1
        ? "Couldn't load every selected cluster, try again"
        : "Couldn't load this cluster, try again",
    );
  return ok.length < found.length ? [] : ok;
};

const need = async (id) => {
  if (asked.has(id)) return;
  asked.add(id);
  const now = request;
  const r = await ask(detailPath(id));
  if (now !== request) return;
  if (r?.id) details.set(id, r);
  else asked.delete(id);
};

const targetsOf = (clusters) => [
  ...new Map(
    clusters.flatMap(clusterTargets).map((t) => [`${t.kind}:${t.value}`, t]),
  ).values(),
];

const done = () => {
  forgetAnswers();
  selected.clear();
  load();
};

let blocking = $state(null);
const blockOne = async (c) => {
  if (!c.block)
    return openBlock({
      siteKey: sk,
      action: "block",
      gather: async () => {
        const [found] = await members([c.id], true);
        return (
          found && {
            targets: clusterTargets(found),
            summary: targetSummary(found),
          }
        );
      },
      name: `all ${nf.format(c.size)} users`,
      onapplied: load,
    });
  blocking = c.id;
  const [found] = await members([c.id]);
  if (found)
    await applyBlocks(
      sk,
      { action: "unblock", targets: clusterTargets(found) },
      { name: `all ${nf.format(c.size)} users`, onapplied: load },
    );
  blocking = null;
};

const blockPicked = (action) => {
  const ids = [...selected];
  openBlock({
    siteKey: sk,
    action,
    gather: async () => {
      const clusters = await members(ids, true);
      if (!clusters.length) return null;
      const targets = targetsOf(clusters);
      const users = targets.filter((t) => t.kind === "user").length;
      return {
        targets,
        summary: `This covers ${nf.format(users)} ${users === 1 ? "user" : "users"} and ${nf.format(targets.length - users)} devices and IPs.`,
      };
    },
    name: pickedName,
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

const long = $derived(rangeLong(range));
const pages = $derived(Math.max(1, Math.ceil((data?.total ?? 0) / PAGE)));
const excluded = $derived.by(() => {
  const { devices = 0, ips = 0 } = data?.skipped ?? {};
  const parts = [
    devices && `${nf.format(devices)} ${devices === 1 ? "device" : "devices"}`,
    ips && `${nf.format(ips)} ${ips === 1 ? "IP" : "IPs"}`,
  ].filter(Boolean);
  return parts.length
    ? `${parts.join(" and ")} left out because too many users share them, like kiosks and carrier networks.`
    : "";
});
const facts = (c) => [
  ["High risk", nf.format(c.risky), c.risky ? "text-destructive" : ""],
  ["New", nf.format(c.fresh)],
  ["Signups in 1h", nf.format(c.burst ?? 0)],
  [
    "Flagged IPs",
    nf.format(c.infra ?? 0),
    c.infra ? "text-warning-ink" : "",
    "Datacenter or proxy IPs",
  ],
  ["Last active", c.last ? ago(c.last) : "Unknown"],
];
</script>

<PageHeader title="Data">
  {#snippet nav()}<span class="flex self-stretch max-md:hidden"><PageTabs items={PEOPLE_KINDS} label="Data" /></span>{/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} dates onpeek={peekRange} onchange={(r) => { range = r; page = 1; }} />
  {/snippet}
</PageHeader>
<div class="overflow-x-auto border-b border-border px-2 md:hidden"><PageTabs items={PEOPLE_KINDS} label="Data" compact /></div>

{#if adding}
  <AccountListDialog
    kind="account"
    values={adding}
    name="{nf.format(adding.length)} {adding.length === 1 ? 'user' : 'users'}"
    onclose={() => (adding = null)}
    onadded={done}
  />
{/if}

<div class="flex w-full flex-col {error || !data?.rows.length ? 'px-4 pt-5 md:px-5' : ''} {selected.size ? 'pb-28' : 'pb-16'}">
  {#if error}
    <Empty art="offline" title="Couldn't load clusters">
      {error}
      {#snippet action()}<Button size="sm" onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else if data && !data.rows.length}
    <div class="-mb-12 flex justify-center pt-12"><div class="-ms-[118px] -me-[76px] opacity-70"><ClusterGlyph ghost cluster={GHOST} /></div></div>
    <Empty title="No linked users in {long}">
      Users who share a device, an IP or an email alias show up here.
      {#snippet action()}
        {#if range !== "all"}<Button size="sm" onclick={() => (range = "all")}>Show all time</Button>{/if}
      {/snippet}
    </Empty>
  {:else}
    {#if data}
      <div class="@container min-w-0 {loading ? 'pointer-events-none' : ''}" aria-busy={loading}>
      <div class="flex items-center gap-3 border-b border-border bg-muted px-4 py-2 text-[13px] md:-mt-11 md:px-5 md:pt-13">
        <Checkbox label="Select every cluster on this page" checked={allPicked} indeterminate={selected.size > 0 && !allPicked} onchange={(on) => pick(rows, on)} />
        <p class="me-auto min-w-0 tabular-nums">{nf.format(data.total)} {data.total === 1 ? "cluster" : "clusters"}, {nf.format(data.accounts)} users</p>
        <Select size="sm" aria-label="Sort by" bind:value={sort} options={SORTS} onchange={() => (page = 1)} />
      </div>
      <ul class="flex min-w-0 flex-col divide-y divide-border/60 border-b border-border/60">
        {#each rows as c (c.id)}
          {@const name = clusterName(c)}
          <li onpointerenter={() => rest(() => need(c.id))} onpointerleave={leave} class="group/cluster relative flex min-w-0 items-start gap-3 trail px-4 py-5 md:px-5 {selected.has(c.id) ? 'bg-brand/5 [@media(hover:hover)]:hover:bg-brand/8' : '[@media(hover:hover)]:hover:bg-foreground/[0.025]'}">
            <span class="relative z-1 flex h-7 items-center"><Checkbox label="Select {name}" checked={selected.has(c.id)} onchange={(on) => pick([c], on)} /></span>
            <div class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-8 gap-y-4 @min-[880px]:grid-cols-[minmax(0,1fr)_auto_auto]">
              <div class="flex min-w-0 flex-col self-start">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                {#if c.sample?.length > 1}
                  <span class="z-1 flex w-fit items-center ps-1">
                    {#each c.sample as s (s.account)}
                      {@const who = userName(s.label, s.account)}
                      <a href={pageHref(`/keys/${sk}/users/${s.account}`)} class="-ms-1 rounded-[9px] bg-background p-0.5 outline-none focus-visible:z-1 focus-visible:ring-2 focus-visible:ring-ring" title={who} aria-label={who}><Avatar text={s.label} account={s.account} /></a>
                    {/each}
                  </span>
                {/if}
                  <a href={pageHref(`/keys/${sk}/clusters/${c.id}`)} class="max-w-full rounded-sm text-[15px]/6 font-semibold text-pretty wrap-anywhere outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset [@media(hover:hover)]:hover:underline">{#each name.split("@") as part, i (i)}{#if i}<wbr />@{/if}{part}{/each}</a>
                  {#if c.ring}<Badge variant="destructive" size="sm">Likely ring</Badge>{/if}
                </div>
                <dl class="mt-4 grid max-w-2xl grid-cols-[repeat(auto-fit,minmax(4.75rem,1fr))] gap-x-4 gap-y-3">
                  {#each facts(c) as [label, value, tone, title] (label)}
                    <div class="flex flex-col" {title}><dt class="text-xs text-muted-foreground">{label}</dt><dd class="text-sm font-medium tabular-nums {tone ?? ''}">{value}</dd></div>
                  {/each}
                </dl>
              </div>
              <div class="max-w-full @max-[480px]:overflow-hidden @max-[880px]:order-3 @max-[880px]:col-span-full"><div class="@max-[480px]:-ms-[118px]"><ClusterGlyph cluster={c} detail={details.get(c.id)} onneed={() => need(c.id)} onopen={(e, user) => {
                if (e.metaKey || e.ctrlKey) return window.open(pageHref(`/keys/${sk}/clusters/${c.id}`), "_blank");
                go(user ? `/keys/${sk}/users/${user.account}` : `/keys/${sk}/clusters/${c.id}`);
              }} /></div></div>
              <div class="flex items-center gap-5 @max-[880px]:self-start @max-[480px]:flex-col @max-[480px]:gap-3">
                <ScoreRing value={c.score} label="Risk" size="md" />
                <Button needs="accounts" size="sm" class="z-1 min-w-18" disabled={blocking === c.id} onfocus={() => need(c.id)} aria-label="{c.block ? 'Unblock' : 'Block'} all {nf.format(c.size)}, {name}" title={blockSummary(c.block) || undefined} onclick={() => blockOne(c)}>{c.block ? "Unblock" : "Block"} all {nf.format(c.size)}</Button>
              </div>
            </div>
          </li>
        {/each}
      </ul>
      {#if excluded}<p class="px-4 pt-3 text-[13px] text-pretty text-muted-foreground">{excluded}</p>{/if}

      {#if data.total > PAGE}
        <div class="flex items-center gap-3 px-4 pt-3 text-sm md:px-5">
          <span role="status" class="me-auto text-muted-foreground tabular-nums">{nf.format((page - 1) * PAGE + 1)} to {nf.format((page - 1) * PAGE + data.rows.length)} of {nf.format(data.total)}</span>
          <Pagination class="mx-0 w-auto">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious disabled={page <= 1} onpointerenter={() => page > 1 && warm(pathOf(page - 1))} onclick={() => (page -= 1)} />
              </PaginationItem>
              <PaginationItem>
                <PaginationNext disabled={page >= pages} onpointerenter={() => page < pages && warm(pathOf(page + 1))} onclick={() => (page += 1)} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      {/if}
      </div>
    {/if}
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
