<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Checkbox,
  Dialog,
  Drawer,
  Icon,
  LoadError,
  Segmented,
  Tag,
} from "../../components/cap/index.js";
import { agentIconId } from "../../lib/agents.js";
import { api } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { app, navigate } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { toolName } from "./tools.js";

let grants = $state.raw(recall("/oauth/grants") ?? null);
let error = $state("");

const load = async () => {
  const r = await api("GET", "/oauth/grants");
  if (!Array.isArray(r)) {
    error = r?.error || "Couldn't load connected apps";
    return;
  }
  error = "";
  grants = r;
};

load();
$effect(() => {
  if (grants) remember("/oauth/grants", grants);
});

let asking = $state.raw(null);
let askOpen = $state(false);
let dropKeys = $state(true);

let removing = $state(null);

const disconnect = async (g) => {
  if (removing) return;
  if (g.apiKeys?.length) {
    dropKeys = true;
    asking = g;
    askOpen = true;
    return;
  }
  const ok = await confirm({
    title: `Disconnect ${g.clientName}?`,
    message: "It loses access right away and has to be approved again.",
    confirmText: "Disconnect app",
    danger: true,
  });
  if (ok) revoke(g);
};

const revoke = async (g, apiKeys = "keep") => {
  removing = g.id;
  const res = await api("DELETE", `/oauth/grants/${g.id}?apiKeys=${apiKeys}`);
  removing = null;
  if (!res?.success) {
    toast(
      res?.error || `Couldn't disconnect ${g.clientName}. It still has access.`,
      "error",
    );
    return;
  }
  grants = grants.filter((x) => x.id !== g.id);
  toast(`${g.clientName} disconnected`);
};

let viewing = $state.raw(null);
let open = $state(false);
let calls = $state.raw(null);
let logError = $state("");

const openKey = (siteKey) => {
  open = false;
  navigate({ view: "key", siteKey, tab: "activity" });
};

const logPath = (g) => `/oauth/grants/${g.id}/log`;
const fetchLog = async (g) => {
  const res = await api("GET", logPath(g));
  if (Array.isArray(res?.calls))
    return { calls: remember(logPath(g), normalize(res.calls)) };
  return { error: res?.error || "Couldn't load this app's activity" };
};
const warm = (g) => {
  if (!recall(logPath(g))) fetchLog(g);
};

const showLog = async (g) => {
  viewing = g;
  calls = recall(logPath(g)) ?? null;
  only = "all";
  hour = null;
  logError = "";
  open = true;
  const res = await fetchLog(g);
  if (viewing !== g) return;
  if (res.calls) calls = res.calls;
  else if (!calls) logError = res.error;
};

const normalize = (list) => {
  const seen = new Map();
  return list.map((c) => {
    const k = `${c.t}:${c.tool}:${c.status}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return { ...c, id: `${k}:${n}` };
  });
};

const loaded = $derived(!!calls);
$effect(() => {
  if (!open || !loaded) return;
  const g = viewing;
  const timer = setInterval(async () => {
    if (document.visibilityState !== "visible") return;
    const { calls: next } = await fetchLog(g);
    if (viewing !== g || !open || !next) return;
    calls = next;
  }, 8000);
  return () => clearInterval(timer);
});

const failed = $derived(calls?.filter((c) => c.status >= 400).length ?? 0);
const summary = $derived.by(() => {
  if (!calls?.length) return "Tool calls";
  const n = calls.length === 100 ? "Last 100" : calls.length;
  const base = `${n} tool call${calls.length === 1 ? "" : "s"}`;
  return failed ? `${base}, ${failed} failed` : base;
});

let only = $state("all");
let hour = $state(null);
const HOUR = 3_600_000;
const hours = $derived.by(() => {
  if (!calls?.length) return null;
  const end = Math.floor(Date.now() / HOUR) * HOUR;
  const start = end - 23 * HOUR;
  const out = Array.from({ length: 24 }, (_, i) => ({
    t: start + i * HOUR,
    ok: 0,
    failed: 0,
  }));
  let any = false;
  for (const c of calls) {
    const i = Math.floor((c.t - start) / HOUR);
    if (i < 0 || i > 23) continue;
    any = true;
    if (c.status < 400) out[i].ok++;
    else out[i].failed++;
  }
  return any ? out : null;
});
const peak = $derived(
  hours ? Math.max(...hours.map((h) => h.ok + h.failed)) : 0,
);
const hourFmt = new Intl.DateTimeFormat(locale, { hour: "numeric" });
const hourLabel = (h) =>
  `${hourFmt.format(h.t)}, ${h.ok + h.failed} call${h.ok + h.failed === 1 ? "" : "s"}${h.failed ? `, ${h.failed} failed` : ""}`;
const shown = $derived(
  (calls ?? []).filter(
    (c) =>
      (only === "all" || c.status >= 400) &&
      (hour === null || (c.t >= hour && c.t < hour + HOUR)),
  ),
);
const keyName = (sk) => app.keys.find((k) => k.siteKey === sk)?.name ?? sk;
const projectName = (pid) =>
  app.projects.find((p) => p.id === pid)?.name ?? pid;
const reach = ({ projects, siteKeys }) => {
  if (projects)
    return projects.length === 1
      ? projectName(projects[0])
      : `${projects.length} projects`;
  if (!siteKeys) return "All projects";
  return siteKeys.length === 1
    ? keyName(siteKeys[0])
    : `${siteKeys.length} site keys`;
};
const time = new Intl.DateTimeFormat(locale, {
  dateStyle: "medium",
  timeStyle: "medium",
});
const dayFmt = new Intl.DateTimeFormat(locale, {
  weekday: "long",
  month: "short",
  day: "numeric",
});
const dayOf = (t) => new Date(t).toDateString();
const dayLabel = (t) => {
  const d = dayOf(t);
  if (d === dayOf(Date.now())) return "Today";
  if (d === dayOf(Date.now() - 86_400_000)) return "Yesterday";
  return dayFmt.format(t);
};
const days = $derived.by(() => {
  const out = [];
  for (const c of shown) {
    const label = dayLabel(c.t);
    if (out.at(-1)?.label !== label) out.push({ label, calls: [] });
    out.at(-1).calls.push(c);
  }
  return out;
});
const failure = (status) =>
  ({
    400: "Bad request",
    401: "Not signed in",
    403: "Not allowed",
    404: "Not found",
    429: "Rate limited",
  })[status] ?? (status >= 500 ? "Server error" : `HTTP ${status}`);
</script>

<Ready data={grants} {error}>
{#snippet errorMessage()}
  <LoadError message={error} onretry={load} />
{/snippet}
{#if grants}
<Swap key={!grants.length}>
{#if !grants.length}
  <p class="pb-3 text-sm text-pretty text-muted-foreground">No agents connected yet</p>
{:else}
  <ul class="@container flex flex-col">
    {#each grants as g (g.id)}
      <li class="grid border-b border-border last:border-b-0" transition:unfold>
        <div class="min-h-0 min-w-0">
        <div class="app-row relative isolate flex min-h-13 items-center gap-3 py-2.5">
        <AgentIcon id={agentIconId(g.clientName)} size={18} />
        <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1 text-sm @2xl:flex-row @2xl:items-center">
          <span class="flex min-w-0 items-center gap-2 @2xl:flex-1">
            <button type="button" class="app-open truncate text-start text-sm font-medium outline-none" aria-label="Show what {g.clientName} did" onpointerenter={() => warm(g)} onfocus={() => warm(g)} onclick={() => showLog(g)}>{g.clientName}</button>
          </span>
          <span class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground tabular-nums @2xl:flex-nowrap @2xl:gap-x-6">
            <span class="shrink-0 @2xl:w-20"><Tag>{g.access === "read" ? "Read-only" : "Full access"}</Tag></span>
            <span class="truncate @2xl:w-28" title={(g.projects?.map(projectName) ?? g.siteKeys?.map(keyName))?.join(", ")}>{reach(g)}</span>
            <span class="shrink-0 @2xl:w-24 @2xl:text-end">{g.lastUsed ? `Used ${ago(g.lastUsed)}` : "Never used"}</span>
          </span>
        </div>
        <Icon name="right" size={14} class="-me-1 app-chevron shrink-0 text-faint-foreground" />
        </div>
        </div>
      </li>
    {/each}
  </ul>
{/if}
</Swap>
{/if}
</Ready>

<Drawer
  bind:open
  title={viewing?.clientName ?? ""}
  description={summary}
>
  {#snippet actions()}
    {#if viewing && grants?.some((x) => x.id === viewing.id)}
      <Button
        size="sm"
        class="text-destructive"
        aria-label="Disconnect {viewing.clientName}"
        onclick={() => {
          open = false;
          disconnect(viewing);
        }}>Disconnect</Button>
    {/if}
  {/snippet}
  {#snippet lead()}
    {#if viewing}
      <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-muted"><AgentIcon id={agentIconId(viewing.clientName)} size={18} /></span>
    {/if}
  {/snippet}
  {#if logError}
    <p class="text-sm text-destructive" role="alert">{logError}</p>
  {:else if !calls}
    <div class="h-40" aria-busy="true"></div>
  {:else if !calls.length}
    <p class="text-sm text-pretty text-muted-foreground">No tool calls yet.</p>
  {:else}
    <div class="flex flex-col gap-5">
      {#if hours || failed}
        <div class="flex flex-col gap-3">
          {#if hours}
            <div class="flex flex-col gap-1.5">
              <div class="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                <span>Last 24 hours</span>
                {#if hour !== null}
                  <button type="button" class="rounded-[4px] text-foreground underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" onclick={() => (hour = null)}>Show all hours</button>
                {/if}
              </div>
              <div class="hours flex h-14 items-end gap-[3px]" role="group" aria-label="Tool calls per hour">
                {#each hours as h (h.t)}
                  {@const n = h.ok + h.failed}
                  <button
                    type="button"
                    class="hour-bar group relative flex h-full flex-1 flex-col justify-end rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                    data-dim={hour !== null && hour !== h.t}
                    disabled={!n}
                    aria-label={hourLabel(h)}
                    aria-pressed={hour === h.t}
                    title={n ? hourLabel(h) : undefined}
                    onclick={() => (hour = hour === h.t ? null : h.t)}
                  >
                    {#if n}
                      <span class="flex w-full flex-col overflow-hidden rounded-[3px]" style:height="{Math.max(12, (n / peak) * 100)}%">
                        {#if h.failed}<span class="w-full bg-destructive/75" style:flex-grow={h.failed}></span>{/if}
                        {#if h.ok}<span class="w-full bg-foreground/35" style:flex-grow={h.ok}></span>{/if}
                      </span>
                    {:else}
                      <span class="h-[2px] w-full rounded-full bg-foreground/10"></span>
                    {/if}
                  </button>
                {/each}
              </div>
              <div class="flex justify-between text-[11px] text-faint-foreground tabular-nums" aria-hidden="true">
                <span>{hourFmt.format(hours[0].t)}</span>
                <span>Now</span>
              </div>
            </div>
          {/if}
          {#if failed}
            <Segmented
              size="sm"
              class="self-start"
              label="Show"
              bind:value={only}
              options={[
                ["all", "All"],
                ["failed", `Failed ${failed}`],
              ]}
            />
          {/if}
        </div>
      {/if}
      {#if !shown.length}
        <p class="text-sm text-muted-foreground">No calls match.</p>
      {/if}
      {#each days as day, d (day.label)}
        <section class="flex flex-col gap-1" aria-labelledby="calls-day-{d}">
          <h3 id="calls-day-{d}" class="text-xs font-medium text-muted-foreground">{day.label}</h3>
          <ol class="flex flex-col">
            {#each day.calls as c (c.id)}
              {@const ok = c.status < 400}
              <li class="flex items-start gap-3 py-2">
                <span class="flex h-lh items-center" aria-hidden="true">
                  <span class="grid size-5 place-items-center rounded-full {ok ? 'text-faint-foreground' : 'bg-destructive/12 text-destructive'}">
                    <Icon name={ok ? "check" : "x"} size={12} />
                  </span>
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="text-sm font-medium">{toolName(c.tool)}<span class="sr-only">{ok ? ", succeeded" : `, failed: ${failure(c.status)}`}</span></span>
                  {#if !ok || c.siteKey}
                    <span class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                      {#if !ok}<span class="shrink-0 font-medium text-destructive" aria-hidden="true">{failure(c.status)}</span>{/if}
                      {#if c.siteKey && app.keys.some((k) => k.siteKey === c.siteKey)}
                        <button type="button" class="truncate rounded-[4px] underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline" onclick={() => openKey(c.siteKey)}>{keyName(c.siteKey)}</button>
                      {:else if c.siteKey}
                        <span class="truncate">{c.siteKey}</span>
                      {/if}
                    </span>
                  {/if}
                  {#if !ok && c.error}<span class="text-xs text-pretty text-muted-foreground [overflow-wrap:anywhere]">{c.error}</span>{/if}
                </div>
                <time class="text-xs whitespace-nowrap text-muted-foreground tabular-nums" datetime={new Date(c.t).toISOString()} title={time.format(c.t)}>{ago(c.t)}</time>
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>
  {/if}
</Drawer>

<style>
  .app-open::after {
    content: "";
    position: absolute;
    inset: 1px -0.625rem;
    border-radius: 10px;
  }

  .app-row::before {
    content: "";
    position: absolute;
    z-index: -1;
    inset: 1px -0.625rem;
    border-radius: 10px;
  }

  .app-open:focus-visible::after {
    box-shadow: inset 0 0 0 2px var(--color-ring);
  }

  .hour-bar[data-dim="true"] {
    opacity: 0.35;
  }

  .hour-bar {
    transition-property: opacity;
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .app-row:has(.app-open:hover)::before {
      background: color-mix(in oklab, var(--color-muted) 50%, transparent);
    }

    .hour-bar:not(:disabled):hover {
      opacity: 0.8;
    }
  }

</style>

{#if asking}
  <Dialog
    bind:open={askOpen}
    title="Disconnect {asking.clientName}?"
    description="It created {asking.apiKeys.length === 1 ? 'an API key that keeps' : `${asking.apiKeys.length} API keys that keep`} working without it."
  >
    <label class="flex cursor-pointer items-start gap-2.5 text-sm">
      <span class="flex h-lh items-center"><Checkbox label="Delete the API keys it created" bind:checked={dropKeys} /></span>
      <span class="flex min-w-0 flex-col gap-0.5">
        <span>Delete {asking.apiKeys.length === 1 ? "the API key" : `the ${asking.apiKeys.length} API keys`} it created</span>
        <span class="text-xs text-muted-foreground [overflow-wrap:anywhere]">{asking.apiKeys.map((k) => k.name).join(", ")}</span>
      </span>
    </label>
    {#snippet footer()}
      <Button onclick={() => (askOpen = false)}>Cancel</Button>
      <Button
        variant="danger"
        onclick={() => {
          askOpen = false;
          revoke(asking, dropKeys ? "delete" : "keep");
        }}>Disconnect app</Button>
    {/snippet}
  </Dialog>
{/if}
