<script>
import { MediaQuery } from "svelte/reactivity";
import {
  Button,
  Failed,
  Icon,
  LoadError,
  PageHeader,
  PaneHandle,
  toast,
} from "../../components/cap/index.js";
import { CodeBlock } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { compact, fullFmt, latency } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { nf } from "../../lib/locale.js";
import { app, go, pageHref, setQuery } from "../../lib/state.svelte.js";
import AgentTally from "./AgentTally.svelte";
import Avatar from "./Avatar.svelte";
import {
  DECISIONS,
  EFFORTS,
  modelName,
  providerName,
  runHref,
  startedAt,
} from "./agent.js";
import { ask, recall, warm } from "./answers.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { deviceName } from "./profile.js";

const sk = app.key.siteKey;
const { id } = app.route;
const agentPath = `/keys/${sk}/review/agent`;
const path = `${agentPath}/runs/${id}`;
const POLL = 1_500;
const SUMMARY = "run";
const WIDTH_KEY = "cap_review_queue";
const TRIGGERS = { manual: "You or your team", schedule: "Schedule" };
const narrow = new MediaQuery("width < 56rem");

let data = $state.raw(recall(path));
let failed = $state("");
let user = $state.raw(null);
let userFailed = $state("");
let stopping = $state(false);
let pane = $state();
let height = $state(0);
let width = $state(Number(localStorage.getItem(WIDTH_KEY)) || null);

const run = $derived(data?.run);
const groups = $derived([
  ...Map.groupBy(data?.users ?? [], (u) => u.ask ?? u.account).values(),
]);
const users = $derived(groups.flat());
const asked = $derived(new URLSearchParams(app.route.query).get("user"));
const chosen = $derived(
  asked ?? (narrow.current ? null : (users[0]?.account ?? SUMMARY)),
);
const row = $derived(users.find((u) => u.account === chosen));
const together = $derived(groups.find((g) => g.includes(row)) ?? []);
const seen = $derived(user?.account === row?.account ? user : null);
const names = $derived(new Map(together.map((u) => [u.as, u])));
const own = $derived(
  seen?.facts?.accounts?.find((a) => names.get(a.account) === row),
);
const sent = $derived.by(() => {
  if (!seen?.facts) return [];
  if (together.length < 2 || !own) return [["Sent to the model", seen.facts]];
  const { accounts, ...shared } = seen.facts;
  return [
    [`Sent to the model about ${row.label || row.account}`, own],
    ["Sent to the model about the group", shared],
  ];
});
const state = $derived(row ? `${row.account}/${row.state}/${row.ms}` : "");

const effortName = $derived(EFFORTS.find(([e]) => e === run?.effort)?.[1]);
const facts = $derived(
  run
    ? [
        ["Started", fullFmt.format(run.at)],
        ["Started by", TRIGGERS[run.trigger] ?? run.trigger],
        ["Provider", providerName(run.provider)],
        ["Model", modelName(run.model) || "Default"],
        ["Effort", run.provider === "compatible" ? null : effortName],
        ["Time", run.running ? "Running" : latency(run.ms)],
        [
          "Users",
          run.total > run.looked
            ? `${nf.format(run.looked)} of ${nf.format(run.total)}`
            : nf.format(run.looked),
        ],
        ["Decided by itself", run.applied ? nf.format(run.applied) : null],
        [
          "Left for the next run",
          run.left ? `${nf.format(run.left)} or more` : null,
        ],
        [
          "Tokens",
          run.input + run.output
            ? `${nf.format(run.input)} in${run.cached ? `, ${nf.format(run.cached)} of them cached` : ""}, ${nf.format(run.output)} out`
            : null,
        ],
      ].filter(([, v]) => v)
    : [],
);

let loads = 0;
async function load() {
  const mine = ++loads;
  const res = await ask(path);
  if (mine !== loads) return;
  if (!res?.run) {
    if (!data) failed = res?.error || "Couldn't load this run";
    return;
  }
  failed = "";
  data = res;
}
$effect(() => {
  load();
});
$effect(() => {
  if (!run?.running) return;
  const timer = setInterval(() => document.hidden || load(), POLL);
  return () => clearInterval(timer);
});

const userPath = (account) => `${path}/users/${account}`;
const warmUser = (account) => account && warm(userPath(account));
let turn = 0;
async function loadUser(account) {
  const mine = ++turn;
  const known = recall(userPath(account));
  if (known) {
    user = known;
    userFailed = "";
  }
  const res = await ask(userPath(account));
  if (mine !== turn) return;
  userFailed = res?.account ? "" : res?.error || "Couldn't load this user";
  user = res?.account ? res : null;
  const at = users.findIndex((u) => u.account === account);
  if (!run.running) warmUser(users[at + 1]?.account);
}
$effect(() => {
  if (state) loadUser(state.split("/")[0]);
});

$effect(() => {
  const main = document.getElementById("main");
  if (!main || !pane) return;
  const fit = () => {
    height = Math.max(
      360,
      main.getBoundingClientRect().bottom - pane.getBoundingClientRect().top,
    );
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(main);
  return () => ro.disconnect();
});

const keepWidth = (px) => {
  if (px) localStorage.setItem(WIDTH_KEY, px);
  else localStorage.removeItem(WIDTH_KEY);
};
const pick = (key) => setQuery(key ? `user=${key}` : "");
const move = (e) => {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  const buttons = [...e.currentTarget.querySelectorAll("button")];
  const at = buttons.indexOf(document.activeElement);
  if (!by || at < 0 || !buttons[at + by]) return;
  e.preventDefault();
  buttons[at + by].focus();
  if (!narrow.current) buttons[at + by].click();
};

async function stop() {
  stopping = true;
  const res = await api("POST", `${agentPath}/stop`);
  if (!res?.success) toast(res?.error || "Couldn't stop the agent", "error");
  await load();
  stopping = false;
}

const answersIn = (text) => {
  try {
    const { accounts } = JSON.parse(text);
    return Array.isArray(accounts)
      ? accounts.filter((a) => a?.account && DECISIONS[a.decision])
      : [];
  } catch {
    return [];
  }
};
const linkText = ({ id, what, browser, os, network, country }) =>
  what
    ? what[0].toUpperCase() + what.slice(1)
    : id.startsWith("device")
      ? deviceName({ browser, os })
      : [network, country && countryName(country)]
          .filter(Boolean)
          .join(" / ") || "Unknown network";

const pretty = (text) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};
const STATES = {
  asking: "Waiting for an answer",
  failed: "Failed",
  stopped: "Stopped",
  skipped: "Decided by someone else first",
};
const itemClass = (on) =>
  `flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-start outline-none focus-visible:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${on ? "bg-foreground/[0.07]" : "[@media(hover:hover)]:hover:bg-nav-hover"}`;
</script>

<PageHeader title={run ? `Run on ${startedAt(run.at)}` : "Run"} back={{ href: pageHref(`/keys/${sk}/review/agent`), label: "All runs" }}>
  {#snippet actions()}
    {#if run}
      {#if run.running}<Button size="sm" loading={stopping} onclick={stop}>Stop</Button>{/if}
      <div class="flex items-center">
        <Button size="sm" variant="ghost" icon aria-label="Newer run" title="Newer run" disabled={!data.newer} onclick={() => go(runHref(sk, data.newer))}><Icon name="left" size={14} /></Button>
        <Button size="sm" variant="ghost" icon aria-label="Older run" title="Older run" disabled={!data.older} onclick={() => go(runHref(sk, data.older))}><Icon name="right" size={14} /></Button>
      </div>
    {/if}
  {/snippet}
</PageHeader>

{#snippet code(filename, text, plain = false)}
  <CodeBlock {filename} code={text} html={plain ? text.replaceAll("&", "&amp;").replaceAll("<", "&lt;") : undefined} language="json" wrap lineNumbers={false} download={false} />
{/snippet}

{#snippet summary()}
  <div class="flex max-w-3xl flex-col gap-6">
    {#if run.error}<p class="flex items-start gap-2 text-sm text-destructive"><Icon name="alert" size={16} class="mt-0.5 shrink-0" />{run.error}</p>{/if}
    {#if run.looked}<div class="text-sm"><AgentTally {run} /></div>{/if}
    <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-2.5 text-[13px]">
      {#each facts as [name, value] (name)}
        <dt class="text-muted-foreground">{name}</dt>
        <dd class="tabular-nums wrap-anywhere">{value}</dd>
      {/each}
    </dl>
    {#if data.prompt}{@render code("System prompt", data.prompt, true)}{/if}
  </div>
{/snippet}

{#snippet person()}
  {@const known = DECISIONS[row.decision]}
  <div class="flex max-w-3xl flex-col gap-6">
    <div class="flex flex-col gap-3">
      <div class="flex items-center gap-2.5">
        <Avatar text={row.label} account={row.account} />
        <a href={pageHref(`/keys/${sk}/users/${row.account}`)} class="min-w-0 truncate rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline">{row.label || row.account}</a>
        <span class="ms-auto flex shrink-0 items-center gap-1.5 text-[13px] font-medium {row.decision === 'block' ? 'text-destructive' : ''}">
          {#if known}<Icon name={known.icon} size={15} />{row.applied ? known.done : known.name}{:else}{STATES[row.state]}{/if}
        </span>
      </div>
      {#if row.reason}<p class="text-sm/6 text-pretty">{row.reason}</p>{/if}
      {#if row.error}<p class="text-sm/6 text-destructive">{row.error}</p>{/if}
      {#if row.state === "skipped"}<p class="text-[13px] text-muted-foreground">{STATES.skipped}</p>{/if}
    </div>
    {#if userFailed}
      <LoadError what="this user" message={userFailed} onretry={() => loadUser(row.account)} />
    {:else if seen}
      {#if seen.facts?.group?.shared?.length}
        <section class="flex flex-col gap-3 border-t border-border pt-4 text-[13px]">
          <h2 class="font-medium">Shared in a group of {nf.format(seen.facts.group.accounts)} users</h2>
          <ul class="flex flex-col gap-2.5">
            {#each seen.facts.group.shared as link (link.id)}
              <li class="flex items-center gap-2.5">
                {#if link.id.startsWith("device")}
                  <DeviceIcon device={link} size="xs" tip={false} />
                {:else}
                  <span class="grid size-5 shrink-0 place-items-center text-muted-foreground"><Icon name={link.what ? "mail" : "globe"} size={15} /></span>
                {/if}
                <span class="w-16 shrink-0 text-muted-foreground tabular-nums first-letter:uppercase">{link.id.startsWith("ip") ? link.id.replace("ip", "IP") : link.id}</span>
                <span class="min-w-0 flex-1 wrap-anywhere">{linkText(link)}</span>
                <span class="shrink-0 text-muted-foreground tabular-nums">{nf.format(link.accounts)} users</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
      {#each seen.tries ?? [] as t, i (i)}
        {@const answers = together.length > 1 ? answersIn(t.text) : []}
        <section class="flex flex-col gap-3" aria-label={seen.tries.length > 1 ? `Try ${i + 1}` : "Answer"}>
          <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border pt-4 text-[13px]">
            <h2 class="font-medium">{seen.tries.length > 1 ? `Try ${i + 1}` : t.thinking ? "Thinking" : "Answer"}</h2>
            <span class="text-muted-foreground tabular-nums" title="{nf.format(t.input)} tokens in, {nf.format(t.cached ?? 0)} of them cached, {nf.format(t.output)} out">{[modelName(t.model), latency(t.ms), `${compact(t.input + t.output)} tokens${together.length > 1 ? ` for ${nf.format(together.length)} users` : ""}`].filter(Boolean).join(", ")}</span>
          </div>
          {#if t.thinking}<p class="text-sm/6 wrap-anywhere whitespace-pre-wrap">{t.thinking}</p>{/if}
          {#if answers.length}
            <ul class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {#each answers as a, n (n)}
                {@const known = DECISIONS[a.decision]}
                {@const who = names.get(a.account)}
                <li class="flex flex-col gap-1 px-3 py-2.5 text-[13px]">
                  <span class="flex items-center gap-2">
                    <span class="w-7 shrink-0 text-muted-foreground tabular-nums">{a.account}</span>
                    {#if who && who !== row}
                      <button type="button" class="min-w-0 cursor-pointer truncate rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onclick={() => pick(who.account)}>{who.label || who.account}</button>
                    {:else if who}
                      <span class="min-w-0 truncate font-medium">{who.label || who.account}</span>
                    {:else}
                      <span class="min-w-0 truncate">{seen.facts?.accounts?.find((x) => x.account === a.account)?.email_domain}</span>
                    {/if}
                    <span class="ms-auto flex shrink-0 items-center gap-1.5 {a.decision === 'block' ? 'text-destructive' : ''}"><Icon name={known.icon} size={14} />{known.name}</span>
                  </span>
                  <span class="ps-9 text-pretty wrap-anywhere text-muted-foreground">{a.reason}</span>
                </li>
              {/each}
            </ul>
          {:else}
            {@render code("Answer", pretty(t.text) || "No text")}
          {/if}
        </section>
      {/each}
      {#each sent as [name, value] (name)}{@render code(name, JSON.stringify(value, null, 2))}{/each}
      {#if !seen.facts}<p class="text-[13px] text-muted-foreground">The rest of this log was deleted with another user in the same request</p>{/if}
    {/if}
  </div>
{/snippet}

{#snippet item(u, nested)}
  {@const known = DECISIONS[u.decision]}
  {@const on = u.account === chosen}
  <button type="button" class="{itemClass(on)} {nested ? 'ps-8' : ''}" aria-current={on ? "true" : undefined} onpointerenter={() => warmUser(u.account)} onclick={() => pick(u.account)}>
    <Avatar text={u.label} account={u.account} />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="truncate text-[13px] {on ? 'font-medium' : ''}">{u.label || u.account}</span>
      <span class="truncate text-xs text-muted-foreground tabular-nums">{known ? `${u.applied ? known.done : known.name}, ${latency(u.ms)}` : STATES[u.state]}</span>
    </span>
    {#if u.state === "asking"}
      <span class="size-3.5 shrink-0 rounded-full border-2 border-border border-t-foreground motion-safe:animate-spin" aria-hidden="true"></span>
    {:else}
      <Icon name={known?.icon ?? "alert"} size={14} class="shrink-0 {u.decision === 'block' || !known ? 'text-destructive' : 'text-muted-foreground'}" />
    {/if}
  </button>
{/snippet}

{#if failed}
  <Failed what="this run" error={failed} onretry={load} />
{:else}
  <div bind:this={pane} style:--queue={width ? `${width}px` : null} class="relative flex min-h-0 min-w-0 [--queue:15rem] xl:[--queue:17rem]" style:height={height ? `${height}px` : undefined}>
    <span class="pointer-events-none absolute start-0 bottom-full hidden h-11 w-(--queue) max-w-1/2 border-e border-border min-[56rem]:block" aria-hidden="true"></span>
    <nav aria-label="Users in this run" class="relative w-full flex-col border-border min-[56rem]:flex min-[56rem]:w-(--queue) min-[56rem]:max-w-1/2 min-[56rem]:shrink-0 min-[56rem]:border-e {chosen && narrow.current ? 'hidden' : 'flex'}">
      <PaneHandle label="Resize the list" min={200} max={440} bind:width onsave={keepWidth} />
      {#if data}
        <div role="presentation" class="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0" onkeydown={move}>
          <button type="button" class="{itemClass(chosen === SUMMARY)} h-11 border-b border-border" aria-current={chosen === SUMMARY ? "true" : undefined} onclick={() => pick(SUMMARY)}>
            <span class="flex-1 text-[13px] font-medium">Summary</span>
            {#if run.error}<Icon name="alert" size={14} class="shrink-0 text-destructive" />{/if}
          </button>
          {#each groups as group (group[0].ask ?? group[0].account)}
            {#if group.length > 1}
              <div role="group" aria-label="{nf.format(group.length)} linked users">
                <div class="flex items-center gap-2.5 px-4 py-2 text-[13px] font-medium tabular-nums">
                  <span class="grid size-6 shrink-0 place-items-center text-muted-foreground"><Icon name="user" size={16} /></span>
                  {group[0].group > group.length ? `${nf.format(group.length)} of ${nf.format(group[0].group)}` : nf.format(group.length)} linked users
                </div>
                {#each group as u (u.account)}{@render item(u, true)}{/each}
              </div>
            {:else}
              {@render item(group[0], false)}
            {/if}
          {/each}
          {#if !users.length && !run.running}<p class="px-4 py-3 text-[13px] text-muted-foreground">{run.looked ? "Logs are kept for 30 days" : "Nobody new"}</p>{/if}
        </div>
      {/if}
    </nav>
    <div class="min-h-0 min-w-0 flex-1 flex-col min-[56rem]:flex {chosen && narrow.current ? 'flex' : narrow.current ? 'hidden' : 'flex'}">
      {#if narrow.current}
        <div class="flex h-11 shrink-0 items-center border-b border-border px-2"><Button size="sm" variant="ghost" class="ps-1.5" onclick={() => pick(null)}><Icon name="left" size={15} />Users</Button></div>
      {/if}
      {#key chosen}
        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-5 [scrollbar-width:none] md:px-5 [&::-webkit-scrollbar]:hidden">
          {#if data}{#if row}{@render person()}{:else if chosen}{@render summary()}{/if}{/if}
        </div>
      {/key}
    </div>
  </div>
{/if}
