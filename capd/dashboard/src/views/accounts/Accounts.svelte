<script>
import { untrack } from "svelte";
import {
  Button,
  Empty,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { CopyButton, SlidingTabs } from "../../components/ui/index.js";
import { onNewer } from "../../lib/ahead.js";
import { api, qs } from "../../lib/api.js";
import { reasonLabel, ruleLabel } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { app, filterQuery, pageHref, toQuery } from "../../lib/state.svelte.js";
import AccountsScene from "../../polish/first-run/AccountsScene.svelte";
import { signalName } from "../explore/fields.js";
import Avatar from "./Avatar.svelte";
import BarChart from "./BarChart.svelte";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import InsightCard from "./InsightCard.svelte";
import { methodLabel } from "./labels.js";
import { holdPlace, keep, recall } from "./place.js";
import {
  drill,
  eventsQuery,
  fillBins,
  foldAt,
  RANGES,
  userName,
} from "./profile.js";
import { rangeIn, setAccountRange } from "./range.svelte.js";
import { recordedOnly } from "./situation.js";
import Threats from "./Threats.svelte";
import TopRisk from "./TopRisk.svelte";
import { setWaiting, waitingFor } from "./waiting.svelte.js";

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

const USER_COLS = [
  ["Devices", (u) => u.devices, "w-14 @max-[620px]:hidden"],
  ["Events", (u) => u.n, "w-12 @max-[460px]:hidden"],
  ["Asked for a code", (u) => u.challenged ?? 0, "w-26 @max-[720px]:hidden"],
  ["Blocked", (u) => u.blocked ?? 0, "w-12 @max-[460px]:hidden"],
  [
    "Last seen",
    (u) => ago(u.last),
    "w-16 @max-[540px]:hidden",
    "text-muted-foreground",
  ],
];

const siteKey = app.key.siteKey;
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
const LIVE_MS = 30_000;
const spot = (what) => `insights|${siteKey}|${what}|${range}`;
let insightRange = $state(untrack(() => range));
let riskRange = $state(untrack(() => range));
let event = $state("login");
let reviewFailed = $state(false);
const waiting = $derived(waitingFor(siteKey) ?? (reviewFailed ? 0 : null));
let topTab = $state("signals");
let listLimit = $state(7);
$effect(() => {
  topTab;
  insightRange;
  listLimit = 7;
});
const countReports = (res) => {
  if (res.current.attempts || res.previous.attempts) return res;
  const count = (r) => ({
    ...r,
    attempts: (r.succeeded ?? 0) + (r.failed ?? 0),
  });
  return {
    ...res,
    reportsOnly: count(res.current).attempts > 0,
    current: count(res.current),
    previous: count(res.previous),
    series: res.series.map(count),
  };
};
let insights = $state.raw(untrack(() => recall(spot("events")) ?? {}));
let insightErrors = $state.raw({});
const insightError = $derived(insightErrors[event] ?? null);
let insightRetries = $state(0);
let data = $state.raw(untrack(() => recall(spot("overview"))));
let integration = $state.raw(null);
let supported = $state(true);
let overviewError = $state(null);
let retries = $state(0);

const eventsHref = (filters) =>
  pageHref(
    `/keys/${siteKey}/events?${eventsQuery(filterQuery([...filters, `range:${insightRange}`]))}`,
  );

const loadOverview = (quiet = false) => {
  const want = `${range}:${retries}`;
  const asked = range;
  const key = spot("overview");
  const known = recall(key);
  if (known) {
    data = known;
    riskRange = asked;
  }
  return api(
    "GET",
    `/keys/${siteKey}/accounts/overview${qs({ range, only: "risk" })}`,
  ).then((r) => {
    if (want !== `${range}:${retries}`) return;
    if (quiet && (!r || r.error)) return;
    overviewError = r?.error ? r.error : null;
    data = r?.error ? null : r;
    riskRange = asked;
    keep(key, data);
  });
};

const loadInsights = (quiet = false) => {
  const want = `${range}:${insightRetries}`;
  const asked = range;
  const key = spot("events");
  const known = recall(key);
  if (known) {
    insights = known;
    insightRange = asked;
  }
  return Promise.all(
    EVENTS.map(([id]) =>
      api(
        "GET",
        `/keys/${siteKey}/accounts/insight${qs({ range, event: id })}`,
      ),
    ),
  ).then((res) => {
    if (want !== `${range}:${insightRetries}`) return;
    if (quiet && res.some((r) => !r || r.error)) return;
    insightErrors = Object.fromEntries(
      EVENTS.flatMap(([id], i) =>
        !res[i] || res[i].error
          ? [[id, res[i]?.error ?? "The server didn't answer"]]
          : [],
      ),
    );
    insightRange = asked;
    insights = Object.fromEntries(
      EVENTS.flatMap(([id], i) =>
        res[i] && !res[i].error ? [[id, countReports(res[i])]] : [],
      ),
    );
    keep(key, Object.keys(insightErrors).length ? null : insights);
  });
};

$effect(() => {
  range;
  retries;
  untrack(loadOverview);
});
$effect(() => {
  range;
  insightRetries;
  untrack(loadInsights);
});
$effect(() => {
  let refreshing = false;
  const timer = setInterval(async () => {
    if (refreshing || document.visibilityState !== "visible") return;
    refreshing = true;
    await Promise.allSettled([loadOverview(true), loadInsights(true)]);
    refreshing = false;
  }, LIVE_MS);
  return () => clearInterval(timer);
});

api("GET", "/about").then((r) => {
  supported = r?.runtime !== "cloudflare-workers";
});
let integrationSettled = $state(false);
requestAnimationFrame(() =>
  setTimeout(() => {
    integrationSettled = true;
  }, 400),
);
$effect(() =>
  onNewer(() => {
    loadOverview(true);
    loadInsights(true);
  }),
);

const loadIntegration = () =>
  api("GET", `/keys/${siteKey}/accounts/integration`).then((r) => {
    if (r?.checks) integration = r;
    integrationSettled = true;
  });
loadIntegration();
const observing = $derived(integration?.mode === "observe");
let recorded = $state.raw(null);
$effect(() => {
  const asked = range;
  if (!observing) return;
  recordedOnly(siteKey, asked).then((r) => {
    if (asked !== range) return;
    recorded = r && { ...r, long: RANGES.find((x) => x.id === asked)?.long };
  });
});
$effect(() => {
  retries;
  api("GET", `/keys/${siteKey}/review${qs({ range: "all", limit: 0 })}`).then(
    (r) => {
      reviewFailed = typeof r?.total !== "number";
      if (!reviewFailed) setWaiting(siteKey, r.total);
    },
  );
});

const rangeInfo = $derived(RANGES.find((r) => r.id === insightRange));
const riskLong = $derived(RANGES.find((r) => r.id === riskRange)?.long);
const noun = $derived(event === "login" ? "logins" : "signups");
const insight = $derived(insights[event] ?? null);
const attempt = $derived([
  "type:account",
  insight?.reportsOnly ? `action:${event}` : `action:${event}:attempt`,
]);
const risk = $derived(data?.risk);
const scoresOf = (r) => ({ ato: r.risk_ato, abuse: r.risk_abuse, bot: r.bot });
const riskUsers = $derived(risk?.users ?? []);
const shownUsers = $derived(riskUsers.slice(0, 6));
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
const retry = () => {
  insightRetries++;
  retries++;
};
const wouldHave = $derived.by(() => {
  if (!recorded) return "";
  const { denied, asked, long } = recorded;
  const parts = [
    denied && `blocked ${compact(denied)}`,
    asked && `asked for a code on ${compact(asked)}`,
  ].filter(Boolean);
  return parts.length
    ? `In ${long} it would have ${parts.join(" and ")} ${denied + asked === 1 ? "event" : "events"}.`
    : `They wouldn't have stopped anything in ${long}.`;
});
const parts = $derived(
  insight?.reportsOnly
    ? [
        ["succeeded", "Succeeded", "var(--chart-3)"],
        ["failed", "Failed", "var(--destructive)"],
      ]
    : [
        ["allowed", "Allowed", "var(--chart-3)"],
        ["challenged", "Asked for a code", "var(--warning)"],
        ["denied", "Blocked", "var(--destructive)"],
      ],
);

const chart = $derived.by(() => {
  if (!insight?.range) return null;
  return {
    bucket: insight.range.bucket,
    series: fillBins(insight.series, insight.range, KEYS),
  };
});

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
    rows: both.signals?.map((s) => ({ value: s.v, n: s.n })),
    name: (r) => signalName(r.value),
    countLabel: "Attempts",
    empty: `No signals fired on login or signup attempts in ${rangeInfo.long}.`,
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
    name: (r) => ruleLabel(r.value),
    risk: true,
    riskLabel: "Blocked",
    countLabel: "Attempts",
    empty: `No rule matched a login or signup attempt in ${rangeInfo.long}.`,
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
    field: "flag",
    rows: both.methods?.map((m) => ({
      value: m.v,
      n: m.attempts || (m.succeeded ?? 0) + (m.failed ?? 0),
      blocked: m.failed,
      reported: !m.attempts,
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

const listHref = ({ value, reported }) => {
  if (topList.id === "signals")
    return pageHref(
      `/keys/${siteKey}/signals/${value.slice(value.indexOf(":") + 1)}`,
    );
  const filter = topList.id === "methods" ? `method:${value}` : value;
  const steps =
    topList.id === "reasons"
      ? ["failed"]
      : reported
        ? ["succeeded", "failed"]
        : ["attempt"];
  const tree = {
    $and: [
      value
        ? { field: topList.field, op: "eq", value: filter }
        : { field: topList.field, op: "exists", value: false },
      {
        $or: EVENTS.flatMap(([id]) =>
          steps.map((step) => ({
            field: "action",
            op: "starts",
            value: `${id}:${step}`,
          })),
        ),
      },
    ],
  };
  const query = toQuery([
    ["tree", JSON.stringify(tree)],
    ["range", insightRange],
  ]);
  return pageHref(`/keys/${siteKey}/events?${eventsQuery(query)}`);
};
</script>

{#snippet usersAside()}
  <a href={pageHref(`/keys/${siteKey}/users?preset=risky`)} class="-me-2 inline-flex h-8 items-center rounded-md px-2 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground">All risky users</a>
{/snippet}

{#snippet loadFailed(what)}
  <div class="flex items-center justify-between gap-3 text-sm text-muted-foreground" role="status">
    <p class="min-w-0 flex-1 text-pretty">Couldn't load {what}. {overviewError.replace(/\.+$/, "")}.</p>
    <Button size="sm" variant="secondary" onclick={() => retries++}>Try again</Button>
  </div>
{/snippet}

{#snippet integrationAside()}
  <CopyButton text={integration.prompt} variant="ghost" size="sm">
    {#snippet children(copied)}<span>{copied ? "Copied" : "Copy prompt for your agent"}</span>{/snippet}
  </CopyButton>
{/snippet}

{#snippet integrationPanel()}
  <InsightCard title="Account integration" aside={integrationAside}>
    {#if !integration.ready}
      <p class="max-w-2xl text-sm text-pretty text-muted-foreground">Paste this prompt into a coding agent to set up account checks for this key.</p>
    {/if}
      <EntityList size={integration.checks.length}>
        {#each integration.checks as c (c.id)}
          {@const [label, icon, color] = STATUS[c.status] ?? STATUS.waiting}
          <EntityRow primary={c.title} secondary={c.fix} title={c.fix || c.title}>
            {#snippet lead()}<Icon name={icon} size={16} class="shrink-0 {color}" />{/snippet}
            {#snippet end()}<span class="w-24 shrink-0 text-end text-xs {color}">{label}</span>{/snippet}
          </EntityRow>
        {/each}
      </EntityList>
  </InsightCard>
{/snippet}

{#snippet footer()}<Button variant="ghost" size="sm" class="-me-2 pe-2" href={eventsHref(attempt)}>View {noun}<Icon name="right" size={13} /></Button>{/snippet}

{#snippet userHead()}
                <div class="flex min-h-7 items-center gap-3 border-b border-border text-xs text-muted-foreground" aria-hidden="true">
                  <span class="flex-1">User</span>
                  {#each USER_COLS as [label, , css] (label)}<span class="shrink-0 text-end {css}">{label}</span>{/each}
                  <span class="ms-3 w-24 shrink-0">Risk</span>
                </div>
{/snippet}

{#snippet blank(n)}<div aria-busy="true" style:height="{n * 2.75}rem"></div>{/snippet}

<PageHeader title="Insights">
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} onchange={(r) => (range = r)} />
  {/snippet}
</PageHeader>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-5">
  {#if !supported}
    <Empty art="people" title="Account checks need Valkey or Redis">
      The Workers build doesn't run them. Run capd on Bun instead.
    </Empty>
  {:else if !integrationSettled}
    <div class="h-dvh" aria-busy="true"></div>
  {:else if fresh}
    <AccountsScene prompt={integration?.prompt} />
  {:else}
    {#if observing}
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-popover py-2 ps-4 pe-2 text-[13px]" role="status">
        <p class="min-w-0 flex-1 basis-72 leading-5 text-pretty"><span class="font-medium">Cap is only recording its account checks.</span> <span class="text-muted-foreground tabular-nums">{wouldHave || "\u00a0"}</span></p>
        <Button size="sm" href={pageHref(`/keys/${siteKey}/account-settings`)}>Account protection</Button>
      </div>
    {:else if integration && !integration.ready}
      <p class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-pretty text-muted-foreground">
        <span class="min-w-0 flex-1">{pending.length} integration {pending.length === 1 ? "check isn't" : "checks aren't"} passing, so some numbers may be missing.</span>
        <Button size="sm" onclick={() => document.getElementById("integration")?.scrollIntoView({ block: "start" })}>Review checks</Button>
      </p>
    {/if}

    <Threats login={insights.login} signup={insights.signup} {risk} error={Object.values(insightErrors)[0] ?? overviewError} onretry={retry} {siteKey} range={insightRange} rangeLong={rangeInfo.long} {eventsHref} {waiting}>
      <div class="flex h-full min-w-0 flex-col gap-5">
        <div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
          {#if insight}
            <span class="text-base/8 text-muted-foreground max-sm:basis-full"><span class="font-medium text-foreground tabular-nums">{compact(insight.current.attempts)}</span> {noun}</span>
          {:else if !insightError}
            <span class="block h-8 max-sm:basis-full" aria-hidden="true"></span>
          {/if}
          <SlidingTabs label="Chart" tabs={EVENTS.map(([id, text]) => ({ id, label: text }))} flat bind:value={event} pillClass="rounded-lg bg-muted" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-me-1.5 ms-auto max-sm:ms-0" />
        </div>
        <div class="flex min-w-0 flex-col gap-2">
          {#if insightError && !chart}
            <div class="flex h-50 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground" role="status">
              <p class="text-pretty">Couldn't load {noun}. {insightError.replace(/\.+$/, "")}.</p>
              <Button size="sm" variant="secondary" onclick={retry}>Try again</Button>
            </div>
          {:else if !chart}
            <div class="h-50" aria-busy="true"></div>
          {:else}
                {#if !chart.series.some((s) => s.attempts)}
                  <div class="flex h-50 flex-col items-center justify-center gap-1 text-center text-sm text-muted-foreground">
                    <p>No {noun} in {rangeInfo.long}.</p>
                    {#if event === "signup"}<p class="max-w-sm text-pretty">Signups show up once your server reports signups with the account.</p>{/if}
                  </div>
                {:else}
                  <BarChart bins={chart.series} {parts} bucket={chart.bucket} height={176} clip label="{event === 'login' ? 'Logins' : 'Signups'} over time" onpick={(from, to) => drill([...attempt, `window:${from}-${to}`, `range:${insightRange}`])} {footer} />
                {/if}
          {/if}
        </div>
      </div>
    </Threats>

    <div {@attach holdPlace} class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] {listLimit > 7 ? 'items-start' : ''}">
      <InsightCard title="Users at risk" aside={usersAside}>
          {#if overviewError && !risk}
            {@render loadFailed("risky users")}
          {:else if !risk}
            <div class="@container">{@render userHead()}{@render blank(5.7)}</div>
          {:else}
            <div class="@container flex min-w-0 flex-col">
              {#if riskUsers.length}
                {@render userHead()}
              {/if}
              <EntityList size={riskUsers.length} empty="No user reached a score of {risk.threshold} in {riskLong}." class="[&>li]:min-h-11">
                {#each shownUsers as u (u.account)}
                  <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account, u.name)} title="{userName(u.label, u.account, u.name)}, {u.account}">
                    {#snippet lead()}<Avatar text={u.label} account={u.account} src={u.avatar} />{/snippet}
                    {#snippet end()}
                      {#each USER_COLS as [label, value, css, tone] (label)}
                        {@const v = value(u)}
                        <span class="shrink-0 text-end text-[13px] tabular-nums {css} {v === 0 ? 'text-faint-foreground' : (tone ?? '')}"><span class="sr-only">{label} </span>{typeof v === "number" ? compact(v) : v}</span>
                      {/each}
                      <TopRisk scores={scoresOf(u)} class="ms-3" />
                    {/snippet}
                  </EntityRow>
                {/each}
              </EntityList>
            </div>
          {/if}
      </InsightCard>

      <aside class="grid min-w-0" aria-label="Signals and rules">
        <InsightCard title="Top {topList.label.toLowerCase()}">
          {#snippet tabs()}
            <SlidingTabs label="Top lists" tabs={lists.map((l) => ({ id: l.id, label: l.label }))} flat bind:value={topTab} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-2.5 py-1.5 text-sm font-medium" class="-ms-3 self-center" />
          {/snippet}
          {#if Object.keys(insightErrors).length && !topList.rows}
            <div role="status" class="flex items-center justify-between gap-3 text-sm text-muted-foreground"><span class="min-w-0 flex-1 text-pretty">Couldn't load {topList.label.toLowerCase()}. {String(Object.values(insightErrors)[0]).replace(/\.+$/, "")}.</span><Button size="sm" variant="secondary" onclick={() => insightRetries++}>Try again</Button></div>
          {:else if topList.rows}
            <div class="-mt-1 flex min-w-0 flex-col">
              {#if topList.rows.length}<div class="flex min-h-7 items-center justify-between border-b border-border text-xs text-muted-foreground"><span>{topList.column}</span><span>{topList.countLabel}</span></div>{/if}
              <EntityList size={topList.rows.length} more={topList.rows.length - foldAt(topList.rows.length, listLimit)} onmore={() => (listLimit += 6)} empty={topList.empty}>
                {#each topList.rows.slice(0, foldAt(topList.rows.length, listLimit)) as r (r.value)}
                  <EntityRow primary={topList.name(r)} hover={topList.id === "rules" ? ["rule", r.value] : null} title={topList.name(r)} meta={topList.risk && r.blocked ? `${compact(r.blocked)} ${topList.riskLabel.toLowerCase()}` : null} count={r.n} href={listHref(r)} />
                {/each}
              </EntityList>
            </div>
          {:else}
            {@render blank(6)}
          {/if}
        </InsightCard>
      </aside>
    </div>

    {#if integration && (!integration.ready || pending.length)}
      <div id="integration" class="scroll-mt-16">{@render integrationPanel()}</div>
    {/if}
  {/if}
</div>
