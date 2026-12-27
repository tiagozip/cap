<script>
import { untrack } from "svelte";
import {
  Button,
  CodeBlock,
  Dialog,
  Icon,
  Select,
  Switch,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, dateFmt } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { app, navigate } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import Health from "../../polish/settings-c/Health.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

const INTERVALS = [
  ["daily", "Every day", "daily"],
  ["4d", "Every 4 days", "every 4 days"],
  ["weekly", "Every week", "weekly"],
  ["monthly", "Every month", "monthly"],
];

let status = $state(null);
let statusError = $state("");
let notices = $state(recall("/settings/updates") ?? null);
let noticeError = $state("");
let open = $state(false);
let details = $state(false);
let interval = $state("daily");
let choice = $state("daily");
let never = $state(false);
let impact = $state(null);
let sure = $state(false);
let slide = $state(0);
let stopped = false;

const loadNotices = async () => {
  const r = await api("GET", "/settings/updates");
  if (!r || !("advisories" in r)) {
    noticeError = r?.error || "Couldn't load update information";
    return;
  }
  noticeError = "";
  notices = remember("/settings/updates", r);
  app.updates = r;
};

const loadStatus = async () => {
  const r = await api("GET", "/settings/update-check");
  if (!r?.report) {
    statusError = r?.error || "Couldn't load update settings";
    return;
  }
  statusError = "";
  show(remember("/settings/update-check", r));
};
const chosen = () =>
  status.enabled ? interval : status.pausedUntil ? "paused" : "never";
const show = (r) => {
  status = r;
  interval = r.interval ?? "daily";
  choice = chosen();
};
if (recall("/settings/update-check")) show(recall("/settings/update-check"));
loadStatus();
loadNotices();

$effect(() => {
  if (!app.updates?.enabled) return;
  untrack(() => {
    if (status && !status.enabled && !never) loadStatus();
  });
});

const report = $derived(status ? JSON.stringify(status.report, null, 2) : "");
const advisories = $derived(notices?.advisories ?? []);
const cadence = $derived(
  INTERVALS.find(([v]) => v === status?.interval)?.[2] ?? "daily",
);
const health = $derived(
  !status?.enabled
    ? status?.pausedUntil
      ? ["warn", `Paused until ${dateFmt.format(status.pausedUntil)}`]
      : status?.lockedByEnv
        ? ["off", "Off"]
        : ["bad", "No security checks"]
    : noticeError
      ? ["warn", "Status unavailable"]
      : advisories.length
        ? ["bad", "Security fix available"]
        : notices?.latest
          ? ["info", `${notices.latest.version} available`]
          : notices?.failure
            ? ["warn", "Last check failed"]
            : ["ok", `Checked ${cadence}`],
);

let seq = 0;

const save = async (body) => {
  const turn = ++seq;
  status = {
    ...status,
    ...body,
    ...(body.enabled !== undefined && { pausedUntil: null }),
    ...(body.pauseDays && {
      enabled: false,
      pausedUntil: Date.now() + body.pauseDays * 86_400_000,
    }),
  };
  const r = await api("PUT", "/settings/update-check", body);
  if (turn !== seq) return;
  if (!r?.success) {
    toast(r?.error || "Couldn't save the setting", "error");
    await loadStatus();
    return;
  }
  show(remember("/settings/update-check", r));
  loadNotices();
  if (r.enabled) setTimeout(loadNotices, 1500);
};

const RISKS = [
  [
    "shield",
    "You won't hear about security holes",
    "If a flaw lets bots past your captcha or into this dashboard, capd stays silent about it.",
  ],
  [
    "bot",
    "Bots keep getting smarter",
    "New solvers and scrapers appear all the time. Fixes for them only reach servers that update.",
  ],
  [
    "clock",
    "Nothing will remind you",
    "This server stays on its current version until someone checks by hand.",
  ],
];
const lastCheck = $derived.by(() => {
  const from = status?.lastSent ?? status?.off?.at ?? notices?.checkedAt;
  if (!from) return "Never";
  const minutes = Math.max(0, Math.floor((Date.now() - from) / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const months = Math.floor(days / 30.4);
  const told = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (!minutes) return "Just now";
  if (!hours) return told(minutes, "minute");
  if (!days) return told(hours, "hour");
  if (days < 31) return told(days, "day");
  return days < 365 ? told(months, "month") : "Over a year ago";
});
const meanwhile = $derived(
  [
    ["Logins in the last 30 days", impact?.logins],
    ["Solves in the last 30 days", impact?.solves],
  ].filter(([, n]) => n > 0),
);
const reliance = $derived.by(() => {
  const part = (n, one, many) =>
    n ? `${n.toLocaleString()} ${n === 1 ? one : many}` : "";
  const who = [
    part(impact?.sites, "site", "sites"),
    part(impact?.users, "person", "people"),
  ].filter(Boolean);
  if (!who.length) return "";
  const single = who.length === 1 && /^1 /.test(who[0]);
  return `${who.join(" and ")} ${single ? "relies" : "rely"} on this server.`;
});

const loadImpact = async () => {
  const r = await api("GET", "/settings/update-check?impact=1");
  if (r?.impact) impact = r.impact;
};

const pick = () => {
  if (choice === "paused") return;
  if (choice === "never") {
    slide = 0;
    sure = false;
    stopped = false;
    never = true;
    return;
  }
  interval = choice;
  save(status.enabled ? { interval } : { enabled: true, interval });
};

const countHooks = (hooks) =>
  Array.isArray(hooks)
    ? hooks.filter(
        (x) =>
          x.enabled &&
          x.triggers.some((t) => t === "update" || t === "security"),
      ).length
    : null;
let noticeHooks = $state(null);

$effect(() => {
  if (!open) return;
  noticeHooks = countHooks(recall("/settings/webhooks"));
  loadImpact();
});

const createHook = () => {
  open = false;
  if (!noticeHooks)
    app.webhookPreset = { scope: "instance", triggers: ["update", "security"] };
  navigate({ view: "settings", section: "webhooks" });
};

const keepChecking = () => {
  never = false;
  choice = chosen();
};

const pause = () => {
  stopped = true;
  never = false;
  save({ pauseDays: 30 });
};

const springBack = () => {
  const from = slide;
  if (!from) return;
  if (!matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    slide = 0;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / 420);
    slide = from * (1 - p) ** 3;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};

const release = () => {
  if (slide < 95) {
    springBack();
    return;
  }
  stopped = true;
  never = false;
  save({ enabled: false });
};
</script>

{#if status}
  <dt class="font-medium">Updates</dt>
  <dd class="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
    <Health tone={health[0]}>{health[1]}</Health>
    <Button size="sm" onclick={() => (open = true)}>Manage</Button>
  </dd>

  <Dialog bind:open title="Updates" onclose={() => (details = false)}>
    <div class="flex min-w-0 flex-col gap-5">
        <Unfold open={!!noticeError}>
          <div class="flex flex-wrap items-center gap-3">
            <p class="text-sm text-destructive" role="alert">{noticeError}</p>
            <Button size="sm" onclick={loadNotices}>Try again</Button>
          </div>
        </Unfold>

        <dl class="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
          <dt class="text-muted-foreground">Installed</dt>
          <dd class="tabular-nums">{notices?.version ?? "Unknown"}</dd>
          <dt class="text-muted-foreground">Latest release</dt>
          <dd class="flex flex-wrap items-baseline gap-x-2 tabular-nums">
            {#if notices?.latest}
              {notices.latest.version}
              <a class="text-muted-foreground underline decoration-border underline-offset-4 [@media(hover:hover)]:hover:text-foreground" href={notices.latest.url} target="_blank" rel="noopener">Release notes</a>
            {:else if notices?.checkedAt}
              {notices.version}
            {:else}
              <span class="text-muted-foreground">Not checked yet</span>
            {/if}
          </dd>
          <dt class="text-muted-foreground">Last check</dt>
          <dd class="tabular-nums">{notices?.checkedAt ? ago(notices.checkedAt) : "Never"}</dd>
          {#if notices?.failure}
            <dt class="text-muted-foreground">Last failure</dt>
            <dd class="flex min-w-0 flex-col [overflow-wrap:anywhere]">
              <span class="tabular-nums">{ago(notices.failure.at)}</span>
              <span class="text-muted-foreground">{notices.failure.reason}</span>
            </dd>
          {/if}
        </dl>

        <Unfold open={advisories.length > 0 && status.enabled}>
          <ul class="flex flex-col gap-2">
            {#each advisories as a (a.id || a.url)}
              <li class="flex flex-col gap-1.5 rounded-xl bg-destructive/5 px-3.5 py-3 ring-1 ring-destructive/20">
                <div class="flex items-center gap-2">
                  {#if a.severity}<Tag tone={a.severity === "low" ? "warning" : "danger"}>{a.severity[0].toUpperCase() + a.severity.slice(1)}</Tag>{/if}
                  {#if a.fixedIn}<span class="text-[13px] text-muted-foreground tabular-nums">Fixed in {a.fixedIn}</span>{/if}
                </div>
                <p class="text-sm text-pretty">{a.summary}</p>
                <a class="self-start text-[13px] text-muted-foreground underline decoration-border underline-offset-4 [@media(hover:hover)]:hover:text-foreground" href={a.url} target="_blank" rel="noopener">Read the advisory</a>
              </li>
            {/each}
          </ul>
        </Unfold>

        <div class="flex flex-col gap-4 border-t border-border pt-5">
          <div class="flex min-h-8 items-center justify-between gap-4">
            <label for="usage-interval" class="text-sm font-medium">Check for updates</label>
            <Select
              id="usage-interval"
              size="sm"
              class="w-36"
              options={[...INTERVALS.map(([v, l]) => [v, l]), ...(status.pausedUntil ? [["paused", "Paused"]] : []), ["never", "Never"]]}
              bind:value={choice}
              disabled={status.lockedByEnv}
              onchange={pick}
            />
          </div>
          {#if status.lockedByEnv}
            <p class="-mt-2 text-sm text-pretty text-muted-foreground">Turned off by CAP_UPDATE_CHECK in this server's environment.</p>
          {/if}
          <div class="flex min-h-8 items-center justify-between gap-4">
            <label for="update-sidebar" class="text-sm font-medium {status.enabled ? '' : 'text-muted-foreground'}">Show notices in the sidebar</label>
            <span class="flex w-36 shrink-0 justify-end">
              <Switch
                id="update-sidebar"
                checked={status.sidebar}
                disabled={!status.enabled}
                onchange={(sidebar) => save({ sidebar })}
              />
            </span>
          </div>
          <div class="flex min-h-8 items-center justify-between gap-4">
            <span class="text-sm font-medium {status.enabled ? '' : 'text-muted-foreground'}">
              {noticeHooks ? `Notices sent to ${noticeHooks} ${noticeHooks === 1 ? "webhook" : "webhooks"}` : "Send notices to a webhook"}
            </span>
            <Button size="sm" class="w-36 shrink-0" disabled={!status.enabled} onclick={createHook}>
              {#if !noticeHooks}<Icon name="plus" size={14} />{/if}
              {noticeHooks ? "Manage webhooks" : "Add webhook"}
            </Button>
          </div>
        </div>

        <div class="flex flex-col gap-3">
          <button
            type="button"
            class="flex min-h-6 cursor-pointer items-center gap-1 self-start rounded-sm text-start text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
            aria-expanded={details}
            onclick={() => (details = !details)}
          >
            See what's sent
            <Icon name="down" size={13} class="chevron {details ? 'rotate-180' : ''}" />
          </button>
          <Unfold open={details} class="flex flex-col gap-3">
              <p class="text-[13px] text-pretty text-muted-foreground">No IPs, hostnames, keys or visitor data. Each check sends this{status.errorReports ? ", plus crash reports with private details removed" : ""}:</p>
              <CodeBlock class="min-w-0" filename="Sent with each check" language="json" download={false} code={report} html={highlight(report)} />
          </Unfold>
        </div>
    </div>
  </Dialog>

  <Dialog
    bind:open={never}
    title={sure ? "Stop checking for security fixes?" : "Turn off security checks?"}
    dim
    onclose={() => !stopped && keepChecking()}
  >
    {#snippet action()}
      {#if !sure}
        <Button size="sm" onclick={() => (sure = true)}>Next</Button>
      {/if}
    {/snippet}
    {#if sure}
      <ul class="flex flex-col gap-4 pt-1">
        {#each RISKS as [icon, head, body] (icon)}
          <li class="flex gap-3">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-destructive/12 text-destructive" aria-hidden="true"><Icon name={icon} size={16} /></span>
            <span class="flex flex-col gap-0.5">
              <span class="text-sm font-medium">{head}</span>
              <span class="text-sm text-pretty text-muted-foreground">{body}</span>
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-pretty text-muted-foreground">{reliance} If a flaw lets bots past your captcha or into this dashboard, capd won't tell you.</p>
      <div class="rounded-xl bg-foreground/5 px-4 pt-3.5 pb-1.5">
        <p class="text-[13px] text-muted-foreground">Last security check</p>
        <p class="pb-2 text-[26px] leading-9 font-semibold tracking-tight tabular-nums">{lastCheck}</p>
        {#if meanwhile.length}
          <dl class="text-sm">
            {#each meanwhile as [label, value] (label)}
              <div class="line flex items-baseline justify-between gap-4 py-2">
                <dt class="text-muted-foreground">{label}</dt>
                <dd class="font-medium tabular-nums">{value.toLocaleString()}</dd>
              </div>
            {/each}
          </dl>
        {/if}
      </div>
    {/if}
    {#snippet footer()}
      <div class="flex w-full flex-col gap-2.5">
        <Button variant="primary" class="w-full" onclick={keepChecking}>Keep checks on</Button>
        {#if sure}
          <div class="slide relative h-9 overflow-hidden rounded-lg ring-1 ring-destructive/25 ring-inset" style:--slide={slide / 100}>
            <div class="slide-fill pointer-events-none absolute inset-y-[3px] start-[3px] rounded-[calc(var(--radius-lg)-3px)] bg-destructive/15"></div>
            <span class="pointer-events-none absolute inset-0 grid place-items-center ps-9 text-sm font-medium text-destructive" style:opacity={Math.max(0, 1 - slide / 30)}>Slide to turn off for good</span>
            <span class="pointer-events-none absolute inset-0 grid place-items-center pe-9 text-sm font-medium text-destructive" style:opacity={Math.max(0, (slide - 90) / 10)}>Let go to turn off</span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              aria-label="Slide to the end to turn off security checks"
              class="slide-input absolute inset-[3px] cursor-grab rounded-[calc(var(--radius-lg)-3px)] appearance-none bg-transparent active:cursor-grabbing"
              bind:value={slide}
              onpointerup={release}
              onkeyup={() => slide === 100 && release()}
              onblur={() => slide < 95 && springBack()}
            />
            <span class="slide-arrow pointer-events-none absolute inset-y-[3px] z-10 grid w-[30px] place-items-center text-white">
              <Icon name="right" size={16} />
            </span>
          </div>
        {:else if !status.pausedUntil}
          <Button class="w-full" onclick={pause}>Pause for 30 days</Button>
        {/if}
      </div>
    {/snippet}
  </Dialog>
{:else if statusError}
  <dt class="font-medium">Updates</dt>
  <dd class="flex flex-wrap items-center justify-end gap-3">
    <span class="text-sm text-destructive" role="alert">{statusError}</span>
    <Button size="sm" onclick={() => { statusError = ""; loadStatus(); }}>Try again</Button>
  </dd>
{:else}
  <dt class="font-medium">Updates</dt>
  <dd class="h-8" aria-busy="true"></dd>
{/if}

<style>
  .slide-fill {
    width: calc(var(--slide) * (100% - 36px) + 30px);
  }

  .slide-arrow {
    inset-inline-start: calc(var(--slide) * (100% - 36px) + 3px);
  }

  .line {
    border-top: 1px solid color-mix(in oklab, var(--foreground) 9%, transparent);
  }

  .slide-input::-webkit-slider-thumb {
    appearance: none;
    width: 30px;
    height: 30px;
    border-radius: calc(var(--radius-lg) - 3px);
    corner-shape: squircle;
    background: var(--destructive);
  }

  .slide-input::-moz-range-thumb {
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: calc(var(--radius-lg) - 3px);
    corner-shape: squircle;
    background: var(--destructive);
  }

  .slide-input:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
</style>
