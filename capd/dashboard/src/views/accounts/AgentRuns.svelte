<script>
import {
  Button,
  Empty,
  Icon,
  LoadError,
  PageHeader,
  Table,
  toast,
} from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { compact, fullFmt, latency, until } from "../../lib/format.js";
import { nf } from "../../lib/locale.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import AgentTally from "./AgentTally.svelte";
import { CLIS, modelName, providerName, runHref, startedAt } from "./agent.js";
import { ask, recall, warm } from "./answers.js";

const sk = app.key.siteKey;
const path = `/keys/${sk}/review/agent`;
const POLL = 1_500;

let info = $state.raw(recall(path));
let failed = $state("");
let busy = $state(false);
let settings = $state(false);

const ready = $derived(
  !!info &&
    (info.agent.hasKey || info.agent.url || info.agent.provider in CLIS),
);

async function load() {
  const res = await ask(path);
  failed = res?.agent ? "" : res?.error || "Couldn't load the review agent";
  if (res?.agent) info = res;
}
$effect(() => {
  load();
});
$effect(() => {
  if (!info?.running) return;
  const timer = setInterval(() => document.hidden || load(), POLL);
  return () => clearInterval(timer);
});

const loadSettings = () => import("./AgentSettings.svelte");
const send = async (action, sorry) => {
  busy = true;
  const res = await api("POST", `${path}/${action}`);
  if (!res?.success) toast(res?.error || sorry, "error");
  await load();
  busy = false;
};
const start = () => send("run", "Couldn't start the agent");
const stop = () => send("stop", "Couldn't stop the agent");
</script>

<PageHeader title="Review agent" back={{ href: pageHref(`/keys/${sk}/review`), label: "Review" }}>
  {#snippet meta()}
    {#if info?.next > Date.now() && !info.running}<span class="truncate text-muted-foreground max-sm:hidden">Next run in {until(info.next)}</span>{/if}
  {/snippet}
  {#snippet actions()}
    {#if info}
      <Button size="sm" variant="ghost" class="ps-2" onpointerenter={loadSettings} onclick={() => (settings = true)}><Icon name="settings" size={15} />Settings</Button>
      {#if info.running}
        <Button needs="accounts" size="sm" loading={busy} onclick={stop}>Stop</Button>
      {:else if ready}
        <Button needs="accounts" size="sm" loading={busy} onclick={start}>Run now</Button>
      {/if}
    {/if}
  {/snippet}
</PageHeader>

{#if failed && !info}
  <div class="p-4 md:p-5"><LoadError message={failed} onretry={load} /></div>
{:else if !info}
  <div class="flex-1" aria-busy="true"></div>
{:else if !info.runs.length}
  <div class="grid flex-1 place-items-center px-4">
    <Empty art="inbox" title="No runs yet">
      The agent asks a language model about users waiting in review.
      {#snippet action()}
        {#if ready}<Button needs="accounts" size="sm" loading={busy} onclick={start}>Run now</Button>{:else}<Button size="sm" onpointerenter={loadSettings} onclick={() => (settings = true)}>Set up</Button>{/if}
      {/snippet}
    </Empty>
  </div>
{:else}
  <div class="@container">
    <Table flush class="table-fixed text-[13px] [&_[data-slot=table-cell]]:h-11 [&_[data-slot=table-cell]]:px-2.5 [&_[data-slot=table-cell]]:py-0 [&_[data-slot=table-head]]:h-9 [&_[data-slot=table-head]]:px-2.5">
      <TableHeader>
        <TableRow>
          <TableHead class="w-44 ps-4! @max-[599px]:w-36 md:ps-5!">Started</TableHead>
          <TableHead>Result</TableHead>
          <TableHead class="w-44 @max-[799px]:hidden">Model</TableHead>
          <TableHead class="w-20 text-end @max-[599px]:hidden">Tokens</TableHead>
          <TableHead class="w-20 pe-4! text-end md:pe-5!">Time</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {#each info.runs as r (r.id)}
          {@const href = runHref(sk, r.id)}
          <TableRow class="cursor-pointer [@media(hover:hover)]:hover:bg-nav-hover" onpointerenter={() => warm(`${path}/runs/${r.id}`)} onclick={(e) => { if (!e.target.closest("a")) go(href); }}>
            <TableCell class="ps-4! md:ps-5!"><a href={pageHref(href)} title={fullFmt.format(r.at)} class="rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{startedAt(r.at)}</a></TableCell>
            <TableCell class="max-w-0">
              <span class="flex min-w-0 items-center gap-3">
                {#if r.looked}<AgentTally run={r} />{:else if !r.error && !r.running}<span class="text-muted-foreground">Nobody new</span>{/if}
                {#if r.error}<span class="flex min-w-0 items-center gap-1.5 text-destructive" title={r.error}><Icon name="alert" size={14} class="shrink-0" /><span class="truncate">{r.error}</span></span>{/if}
              </span>
            </TableCell>
            <TableCell class="max-w-0 truncate text-muted-foreground @max-[799px]:hidden" title={providerName(r.provider)}>{modelName(r.model) || providerName(r.provider)}</TableCell>
            <TableCell class="text-end tabular-nums @max-[599px]:hidden" title="{nf.format(r.input)} in, {nf.format(r.output)} out">{compact(r.input + r.output)}</TableCell>
            <TableCell class="pe-4! text-end tabular-nums md:pe-5!">{r.running ? (r.total ? `${nf.format(r.looked)} of ${nf.format(r.total)}` : "Running") : latency(r.ms)}</TableCell>
          </TableRow>
        {/each}
      </TableBody>
    </Table>
  </div>
{/if}

{#if settings}
  {#await loadSettings() then { default: AgentSettings }}
    <AgentSettings siteKey={sk} known={info} onsave={load} onclose={() => { settings = false; load(); }} />
  {/await}
{/if}
