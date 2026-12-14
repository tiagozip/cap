<script>
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  PageHeader,
  RangePicker,
  Skeleton,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { CopyButton, SlidingTabs } from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { fetchRules, reasonLabel } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";
import { app, go, navigate, pageHref } from "../../lib/state.svelte.js";
import AccountsScene from "../../polish/first-run/AccountsScene.svelte";
import TrafficChart from "../activity/TrafficChart.svelte";
import { signalName } from "../explore/fields.js";
import Avatar from "./Avatar.svelte";
import DeviceIcon from "./DeviceIcon.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import InsightCard from "./InsightCard.svelte";
import { methodLabel } from "./labels.js";
import {
  deviceName,
  drill,
  fillBins,
  RANGES,
  topScore,
  userName,
} from "./profile.js";
import RiskSpread from "./RiskSpread.svelte";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import Threats from "./Threats.svelte";

const STATUS = {
  ok: ["Done", "check", "text-success-ink"],
  missing: ["Missing", "x", "text-destructive"],
  warning: ["Check", "info", "text-warning-ink"],
  recommended: ["Recommended", "plus", "text-faint-foreground"],
  waiting: ["Waiting", "clock", "text-faint-foreground"],
  info: ["Observing", "eye", "text-info"],
};

const EVENTS = [
  ["login", "Logins"],
  ["signup", "Signups"],
];
const KEYS = [
  "attempts",
  "succeeded",
  "failed",
  "allowed",
  "challenged",
  "denied",
];
const SAMPLE = {
  bucket: samples.overview.range.bucket,
  series: samples.overview.series.map((s) => ({
    b: s.b,
    attempts: s.challenges,
    succeeded: s.solved,
    failed: s.failed,
    challenged: s.flagged,
    denied: s.blocked,
    risky: 0,
  })),
};

const siteKey = app.key.siteKey;
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let event = $state("login");
let threatStatus = $state(null);
let topTab = $state("signals");
let userLimit = $state(5);
let deviceLimit = $state(4);
let listLimit = $state(6);
$effect(() => {
  range;
  userLimit = 5;
  deviceLimit = 4;
});
$effect(() => {
  topTab;
  range;
  listLimit = 6;
});
let insights = $state({});
let insightLoading = $state(false);
let insightErrors = $state({});
const insightError = $derived(insightErrors[event] ?? null);
let insightRetries = $state(0);
let ruleNames = $state({});
let data = $state(null);
let loading = $state(false);
let integration = $state(null);
let supported = $state(true);
let showChecks = $state(false);
let overviewError = $state(null);
let retries = $state(0);

const within = (filters) => drill([...filters, `range:${range}`]);
const openRisky = (kind) => {
  go(`/keys/${siteKey}/${kind}?preset=risky`);
};

$effect(() => {
  const want = `${range}:${retries}`;
  loading = true;
  api("GET", `/keys/${siteKey}/accounts/overview${qs({ range })}`).then((r) => {
    if (want !== `${range}:${retries}`) return;
    loading = false;
    overviewError = r?.error ? r.error : null;
    data = r?.error ? null : r;
  });
});

$effect(() => {
  const want = `${range}:${insightRetries}`;
  insightLoading = true;
  Promise.all(
    EVENTS.map(([id]) =>
      api(
        "GET",
        `/keys/${siteKey}/accounts/insight${qs({ range, event: id })}`,
      ),
    ),
  ).then((res) => {
    if (want !== `${range}:${insightRetries}`) return;
    insightLoading = false;
    insightErrors = Object.fromEntries(
      EVENTS.flatMap(([id], i) =>
        !res[i] || res[i].error
          ? [[id, res[i]?.error ?? "The server didn't answer"]]
          : [],
      ),
    );
    insights = Object.fromEntries(
      EVENTS.flatMap(([id], i) =>
        res[i] && !res[i].error ? [[id, res[i]]] : [],
      ),
    );
  });
});

api("GET", "/about").then((r) => {
  supported = r?.runtime !== "cloudflare-workers";
});
let integrationSettled = $state(false);
setTimeout(() => {
  integrationSettled = true;
}, 1500);
api("GET", `/keys/${siteKey}/accounts/integration`).then((r) => {
  if (r?.checks) integration = r;
  integrationSettled = true;
});
fetchRules(siteKey).then((r) => {
  if (Array.isArray(r))
    ruleNames = Object.fromEntries(r.map((x) => [x.id, x.name || x.id]));
});

const rangeInfo = $derived(RANGES.find((r) => r.id === range));
const noun = $derived(event === "login" ? "logins" : "signups");
const attempt = $derived(["type:account", `action:${event}:attempt`]);
const judged = $derived([
  "type:account",
  event === "login" ? "action:login" : `action:${event}:attempt`,
]);
const insight = $derived(insights[event] ?? null);
const risk = $derived(data?.risk);
const attack = $derived(insight?.attack);
const scoresOf = (r) => ({ ato: r.risk_ato, abuse: r.risk_abuse, bot: r.bot });
const sameScore = (rows) =>
  rows.length > 1 &&
  new Set(rows.map((r) => topScore(scoresOf(r)).join(":"))).size === 1;
const riskUsers = $derived(risk?.users ?? []);
const riskDevices = $derived(risk?.devices ?? []);
const shownUsers = $derived(riskUsers.slice(0, userLimit));
const shownDevices = $derived(riskDevices.slice(0, deviceLimit));
const fresh = $derived(
  !!risk &&
    !risk.current.users &&
    !risk.previous.users &&
    insights.login &&
    insights.signup &&
    !insights.login.current.attempts &&
    !insights.signup.current.attempts,
);
const pending = $derived(
  integration?.checks.filter((c) => c.status !== "ok" && c.status !== "info") ??
    [],
);
const checksOpen = $derived(
  showChecks || (integration && (!integration.ready || pending.length > 0)),
);
const observed = $derived(data?.verdicts?.observed ?? 0);
const trend = (now, before) => {
  if (!now && !before) return null;
  if (before < 20 && now > before * 10) return "New";
  const pct = Math.round(((now - before) / before) * 100);
  return pct > 0
    ? `Up ${compact(pct)}%`
    : pct < 0
      ? `Down ${compact(-pct)}%`
      : "Flat";
};
const unreported = $derived(
  integration?.checks.find((c) => c.id === "report")?.status === "missing",
);
const summary = $derived(
  insight
    ? [
        ...(unreported
          ? []
          : [
              ["Succeeded", insight.current.succeeded, null],
              ["Failed", insight.current.failed, null],
            ]),
        ["Asked for a code", insight.current.challenged, "var(--warning)"],
        ["Denied", insight.current.denied, "var(--destructive)"],
      ]
    : [],
);
const change = $derived(
  insight ? trend(insight.current.attempts, insight.previous.attempts) : null,
);
const metrics = $derived([
  {
    id: "attempts",
    label: event === "login" ? "Logins" : "Signups",
    color: "var(--chart-3)",
    chart: true,
    view: `View ${noun}`,
    filters: attempt,
    stack: (s) => [
      [
        Math.max(0, (s.attempts ?? 0) - (s.challenged ?? 0) - (s.denied ?? 0)),
        "var(--chart-3)",
      ],
      [s.challenged ?? 0, "var(--warning)"],
      [s.denied ?? 0, "var(--destructive)"],
    ],
  },
  {
    id: "succeeded",
    label: "Succeeded",
    color: "var(--success)",
    chart: true,
    view: `View successful ${noun}`,
    filters: ["type:account", `action:${event}:succeeded`],
  },
  {
    id: "failed",
    label: "Failed",
    color: "var(--faint-foreground)",
    chart: true,
    bad: true,
    view: `View failed ${noun}`,
    filters: ["type:account", `action:${event}:failed`],
  },
  {
    id: "challenged",
    label: "Asked for a code",
    color: "var(--warning)",
    chart: true,
    bad: true,
    view: `View ${noun} that asked for a code`,
    filters: [...judged, "outcome:challenge"],
  },
  {
    id: "denied",
    label: "Denied",
    color: "var(--destructive)",
    chart: true,
    bad: true,
    view: `View denied ${noun}`,
    filters: [...judged, "outcome:block"],
  },
  {
    id: "risky",
    label: "Risky users",
    color: "var(--violet)",
    chart: true,
    bad: true,
    whole: true,
    view: "View risky users",
  },
]);
const shown = $derived(metrics[0]);

const chart = $derived.by(() => {
  if (!insight?.range) return null;
  const risky = new Map((risk?.series ?? []).map((s) => [s.b, s.risky]));
  return {
    bucket: insight.range.bucket,
    series: fillBins(insight.series, insight.range, KEYS).map((b) => ({
      ...b,
      risky: risky.get(b.b) ?? 0,
    })),
  };
});
const band = $derived(
  event === "login" && attack?.series?.length
    ? {
        label: "Site-wide login attack",
        unit: "flagged",
        at: new Map(attack.series.map((s) => [s.b, s.n])),
      }
    : null,
);

const view = (m, extra = []) =>
  m.id === "risky" ? openRisky("users") : within([...m.filters, ...extra]);

const merge = (key) => {
  const { login, signup } = insights;
  if (!login || !signup) return null;
  const out = new Map();
  for (const item of [...(login[key] ?? []), ...(signup[key] ?? [])]) {
    const prev = out.get(item.v);
    if (!prev) {
      out.set(item.v, { ...item });
      continue;
    }
    for (const [k, v] of Object.entries(item))
      if (typeof v === "number") prev[k] = (prev[k] ?? 0) + v;
  }
  const count = (row) =>
    key === "methods"
      ? row.attempts || (row.succeeded ?? 0) + (row.failed ?? 0)
      : (row.n ?? 0);
  return [...out.values()].sort((a, b) => count(b) - count(a));
};
const both = $derived({
  signals: merge("signals"),
  rules: merge("rules"),
  reasons: merge("reasons"),
  methods: merge("methods"),
});

const lists = $derived([
  {
    id: "signals",
    label: "Signals",
    column: "Signal",
    field: "flag",
    rows: both.signals?.map((s) => ({ value: s.v, n: s.n })),
    name: (r) => signalName(r.value),
    countLabel: "Attempts",
    empty: `No signals fired on account events in ${rangeInfo.long}.`,
  },
  {
    id: "rules",
    label: "Rules",
    column: "Rule",
    field: "rule",
    rows: both.rules?.map((r) => ({
      value: r.v,
      n: r.n,
      blocked: r.denied,
    })),
    name: (r) => ruleNames[r.value] ?? r.value,
    risk: true,
    riskLabel: "Denied",
    countLabel: "Attempts",
    empty: `No rule matched account events in ${rangeInfo.long}.`,
  },
  {
    id: "reasons",
    label: "Failures",
    column: "Reason",
    field: "reason",
    rows: both.reasons?.map((r) => ({ value: r.v, n: r.n })),
    name: (r) => (r.value ? reasonLabel(r.value) : "No reason given"),
    countLabel: "Failed",
    empty: `No account events failed in ${rangeInfo.long}.`,
  },
  {
    id: "methods",
    label: "Methods",
    column: "Method",
    field: "method",
    rows: both.methods?.map((m) => ({
      value: m.v,
      n: m.attempts || (m.succeeded ?? 0) + (m.failed ?? 0),
      blocked: m.failed,
    })),
    name: (r) => methodLabel(r.value),
    risk: true,
    riskLabel: "Failed",
    countLabel: "Attempts",
    empty:
      "Send the authentication method with each report to compare methods here.",
  },
]);

const topList = $derived(lists.find((l) => l.id === topTab) ?? lists[0]);

const pickList = ([f]) => {
  if (f.startsWith("flag:")) {
    const v = f.slice(5);
    go(`/keys/${siteKey}/signals/${v.slice(v.indexOf(":") + 1)}`);
    return;
  }
  within(["type:account", ...(f === "reason:" ? [] : [f])]);
};
</script>

{#snippet usersAside()}
  <a href={pageHref(`/keys/${siteKey}/users?preset=risky`)} class="inline-flex h-8 items-center rounded-md px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">All risky users</a>
{/snippet}

{#snippet devicesAside()}
  <a href={pageHref(`/keys/${siteKey}/devices?preset=risky`)} class="inline-flex h-8 items-center rounded-md px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">All risky devices</a>
{/snippet}

{#snippet loadFailed(what)}
  <div class="flex items-center justify-between gap-3 text-sm text-muted-foreground" role="status">
    <p class="min-w-0 flex-1 text-pretty">Couldn't load {what}. {overviewError.replace(/\.+$/, "")}.</p>
    <Button size="sm" variant="secondary" onclick={() => retries++}>Try again</Button>
  </div>
{/snippet}

{#snippet outcome(r)}{#if r.blocked}<span class="text-destructive">{compact(r.blocked)} denied</span>{", "}{:else if r.challenged}{`${compact(r.challenged)} asked for a code, `}{/if}{ago(r.last)}{/snippet}

{#snippet integrationAside()}
  {#if integration.ready && !pending.length}
    <Button variant="ghost" size="sm" onclick={() => (showChecks = !showChecks)}>{showChecks ? "Hide checks" : "Show checks"}</Button>
  {/if}
  <CopyButton text={integration.prompt} variant="ghost" size="sm">
    {#snippet children(copied)}<span>{copied ? "Copied" : "Copy prompt for your agent"}</span>{/snippet}
  </CopyButton>
{/snippet}

{#snippet integrationPanel()}
  <InsightCard title="Account integration" aside={integrationAside}>
    {#if !integration.ready}
      <p class="max-w-2xl text-sm text-pretty text-muted-foreground">Paste this prompt into a coding agent to set up account checks for this key.</p>
    {/if}
    {#if !checksOpen}
      <p class="flex items-center gap-2 text-sm text-muted-foreground"><Icon name="check" size={16} class="shrink-0 text-success-ink" />Every check passes.</p>
    {:else}
      <EntityList size={integration.checks.length}>
        {#each integration.checks as c (c.id)}
          {@const [label, icon, color] = STATUS[c.status] ?? STATUS.waiting}
          <EntityRow primary={c.title} secondary={c.fix} title={c.fix || c.title}>
            {#snippet lead()}<Icon name={icon} size={16} class="shrink-0 {color}" />{/snippet}
            {#snippet end()}<span class="w-24 shrink-0 text-end text-xs {color}">{label}</span>{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
    {/if}
  </InsightCard>
{/snippet}

<PageHeader title="Insights">
  {#snippet meta()}
    {#if threatStatus}
      <span class="flex items-center gap-1.5 {threatStatus === 'live' ? 'font-medium text-destructive' : 'text-muted-foreground'}" role="status" title={threatStatus === "live" ? "Cap challenges logins from unknown networks until it stops" : threatStatus === "seen" ? `Attacks earlier in ${rangeInfo.long}, none right now` : "No account attacks"}>
        <Icon name={threatStatus === "live" ? "alert" : threatStatus === "seen" ? "clock" : "check"} size={14} class="shrink-0 {threatStatus === 'clear' ? 'text-success-ink' : ''}" />
        <span class="whitespace-nowrap max-sm:sr-only @max-2xl/header:sr-only">{threatStatus === "live" ? "Credential stuffing right now" : threatStatus === "seen" ? `Attacks earlier in ${rangeInfo.long}, none right now` : "No account attacks"}</span>
      </span>
    {/if}
  {/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-6">
  {#if !supported}
    <Empty art="people" title="Account checks need Valkey or Redis">
      The Workers build doesn't run them. Run capd on Bun instead.
    </Empty>
  {:else if !integrationSettled}
    <div class="min-h-dvh" aria-busy="true"></div>
  {:else if fresh}
    <AccountsScene prompt={integration?.prompt} />
  {:else}
    {#if integration?.mode === "observe"}
      <p class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-pretty text-muted-foreground">
        <span class="min-w-0 flex-1">Observation mode{#if observed}: {compact(observed)} account events matched a check{/if}.</span>
        <Button size="sm" onclick={() => navigate({ view: "key", siteKey, tab: "configuration" })}>Review settings</Button>
      </p>
    {:else if integration && !integration.ready}
      <p class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-pretty text-muted-foreground">
        <span class="min-w-0 flex-1">{pending.length} integration {pending.length === 1 ? "check isn't" : "checks aren't"} passing, so some numbers may be missing.</span>
        <Button size="sm" onclick={() => document.getElementById("integration")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Review checks</Button>
      </p>
    {/if}

    <Threats login={insights.login} signup={insights.signup} {risk} error={Object.values(insightErrors)[0] ?? overviewError} onretry={() => { insightRetries++; retries++; }} {siteKey} {range} bind:status={threatStatus} />

    <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
    <div class="flex min-w-0 flex-col gap-4">
    <InsightCard title="Account activity">
      {#snippet tabs()}
        <SlidingTabs label="Chart" tabs={EVENTS.map(([id, text]) => ({ id, label: text }))} flat bind:value={event} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
      {/snippet}
      <div class="grid min-w-0 gap-5">
        {#if insight}
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="text-[2rem] font-semibold leading-none tabular-nums">{compact(insight.current.attempts)}</span><span class="text-sm text-muted-foreground">{noun}</span>{#if change}<span class="ms-auto text-xs text-muted-foreground tabular-nums">{change} vs. previous period</span>{/if}</div>
        {/if}
        <div class="flex min-w-0 flex-col gap-2 transition-opacity duration-200 {(insightLoading || loading) && chart ? 'opacity-60' : ''}">
        {#if insightError && !chart}
            <div class="flex h-[15rem] flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground" role="status">
              <p class="text-pretty">Couldn't load {noun}. {(insightError ?? overviewError).replace(/\.+$/, "")}.</p>
              <Button size="sm" variant="secondary" onclick={() => {insightRetries++; retries++;}}>Try again</Button>
            </div>
          {:else}
            <Skeleton data={chart} sample={SAMPLE} label="Loading chart">
              {#snippet children(c)}
                {#if !c.series.some((s) => s.attempts || s.risky)}
                  <div class="flex h-[15rem] flex-col items-center justify-center gap-1 text-center text-sm text-muted-foreground">
                    <p>No {noun} in {rangeInfo.long}.</p>
                    {#if event === "signup"}<p class="max-w-sm text-pretty">Signups show up once your server reports signups with the account.</p>{/if}
                  </div>
                {:else}
                  <TrafficChart height="h-40" series={c.series} bucket={c.bucket} metric="attempts" {metrics} {band} onpick={(from, to) => view(shown, [`window:${from}-${to}`])} />
                {/if}
              {/snippet}
            </Skeleton>
          {/if}
          {#if !insightError || chart}
            <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              {#if band}<span class="flex items-center gap-1.5 text-xs text-muted-foreground"><span class="size-2.5 rounded-[2px] bg-destructive/25 outline-1 -outline-offset-1 outline-destructive/60" aria-hidden="true"></span>Login attack</span>{:else}<span></span>{/if}
              <Button variant="ghost" size="sm" class="-me-2" onclick={() => view(shown)}>
                {shown.view}
                <Icon name="right" size={13} />
              </Button>
            </div>
          {/if}
        </div>
        {#if summary.length}
          <dl class="grid {summary.length > 2 ? 'grid-cols-4 max-sm:grid-cols-2' : 'grid-cols-2'} border-t border-border pt-3 max-sm:gap-y-3">{#each summary as [label,value,color] (label)}<div class="flex flex-col justify-between gap-1 ps-3 first:ps-0 not-first:border-s not-first:border-border max-sm:nth-3:border-s-0 max-sm:nth-3:ps-0"><dt class="text-xs text-muted-foreground">{#if color}<span class="me-1.5 inline-block size-2 rounded-[2px]" style:background={color} aria-hidden="true"></span>{/if}{label}</dt><dd class="text-base font-medium tabular-nums">{#if value == null && unreported}<span class="text-faint-foreground" title="Your server hasn't reported any login results">–</span>{:else}{compact(value ?? 0)}{/if}</dd></div>{/each}</dl>
        {/if}
      </div>
    </InsightCard>
    <RiskSpread {siteKey} {range} />
        <InsightCard title="Top {topList.label.toLowerCase()}" class="[&_li_button]:min-h-6 [&_ul+button]:min-h-7 {insightLoading && insight ? 'opacity-60' : ''}">
          {#snippet tabs()}
            <SlidingTabs label="Top lists" tabs={lists.map((l) => ({ id: l.id, label: l.label }))} flat bind:value={topTab} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center max-sm:[&_button]:px-1.5" />
          {/snippet}
          {#if Object.keys(insightErrors).length && !topList.rows}<div role="status" class="flex items-center justify-between gap-3 text-sm text-muted-foreground"><span class="min-w-0 flex-1 text-pretty">Couldn't load {topList.label.toLowerCase()}. {String(Object.values(insightErrors)[0]).replace(/\.+$/, "")}.</span><Button size="sm" variant="secondary" onclick={() => insightRetries++}>Try again</Button></div>
          {:else if topList.rows}
            {#if topList.rows.length}<div class="flex items-baseline justify-between text-xs text-muted-foreground"><span>{topList.column}</span><span>{topList.countLabel}</span></div>{/if}
            <EntityList size={topList.rows.length} more={topList.rows.length-listLimit} onmore={() => listLimit+=6} empty={topList.empty}>
              {#each topList.rows.slice(0, listLimit) as r (r.value)}
                <EntityRow primary={topList.name(r)} title={topList.name(r)} meta={topList.risk && r.blocked ? `${compact(r.blocked)} ${topList.riskLabel.toLowerCase()}` : null} count={r.n} onclick={() => pickList([`${topList.field}:${r.value}`])} />
              {/each}
            </EntityList>
          {:else}
            <div class="h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
          {/if}
        </InsightCard>
    </div>
    <aside class="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] items-start gap-4" aria-label="Risk investigations">
      {#if !risk || riskUsers.length || !riskDevices.length}
      <InsightCard title="Risky users" aside={usersAside} class="[&_li_a]:min-h-6 [&_li_a]:leading-5 [&_ul+button]:min-h-7 {loading && risk ? 'opacity-60' : ''}">
          {#if sameScore(shownUsers)}{@const [label, value] = topScore(scoresOf(shownUsers[0]))}<span class="text-xs text-muted-foreground tabular-nums">Every user here has {"aeiou".includes(label[0].toLowerCase()) ? "an" : "a"} {label.toLowerCase()} score of {value}</span>{/if}
          {#if overviewError && !risk}
            {@render loadFailed("risky users")}
          {:else if risk}
            <EntityList size={riskUsers.length} more={riskUsers.length-userLimit} onmore={() => userLimit+=5} empty="No user reached a score of {risk.threshold} in {rangeInfo.long}.">
              {#each shownUsers as u (u.account)}
                <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account, u.name)} title="{userName(u.label, u.account, u.name)}, {u.account}" meta="{compact(u.n)} {u.n === 1 ? 'event' : 'events'}" scores={sameScore(shownUsers) ? null : scoresOf(u)}>
                  {#snippet lead()}<Avatar text={u.label} account={u.account} src={u.avatar} />{/snippet}
                  {#snippet sub()}{`${u.devices} ${u.devices === 1 ? "device" : "devices"}, `}{@render outcome(u)}{/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          {:else}
            <div class="h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
          {/if}
      </InsightCard>
      {/if}

      {#if !risk || riskDevices.length || !riskUsers.length}
      <InsightCard title="Risky devices" aside={devicesAside} class="[&_li_a]:min-h-6 [&_ul+button]:min-h-7 {loading && risk ? 'opacity-60' : ''}">
          {#if overviewError && !risk}
            {@render loadFailed("risky devices")}
          {:else if risk}
            <EntityList size={riskDevices.length} more={riskDevices.length-deviceLimit} onmore={() => deviceLimit+=4} empty="No device reached a score of {risk.threshold} in {rangeInfo.long}.">
              {#each shownDevices as d (d.fp)}
                <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Pawprint {d.fp}, {deviceName(d)}" scores={scoresOf(d)}>
                  {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                  {#snippet sub()}<span class={d.accounts > 1 ? "text-warning-ink" : ""}>{d.accounts} {d.accounts === 1 ? "user" : "users"}</span>{`, ${compact(d.n)} ${d.n === 1 ? "event" : "events"}`}{/snippet}
                </EntityRow>
              {/each}
            </EntityList>
          {:else}
            <div class="h-24 animate-pulse rounded-md bg-muted motion-reduce:animate-none"></div>
          {/if}
        </InsightCard>
      {/if}

    </aside>
    </div>

    {#if integration}
      <div id="integration" class="scroll-mt-16">{@render integrationPanel()}</div>
    {/if}
  {/if}
</div>
