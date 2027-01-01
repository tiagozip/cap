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
import { durationText, unitsFrom, windowSeconds } from "../../lib/duration.js";
import { ago, dateFmt } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { app, navigate } from "../../lib/state.svelte.js";
import { askDuration, toast } from "../../lib/ui.svelte.js";
import Health from "../../polish/settings-c/Health.svelte";
import { lastMonth, reliance } from "../../polish/settings-c/impact.js";
import SlideOff from "../../polish/settings-c/SlideOff.svelte";
import StopRisks from "../../polish/settings-c/StopRisks.svelte";
import StopStats from "../../polish/settings-c/StopStats.svelte";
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
  INTERVALS.find(([v]) => v === status?.interval)?.[2] ??
    `every ${durationText(windowSeconds(status?.interval ?? "1d"))}`,
);
const intervals = $derived([
  ...INTERVALS.map(([v, l]) => [v, l]),
  ...(INTERVALS.some(([v]) => v === interval)
    ? []
    : [[interval, `Every ${durationText(windowSeconds(interval))}`]]),
  ["custom", "Custom..."],
]);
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
const loadImpact = async () => {
  const r = await api("GET", "/settings/update-check?impact=1");
  if (r?.impact) impact = r.impact;
};

const pick = async () => {
  if (choice === "paused") return;
  if (choice === "custom") {
    const seconds = await askDuration({
      title: "Check for updates every",
      verb: "Save",
      units: unitsFrom(86_400),
      max: 2_592_000,
      value: 172_800,
    });
    if (!seconds) {
      choice = chosen();
      return;
    }
    const days = seconds / 86_400;
    choice = { 1: "daily", 7: "weekly", 30: "monthly" }[days] ?? `${days}d`;
  }
  if (choice === "never") {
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

const turnOff = () => {
  stopped = true;
  never = false;
  save({ enabled: false });
};
</script>

{#if status}
  <dt class="font-medium">Update checks</dt>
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
              options={[...intervals, ...(status.pausedUntil ? [["paused", "Paused"]] : []), ["never", "Never"]]}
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
    step={sure ? 1 : 0}
    dim
    onclose={() => !stopped && keepChecking()}
  >
    {#snippet action()}
      {#if !sure}
        <Button size="sm" onclick={() => (sure = true)}>Next</Button>
      {/if}
    {/snippet}
    {#if sure}
      <StopRisks risks={RISKS} />
    {:else}
      <p class="text-sm text-pretty text-muted-foreground">{reliance(impact)} If a flaw lets bots past your captcha or into this dashboard, capd won't tell you.</p>
      <StopStats label="Last security check" value={lastCheck} rows={lastMonth(impact)} />
    {/if}
    {#snippet footer()}
      <div class="flex w-full flex-col gap-2.5">
        <Button variant="primary" class="w-full" onclick={keepChecking}>Keep checks on</Button>
        {#if sure}
          <SlideOff hint="Slide to the end to turn off security checks" onoff={turnOff} />
        {:else if !status.pausedUntil}
          <Button class="w-full" onclick={pause}>Pause for 30 days</Button>
        {/if}
      </div>
    {/snippet}
  </Dialog>
{:else if statusError}
  <dt class="font-medium">Update checks</dt>
  <dd class="flex flex-wrap items-center justify-end gap-3">
    <span class="text-sm text-destructive" role="alert">{statusError}</span>
    <Button size="sm" onclick={() => { statusError = ""; loadStatus(); }}>Try again</Button>
  </dd>
{:else}
  <dt class="font-medium">Update checks</dt>
  <dd class="h-8" aria-busy="true"></dd>
{/if}
