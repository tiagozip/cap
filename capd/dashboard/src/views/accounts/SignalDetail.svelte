<script>
import { untrack } from "svelte";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Empty,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageHeader,
  RangePicker,
} from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { CopyButton, SlidingTabs } from "../../components/ui/index.js";
import { api, qs, spanOf } from "../../lib/api.js";
import { ruleLabel } from "../../lib/catalog.svelte.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import { app, go, pageHref } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { signalName } from "../explore/fields.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import { ACTION_LABELS } from "../rules/rules.js";
import ActionsChart from "./ActionsChart.svelte";
import Avatar from "./Avatar.svelte";
import { openBlock } from "./blocking.svelte.js";
import CustomSignalEditor from "./CustomSignalEditor.svelte";
import { editorLists, loadCustomSignals } from "./custom-signals.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { pointer } from "./directory.js";
import EntityList from "./entity/EntityList.svelte";
import EntityRow from "./entity/EntityRow.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import InsightCard from "./InsightCard.svelte";
import IpRows from "./IpRows.svelte";
import ProfileEvents from "./ProfileEvents.svelte";
import { ahead, early, holdPlace, keep, recall } from "./place.js";
import {
  deviceName,
  drill,
  foldAt,
  RANGES,
  topScore,
  userName,
} from "./profile.js";
import { rangeIn, rangeLong, setAccountRange } from "./range.svelte.js";
import SignalTuning from "./SignalTuning.svelte";

const siteKey = app.key.siteKey;
const name = app.route.id;
const path = `/keys/${siteKey}/signals/${encodeURIComponent(name)}`;
let range = $state(rangeIn(RANGES));
$effect(() => setAccountRange(range));
let data = $state(untrack(() => recall(`${path}|${range}`)));
let held = $state(untrack(() => range));
const listedAs = recall(
  `signals|${siteKey}|${untrack(() => range)}`,
)?.signals?.find((s) => s.id === name || s.flag === name);
let missing = $state(false);
let failed = $state(null);
let quality = $state(null);
let editing = $state(false);
let lists = $state([]);
let loadSeq = 0;

const load = async () => {
  const asked = ++loadSeq;
  const key = `${path}|${range}`;
  const known = recall(key);
  if (known) {
    data = known;
    held = range;
  }
  const want = range;
  const r = (await early(key)) ?? (await api("GET", `${path}${qs({ range })}`));
  if (asked !== loadSeq) return;
  if (r?.flag) {
    keep(key, r);
    data = r;
    held = want;
    missing = false;
    failed = null;
  } else if (r?.error === "Signal not found") {
    keep(key, null);
    held = want;
    missing = true;
  } else {
    failed = r?.error ?? "Couldn't load this signal";
    missing = false;
    if (held !== want) data = null;
    if (data) toast(failed, "error");
  }
};

$effect(() => {
  range;
  untrack(load);
});

const { rest, leave } = pointer();
const peekRange = (r) =>
  r && r !== range
    ? rest(() => ahead(`${path}|${r}`, `${path}${qs({ range: r })}`))
    : leave();

let without = $state(null);
let tested = $state(false);
let testSeq = 0;
const testWithout = async () => {
  const asked = ++testSeq;
  const res = await api("GET", `${path}/backtest${qs({ range, off: "true" })}`);
  if (asked !== testSeq) return;
  without = res?.risky ? res : null;
  tested = true;
};
$effect(() => {
  range;
  untrack(testWithout);
});
const reload = () => Promise.all([load(), testWithout()]);

$effect(() => {
  api("GET", `/keys/${siteKey}/review/quality`).then((r) => {
    if (r && !r.error) quality = r;
  });
});

const review = $derived(data && quality?.signals?.[data.flag]);
const reviewedN = $derived((review?.fraud ?? 0) + (review?.legit ?? 0));
const custom = $derived(data?.custom ?? null);

const createRule = () => {
  ruleDraft.rule = {
    name: `${data.name} detected`.slice(0, 80),
    enabled: true,
    match: "all",
    action: "challenge",
    conditions: [{ field: "account_signal", op: "has", value: data.id }],
  };
  go(`/keys/${siteKey}/account-settings?section=rules`);
};

const blockAll = (entity) =>
  openBlock({
    siteKey,
    action: "block",
    entity,
    filter: {
      $and: [
        { field: "type", op: "eq", value: "account" },
        { field: "flag", op: "eq", value: data.flag },
      ],
    },
    range: spanOf(range),
    note: `Fired ${data.name}`,
    onapplied: load,
  });

const editCustom = async () => {
  editing = true;
  const res = await editorLists();
  if (res.error) return toast(res.error, "error");
  lists = res;
};

async function saveCustom(draft) {
  const res = await api(
    "PUT",
    `/keys/${siteKey}/custom-signals/${custom.id}`,
    draft,
  );
  if (!res?.success) return res ?? { error: "Couldn't save this signal" };
  editing = false;
  toast("Signal saved");
  await loadCustomSignals(siteKey);
  reload();
  return res;
}

async function removeCustom() {
  const ok = await confirm({
    title: `Delete ${custom.name}?`,
    message:
      "New events stop getting this signal and rules that check it stop matching. Past events keep it.",
    confirmText: "Delete signal",
    danger: true,
  });
  if (!ok) return;
  const res = await api(
    "DELETE",
    `/keys/${siteKey}/custom-signals/${custom.id}`,
  );
  if (!res?.success) return toast(res?.error || "Couldn't delete it", "error");
  toast("Signal deleted");
  await loadCustomSignals(siteKey);
  go(`/keys/${siteKey}/account-settings?section=checks`);
}

const long = $derived(rangeLong(held));
const rangeFilter = $derived(`range:${held}`);
const explore = () => drill([`flag:${data.flag}`, rangeFilter]);
const signalHref = (s) => pageHref(`/keys/${siteKey}/signals/${s.id}`);
const SHOWN = 8;
let whoTab = $state("users");
let whoAll = $state(false);
let relTab = $state("rules");
let relatedAll = $state(false);
$effect(() => {
  relTab;
  relatedAll = false;
});
const fired = $derived(data?.totals.events ?? 0);
const weights = $derived(
  data
    ? [
        ["Takeover", data.weights.takeover],
        ["Abuse", data.weights.abuse],
        ["Bot", data.weights.bot],
      ]
    : [],
);
const effect = $derived.by(() => {
  if (!data) return "";
  const raised = weights.filter(([label, w]) => w && label !== "Bot");
  if (!raised.length && data.weights.bot)
    return `It raises the bot score on top of the widget's own reading. It doesn't change takeover or abuse.`;
  if (!raised.length)
    return data.turnsOn
      ? `It doesn't change a score itself. It turns on ${data.turnsOn.name}, which does.`
      : "It doesn't change a score. Rules can still match on it.";
  const [label, w] = raised.reduce((a, b) => (b[1] > a[1] ? b : a));
  return `On its own it sets ${label.toLowerCase()} to ${w}.`;
});
const facts = $derived(
  data
    ? [
        fired &&
          (!tested || without?.accounts) && [
            "Risky only because of it",
            without ? nf.format(without.risky.removed) : "",
            without &&
              `Without it, ${nf.format(without.risky.removed)} of ${nf.format(without.accounts)} accounts would score below ${without.threshold}`,
          ],
        reviewedN && [
          "Marked fraud in 90 days",
          `${Math.round((review.fraud / reviewedN) * 100)}%`,
          `${nf.format(review.fraud)} fraud and ${nf.format(review.legit)} safe`,
        ],
      ].filter(Boolean)
    : [],
);
const share = (n) => {
  const p = (n / Math.max(fired, 1)) * 100;
  return p >= 1 ? `${Math.round(p)}%` : "<1%";
};
const outcome = (u) =>
  u.blocked
    ? ["Blocked", "text-destructive"]
    : u.challenged
      ? ["Asked for a code", "text-warning-ink"]
      : u.failed
        ? [`${compact(u.failed)} failed`, "text-destructive"]
        : ["Allowed", "text-muted-foreground"];
const removedName = (p) =>
  ruleLabel(p.id) === p.id ? `${p.id}, removed` : "Deleted rule";
const matchedText = (p) =>
  [
    p.denied && `${compact(p.denied)} blocked`,
    p.challenged && `${compact(p.challenged)} asked for a code`,
  ]
    .filter(Boolean)
    .join(", ") || null;
const ringsVary = (list) => {
  const tops = list.map((x) => topScore(x.scores)[1] ?? 0);
  return tops.length > 1 && Math.max(...tops) - Math.min(...tops) >= 10;
};
const whoTabs = $derived(
  data
    ? [
        { id: "users", text: "Users", count: data.totals.users },
        { id: "devices", text: "Devices", count: data.totals.devices },
        { id: "ips", text: "IPs", count: data.totals.ips },
        { id: "countries", text: "Countries", count: data.countries.length },
        { id: "networks", text: "Networks", count: data.networks.length },
      ].filter((t) => t.id === "users" || t.count)
    : [],
);
const whoLists = $derived(
  data
    ? {
        users: data.users,
        devices: data.devices,
        ips: data.ips,
        countries: data.countries,
        networks: data.networks,
      }
    : {},
);
const whoShown = (id) => {
  const list = whoLists[id] ?? [];
  const folds =
    !(whoAll && id === whoTab) && foldAt(list.length, SHOWN) < list.length;
  return {
    rows: folds ? list.slice(0, SHOWN) : list,
    loaded: list.length,
    total: Math.max(whoTabs.find((t) => t.id === id)?.count ?? 0, list.length),
    folds,
  };
};
const relTabs = $derived(
  data
    ? [
        [
          "rules",
          "Rules",
          data.policies.using.length + data.policies.matched.length,
        ],
        ["together", "Seen with", data.together.length],
        ["turnedOnBy", "Turned on by", data.turnedOnBy.length],
        ["eventTypes", "Event types", data.eventTypes.length],
      ]
        .filter(([id, , n]) => n || id === "rules")
        .map(([id, text, count]) => ({ id, text, count }))
    : [],
);
const relShown = $derived(
  relTabs.some((t) => t.id === relTab) ? relTab : relTabs[0]?.id,
);
const userRings = $derived(ringsVary(data?.users ?? []));
const userOutcomes = $derived(
  new Set(whoShown("users").rows.map((u) => outcome(u)[0])).size > 1,
);
const deviceRings = $derived(ringsVary(data?.devices ?? []));
</script>

<PageHeader title={data?.name ?? listedAs?.name ?? signalName(`signal:${name}`)} back={{ href: pageHref(`/keys/${siteKey}/account-settings?section=checks`), label: "Account protection" }}>
  {#snippet meta()}
    {#if data?.override?.off || custom?.enabled === false}<span class="text-muted-foreground max-sm:hidden" role="status">Turned off</span>{/if}
  {/snippet}
  {#snippet actions()}
    <RangePicker value={range} ranges={RANGES} dates onpeek={peekRange} onchange={(r) => (range = r)} />
      <Menu width="w-64">
        {#snippet trigger(props)}
          <Button onpointerenter={() => custom && editorLists()} onfocus={() => custom && editorLists()} {...props} disabled={!data} size="md" class="pe-3 max-sm:px-2 @max-2xl/header:px-2" aria-label="Actions"><span class="max-sm:hidden @max-2xl/header:hidden">Actions</span><Icon name="down" size={14} class="text-muted-foreground max-sm:hidden @max-2xl/header:hidden" /><Icon name="more" size={16} class="hidden max-sm:block @max-2xl/header:block" /></Button>
        {/snippet}
        {#if custom}
          <MenuItem needs="accounts" icon="edit" onselect={editCustom}>Edit signal</MenuItem>
          <MenuItem needs="accounts" icon="trash" danger onselect={removeCustom}>Delete signal</MenuItem>
          <MenuSeparator />
        {/if}
        <MenuLabel>Block everyone it fired on</MenuLabel>
        <MenuItem needs="accounts" disabled={!fired} onselect={() => blockAll("user")}>Block users</MenuItem>
        <MenuItem needs="accounts" disabled={!fired} onselect={() => blockAll("device")}>Block devices</MenuItem>
        <MenuItem needs="accounts" disabled={!fired} onselect={() => blockAll("ip")}>Block IPs</MenuItem>
      </Menu>
  {/snippet}
</PageHeader>

{#snippet tabLabel(tab)}{tab.text}<span class="ms-1.5 font-normal text-muted-foreground tabular-nums">{compact(tab.count)}</span>{/snippet}

{#snippet whoList(id)}
  {@const { rows, loaded, total, folds } = whoShown(id)}
  {#if id === "users"}
                  <EntityList size={rows.length} more={loaded - rows.length} onmore={() => (whoAll = true)} empty="These events didn't name a user.">
                    {#each rows as u (u.account)}
                      {@const [word, tone] = outcome(u)}
                      <EntityRow href={pageHref(`/keys/${siteKey}/users/${u.account}`)} primary={userName(u.label, u.account)} title="{userName(u.label, u.account)}, {u.account}" scores={userRings ? u.scores : null}>
                        {#snippet lead()}<Avatar text={u.label} account={u.account} />{/snippet}
                        {#snippet end()}
                          {#if userOutcomes}<span class="w-28 shrink-0 text-end text-xs whitespace-nowrap max-sm:w-auto {tone}">{word}</span>{/if}
                          <span class="w-14 shrink-0 text-end text-xs text-muted-foreground tabular-nums max-sm:hidden" title={new Date(u.last).toLocaleString(locale)}>{ago(u.last)}</span>
                          <span class="w-20 shrink-0 text-end text-xs text-muted-foreground tabular-nums">{nf.format(u.n)} {u.n === 1 ? "event" : "events"}</span>
                        {/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else if id === "devices"}
                  <EntityList size={rows.length} more={loaded - rows.length} onmore={() => (whoAll = true)} empty="These events didn't carry a device ID.">
                    {#each rows as d (d.fp)}
                      <EntityRow href={pageHref(`/keys/${siteKey}/devices/${d.fp}`)} primary={pawName(d.fp)} title="Device {d.fp}, {deviceName(d)}" secondary="{compact(d.users)} {d.users === 1 ? 'user' : 'users'}, {ago(d.last)}" meta="{nf.format(d.n)} {d.n === 1 ? 'event' : 'events'}" scores={deviceRings ? d.scores : null}>
                        {#snippet lead()}<DeviceIcon device={d} />{/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else if id === "ips"}
                  <IpRows ips={rows} more={loaded - rows.length} onmore={() => (whoAll = true)} />
                {:else if id === "countries"}
                  <EntityList size={rows.length} more={loaded - rows.length} onmore={() => (whoAll = true)} empty="These events didn't carry a location.">
                    {#each rows as c (c.v)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `country:${c.v}`, rangeFilter])} primary={countryName(c.v) || c.v} secondary="{compact(c.users)} {c.users === 1 ? 'user' : 'users'}" meta="{compact(c.n)} events">
                        {#snippet lead()}
                          <span class="grid w-4 shrink-0 place-items-center">{#if flagUrl(c.v)}<img src={flagUrl(c.v)} alt="" width="16" height="12" class="h-3 w-4 rounded-[2px] object-cover" />{/if}</span>
                        {/snippet}
                      </EntityRow>
                    {/each}
                  </EntityList>
                {:else}
                  <EntityList size={rows.length} more={loaded - rows.length} onmore={() => (whoAll = true)} empty="These events didn't carry a network.">
                    {#each rows as n (n.asn)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `asn:${n.asn}`, rangeFilter])} hover={["network", n.asn, { known: n }]} primary={n.org ?? `AS${n.asn}`} secondary={[n.org && `AS${n.asn}`, n.country && (countryName(n.country) || n.country), `${compact(n.users)} ${n.users === 1 ? "user" : "users"}`].filter(Boolean).join(", ")} meta="{compact(n.n)} events" />
                    {/each}
                  </EntityList>
                {/if}
                {#if total > loaded && !folds}
                  <div class="mt-1 mb-1.5 -ms-2.5 flex flex-wrap items-center gap-1">
                    <Button size="sm" variant="ghost" class="pe-2" onclick={explore}>See all {nf.format(total)} in Events<Icon name="right" size={13} /></Button>
                  </div>
                {/if}
{/snippet}

{#snippet tabStrip(list, set, value)}
  <SlidingTabs label="List" tabs={list.map((t) => ({ ...t, label: tabLabel }))} flat {value} onChange={set} pillClass="rounded-lg bg-background" activeTabClass="text-foreground" tabClass="rounded-lg px-3 py-1.5 text-sm font-medium" class="-ms-3 self-center max-w-[calc(100%+0.75rem)] gap-x-1 overflow-x-auto [scrollbar-width:none]" />
{/snippet}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-5 pb-16 md:px-5">
  {#if missing}
    <Empty art="signals" title="Cap doesn't have this signal">
      "{name}" isn't a signal or account reason Cap knows about.
      {#snippet action()}<Button href={pageHref(`/keys/${siteKey}/account-settings?section=checks`)}>Show all checks</Button>{/snippet}
    </Empty>
  {:else if failed && !data}
    <Empty art="offline" title="Couldn't load this signal">
      {failed}
      {#snippet action()}<Button onclick={load}>Try again</Button>{/snippet}
    </Empty>
  {:else}
    <header class="flex min-h-11 flex-col gap-1 text-[13px]/5 text-muted-foreground">
      {#if data}
        {#if data.description || data.turnsOn}
          <p class="text-pretty">{data.description}{#if data.turnsOn}{data.description ? ". " : ""}Turns on <a href={signalHref(data.turnsOn)} class="text-foreground underline decoration-border underline-offset-4 outline-none focus-visible:decoration-foreground [@media(hover:hover)]:hover:decoration-foreground">{data.turnsOn.name}</a>{/if}</p>
        {/if}
        <span class="flex items-center gap-0.5"><span class="truncate" title="Signal ID">{data.id}</span><CopyButton text={data.id} label="Copy signal ID" copiedLabel="Copied signal ID" /></span>
      {/if}
    </header>

    {#if data}
      <div {@attach holdPlace} class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="flex min-w-0 flex-col gap-4">
          <InsightCard title="Events" count={fired}>
            {#if fired}
              <ActionsChart series={data.series} range={data.range} height={132} onpick={(from, to) => drill([`flag:${data.flag}`, `window:${from}-${to}`])} />
            {:else}
              <Empty art="signals" title="Not seen in {long}">
                Account events show up here once this signal fires.
                {#snippet action()}{#if range !== "all"}<Button size="sm" onclick={() => (range = "all")}>Show all time</Button>{/if}{/snippet}
              </Empty>
            {/if}
          </InsightCard>

          {#if fired}
            <InsightCard id="signalWho" title={whoTabs.find((t) => t.id === whoTab)?.text}>
              {#snippet tabs()}{@render tabStrip(whoTabs, (v) => { whoTab = v; whoAll = false; }, whoTab)}{/snippet}
              <div data-unroll class="-my-1.5 grid min-w-0 grid-cols-[minmax(0,1fr)]">
                {#each whoTabs as t (t.id)}
                  <div class="col-start-1 row-start-1 flex min-w-0 flex-col {t.id === whoTab ? '' : 'invisible'}" inert={t.id !== whoTab}>{@render whoList(t.id)}</div>
                {/each}
              </div>
            </InsightCard>
          {/if}
        </div>

        <aside class="grid min-w-0 items-start gap-4 min-[1000px]:grid-cols-2 min-[1000px]:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-1 xl:[&>*:last-child:nth-child(odd)]:col-span-1" aria-label="Weights, rules and related signals">
          <InsightCard title="Score weights">
            {#if data.tunable}
              <SignalTuning {siteKey} signal={data} range={held} rangeLong={long} {without} {tested} {facts} onsaved={reload} />
            {:else if custom}
              <StatStrip items={[{ label: "Takeover", value: data.weights.takeover ?? 0 }, { label: "Abuse", value: data.weights.abuse ?? 0 }]} />
              <Button needs="accounts" size="sm" class="self-start" onpointerenter={editorLists} onfocus={editorLists} onclick={editCustom}>Edit weights</Button>
            {:else}
              <p class="text-[13px] text-pretty text-muted-foreground">{effect}</p>
            {/if}
            {#if data.weights.bot && !data.tunable}
              <div class="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-[13px]" title="Raises the bot score on top of the widget's own reading">
                <span>Bot</span>
                <span class="font-medium tabular-nums">+{data.weights.bot}</span>
              </div>
            {/if}
            {#if facts.length && !data.tunable}
              <dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-border pt-3 text-[13px]">
                {#each facts as [label, value, title] (label)}
                  <dt class="text-muted-foreground" {title}>{label}</dt>
                  <dd class="text-end tabular-nums">{value}</dd>
                {/each}
              </dl>
            {/if}
          </InsightCard>

          <InsightCard title={relTabs.find((t) => t.id === relShown)?.text} class="[&_li_a]:whitespace-normal [&_li_a]:overflow-visible [&_li_button]:whitespace-normal [&_li_button]:overflow-visible">
              {#snippet tabs()}{@render tabStrip(relTabs, (v) => (relTab = v), relShown)}{/snippet}
              <div class="-my-1.5 flex min-w-0 flex-col">
                {#if relShown === "rules"}
                  <h3 class="pt-1.5 text-xs text-muted-foreground">Rules that check it</h3>
                  {#if data.policies.using.length}
                    <EntityList size={data.policies.using.length}>
                      {#each data.policies.using as p (p.id)}
                        <EntityRow href={pageHref(`/keys/${siteKey}/account-settings?section=rules`)} primary={p.name} hover={["rule", p.id]} secondary="{ACTION_LABELS[p.action] ?? p.action}{p.enabled ? '' : ', turned off'}" meta={p.events ? `matched ${compact(p.events)}` : "no matches"} />
                      {/each}
                    </EntityList>
                    {#if data.kind === "signal"}<Button needs="accounts" size="sm" class="mt-2 mb-1.5 self-start" onclick={createRule}>Create a rule</Button>{/if}
                  {:else}
                    <div class="flex min-h-11 items-center justify-between gap-3">
                      <p class="text-[13px] text-faint-foreground">None</p>
                      {#if data.kind === "signal"}<Button needs="accounts" size="sm" onclick={createRule}>Create a rule</Button>{/if}
                    </div>
                  {/if}
                  {#if data.policies.matched.length}
                    <h3 class="border-t border-border pt-3 text-xs text-muted-foreground">Rules that matched with it</h3>
                    <EntityList size={data.policies.matched.length}>
                      {#each data.policies.matched as p (p.id)}
                        <EntityRow onclick={() => drill([`flag:${data.flag}`, `rule:${p.id}`, rangeFilter])} primary={p.removed ? removedName(p) : p.name} hover={p.removed ? null : ["rule", p.id]} secondary={matchedText(p)} meta="{share(p.n)} of events" />
                      {/each}
                    </EntityList>
                  {/if}
                {:else if relShown === "together"}
                  <EntityList size={data.together.length} more={relatedAll ? 0 : data.together.length - foldAt(data.together.length, SHOWN)} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.together : data.together.slice(0, foldAt(data.together.length, SHOWN))) as s (s.flag)}
                      <EntityRow href={signalHref(s)} primary={s.name} title="{nf.format(s.events)} of {nf.format(fired)} events also had {s.name}" meta="{share(s.events)} of events" />
                    {/each}
                  </EntityList>
                {:else if relShown === "turnedOnBy"}
                  <EntityList size={data.turnedOnBy.length} more={relatedAll ? 0 : data.turnedOnBy.length - foldAt(data.turnedOnBy.length, SHOWN)} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.turnedOnBy : data.turnedOnBy.slice(0, foldAt(data.turnedOnBy.length, SHOWN))) as s (s.flag)}
                      <EntityRow href={signalHref(s)} primary={s.name} title={s.description ? `${s.name}: ${s.description}` : s.name} meta="{compact(s.events)} events" />
                    {/each}
                  </EntityList>
                {:else}
                  <EntityList size={data.eventTypes.length} more={relatedAll ? 0 : data.eventTypes.length - foldAt(data.eventTypes.length, SHOWN)} onmore={() => (relatedAll = true)}>
                    {#each (relatedAll ? data.eventTypes : data.eventTypes.slice(0, foldAt(data.eventTypes.length, SHOWN))) as t (t.event)}
                      <EntityRow onclick={() => drill([`flag:${data.flag}`, `action:${t.event}`, rangeFilter])} primary={t.name} meta="{compact(t.n)} events" />
                    {/each}
                  </EntityList>
                {/if}
              </div>
            </InsightCard>
        </aside>
      </div>

      {#if editing}
        <CustomSignalEditor signal={custom} {lists} onsave={saveCustom} onclose={() => (editing = false)} />
      {/if}

      {#if fired}
        <InsightCard id="signalEvents" title="Sessions">
          {#snippet aside()}
            <Button size="sm" variant="ghost" class="-me-3 pe-2" onclick={explore}>Open in Events<Icon name="right" size={13} /></Button>
          {/snippet}
          <ProfileEvents {siteKey} {path} {range} page={data.events} />
        </InsightCard>
      {/if}
    {/if}
  {/if}
</div>
