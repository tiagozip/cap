<script>
import { tick, untrack } from "svelte";
import {
  Button,
  Empty,
  Failed,
  Icon,
  Input,
  LoadError,
  More,
  RangePicker,
  Select,
  Table,
} from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { api, qs } from "../../lib/api.js";
import { durationText, unitsFrom } from "../../lib/duration.js";
import { dateFmt, fullFmt, minuteFmt } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { me } from "../../lib/me.svelte.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import { askDuration, confirm, toast } from "../../lib/ui.svelte.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import ActorIcon from "./ActorIcon.svelte";
import Detail from "./Detail.svelte";
import {
  actorDetail,
  actorName,
  entryName,
  fieldName,
  hasDetail,
  isSignIn,
  valueText,
} from "./history.js";

let {
  title,
  path,
  kinds,
  sources = [],
  keys = [],
  everywhere,
  elsewhere = "",
} = $props();

const DAY = 86_400_000;
const SHORTER = [
  { id: "24h", label: "Past day", ms: DAY },
  { id: "7d", label: "Past 7 days", ms: 7 * DAY },
  { id: "30d", label: "Past 30 days", ms: 30 * DAY },
  { id: "90d", label: "Past 90 days", ms: 90 * DAY },
];
const KEPT = [30, 90, 180, 365, 730, 0];
const daysText = (days) =>
  days % 365
    ? durationText(days * 86_400)
    : days === 365
      ? "1 year"
      : `${days / 365} years`;
const SOURCES = [
  ["api", "Any API key"],
  ["mcp", "MCP apps"],
  ["sync", "Site sync"],
  ["feed", "Ban feeds"],
  ["cap", "Cap"],
];

const asked = new URLSearchParams(app.route.query ?? "");
const askedFrom = Number(asked.get("from"));
const askedTo = Number(asked.get("to"));
const focused = asked.get("entry");
const askedActor = asked.get("actor") ?? "";

let kind = $state("");
let actor = $state(askedActor);
let key = $state("");
let range = $state("all");
let query = $state("");
let q = $state("");
let custom = $state.raw(
  askedFrom && askedTo > askedFrom ? { from: askedFrom, to: askedTo } : null,
);
const cacheKey = () =>
  `${path}${qs({ kind, actor, siteKey: key, q, range, from: custom?.from, to: custom?.to })}`;
const first = untrack(() => recall(cacheKey()));
let entries = $state.raw(first?.entries ?? null);
const placeOf = (e) =>
  e.siteKey ? e.keyName || e.siteKey : (isSignIn(e) && e.from?.ip) || elsewhere;
const anyDetail = $derived(!!entries?.some(hasDetail));
const showWhere = $derived(new Set((entries ?? []).map(placeOf)).size > 1);
let next = $state(first?.next ?? null);
let days = $state(first?.days ?? recall("/audit/days") ?? 90);
let keep = $state(untrack(() => String(days)));
let error = $state("");
let more = $state(false);
let open = $state.raw(new Set());
let seen = $state.raw(
  new Map(
    askedActor.startsWith("dashboard:")
      ? [[askedActor, { type: "dashboard", name: askedActor.slice(10) }]]
      : [],
  ),
);

const ranges = $derived([
  ...SHORTER.filter((r) => !days || r.ms < days * DAY),
  { id: "all", label: days ? `Past ${daysText(days)}` : "All time" },
]);
const keeps = $derived([
  ...[...new Set([...KEPT, days])]
    .sort((a, b) => (a || Infinity) - (b || Infinity))
    .map((d) => [String(d), d ? `Keep for ${daysText(d)}` : "Keep forever"]),
  ["custom", "Custom..."],
]);

const pickKeep = async () => {
  let wanted = Number(keep);
  if (keep === "custom") {
    const seconds = await askDuration({
      title: "Keep the audit log for",
      verb: "Save",
      units: unitsFrom(86_400),
      value: (days || 90) * 86_400,
    });
    wanted = seconds ? seconds / 86_400 : days;
  }
  const shorter = wanted && (!days || wanted < days);
  if (
    wanted === days ||
    (shorter &&
      !(await confirm({
        title: `Keep the audit log for ${daysText(wanted)}?`,
        message: `Entries older than ${daysText(wanted)} are deleted now.`,
        confirmText: "Delete older entries",
        danger: true,
      })))
  ) {
    keep = String(days);
    return;
  }
  const res = await api("PUT", "/settings/server", { auditDays: wanted });
  if (!res?.success) {
    toast(res?.error || "Couldn't save the setting", "error");
    keep = String(days);
    return;
  }
  days = remember("/audit/days", wanted);
  keep = String(wanted);
  range = "all";
  load();
};

const filtered = $derived(
  !!(kind || actor || key || q || custom || range !== "all"),
);

const actorKey = (a) =>
  a?.type === "api" && a.id
    ? `api:${a.id}`
    : a?.type === "dashboard" && a.name
      ? `dashboard:${a.name}`
      : null;

const actors = $derived([
  ["", "Anyone"],
  ...[...seen].map(([id, a]) => [id, actorName(a)]),
  ...sources,
  ...SOURCES,
]);

const where = $derived([
  ...everywhere,
  ...keys.map((k) => [k.siteKey, k.name || k.siteKey]),
]);

const accountOf = (e) =>
  e.siteKey && e.route?.includes("/review/") ? e.params?.account : null;

const span = () => {
  if (custom) return { from: custom.from, to: custom.to };
  const ms = ranges.find((r) => r.id === range)?.ms;
  return ms ? { from: Date.now() - ms } : {};
};

const read = (cursor) =>
  api(
    "GET",
    `${path}${qs({ kind, actor, siteKey: key, q, cursor, limit: 50, ...span() })}`,
  );

let ahead = null;
const readOlder = () => {
  const at = `${cacheKey()} ${next}`;
  if (ahead?.at !== at) ahead = { at, answer: read(next) };
  return ahead.answer;
};

let seq = 0;

async function load(cursor) {
  const req = ++seq;
  const at = cacheKey();
  const known = !cursor && recall(at);
  if (known) ({ entries, next } = known);
  const res = await (cursor ? readOlder() : read());
  if (cursor) ahead = null;
  if (req !== seq) return;
  if (!Array.isArray(res?.entries)) {
    error = res?.error || "The server didn't answer.";
    if (!cursor) entries = [];
    return;
  }
  error = "";
  if (res.days !== undefined && res.days !== days) {
    days = remember("/audit/days", res.days);
    keep = String(days);
  }
  entries = cursor ? [...(entries ?? []), ...res.entries] : res.entries;
  next = res.next;
  if (!cursor) remember(at, { entries: res.entries, next: res.next, days });
  const hit = !cursor && focused && entries.find((e) => e.id === focused);
  if (hit) {
    if (hasDetail(hit)) open = new Set([hit.id]);
    tick().then(() =>
      document
        .querySelector("tr[data-focused]")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  const s = new Map(seen);
  for (const e of res.entries) {
    const id = actorKey(e.actor);
    if (id && !s.has(id)) s.set(id, e.actor);
  }
  if (s.size !== seen.size) seen = s;
}

$effect(() => {
  path;
  kind;
  actor;
  key;
  q;
  range;
  custom;
  untrack(() => load());
});

let typing;
const search = (value) => {
  query = value;
  clearTimeout(typing);
  typing = setTimeout(() => {
    q = value.trim();
  }, 250);
};

const older = async () => {
  more = true;
  await load(next);
  more = false;
};

const toggle = (id) => {
  const s = new Set(open);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  open = s;
};

const MENTION =
  /(?<=\bthe list ")[^"]+(?=")|(?<=\brule ")[^"]+(?=")|\bAS\d+\b|(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d./])/g;
const pieces = ({ summary, siteKey }) => {
  const out = [];
  let from = 0;
  for (const { 0: text, index } of summary.matchAll(MENTION)) {
    const before = summary.slice(0, index);
    const named = before.endsWith('"');
    const kind = !named
      ? text.startsWith("AS")
        ? "network"
        : "ip"
      : before.endsWith('the list "')
        ? "list"
        : "rule";
    out.push(
      [before.slice(from)],
      [
        text,
        kind,
        kind === "network" ? text.slice(2) : text,
        { siteKey: siteKey || app.key?.siteKey, named },
      ],
    );
    from = index + text.length;
  }
  out.push([summary.slice(from)]);
  return out;
};

const sentence = (s) => s.replace(/^./, (c) => c.toUpperCase());

const brief = (e) => {
  const d = e.detail ?? {};
  if (isSignIn(e)) return d.reason ?? "";
  if (d.changes?.length) {
    const [c] = d.changes;
    const rest = d.changes.length - 1;
    const first =
      (c.from === null || typeof c.from !== "object") &&
      (c.to === null || typeof c.to !== "object")
        ? `${fieldName(c.field)} ${valueText(c.from)} to ${valueText(c.to)}`
        : fieldName(c.field);
    return rest ? `${first}, and ${rest} more` : first;
  }
  const total = [d.added, d.changed, d.removed].reduce(
    (n, list) => n + (list?.length ?? 0),
    0,
  );
  if (total === 1) return sentence((d.changed?.[0]?.fields ?? []).join(", "));
  const parts = [
    d.added?.length && `${d.added.length} added`,
    d.changed?.length && `${d.changed.length} changed`,
    d.removed?.length && `${d.removed.length} removed`,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (d.sample?.length) {
    const names = d.sample.slice(0, 2).map(entryName);
    const rest = (e.count ?? d.sample.length) - names.length;
    return `${names.join(", ")}${rest > 0 ? `, and ${rest.toLocaleString(locale)} more` : ""}`;
  }
  if (e.count)
    return `${e.count.toLocaleString(locale)} ${e.count === 1 ? "entry" : "entries"}`;
  return "";
};

const wordsOf = (text) =>
  text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^["']+|["',.]+$/g, ""));

const extra = (e) => {
  const text = brief(e);
  const said = new Set(wordsOf(e.summary));
  return wordsOf(text).every((w) => said.has(w)) ? "" : text;
};

const clear = () => {
  clearTimeout(typing);
  query = "";
  q = "";
  kind = "";
  actor = "";
  key = "";
  range = "all";
  custom = null;
};
</script>

{#snippet said(e)}
  {#each pieces({ ...e, summary: sentence(e.summary) }) as [text, ...hover], i (i)}{#if hover.length}<span {@attach entityHover(...hover)}>{text}</span>{:else}{text}{/if}{/each}
{/snippet}

{#snippet when()}
    <RangePicker
      value={range}
      {ranges}
      {custom}
      onchange={(id) => {
        custom = null;
        range = id;
      }}
      oncustom={(c) => (custom = { from: c.from, to: c.to })}
    />
{/snippet}

{#if title}
  <div class="mb-1 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
    <h2 class="text-xl font-semibold tracking-tight whitespace-nowrap">{title}</h2>
    <div class="flex items-center gap-2">
      {@render when()}
      {#if me.admin}<Select size="sm" aria-label="How long to keep the audit log" options={keeps} bind:value={keep} onchange={pickKeep} />{/if}
    </div>
  </div>
{/if}

<div>
  <div class="grid min-h-12 grid-cols-2 items-center gap-2 py-2 sm:flex px-1" role="group" aria-label="Filter changes">
    <label class="sr-only" for="audit-kind">Kind of change</label>
    <Select id="audit-kind" size="sm" class="w-full sm:w-40" options={kinds} bind:value={kind} />
    <label class="sr-only" for="audit-actor">Made by</label>
    <Select id="audit-actor" size="sm" class="w-full sm:w-44" options={actors} bind:value={actor} />
    {#if keys.length > 1}
      <label class="sr-only" for="audit-key">Key</label>
      <Select id="audit-key" size="sm" class="w-full sm:w-44" options={where} bind:value={key} />
    {/if}
    <label class="block sm:ms-auto sm:w-56 {keys.length > 1 ? '' : 'max-sm:col-span-2'}">
      <span class="sr-only">Search the log</span>
      <Input type="search" size="sm" icon="search" placeholder="Search log" autocomplete="off" data-page-search value={query} oninput={(e) => search(e.currentTarget.value)} />
    </label>
    {#if !title}{@render when()}{/if}
  </div>
</div>

{#if entries && error && !entries.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Failed what="the audit log" error={error} onretry={() => load()} />
  </div>
{:else if entries && !entries.length}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art={filtered ? "search" : "history"} variant={filtered ? "filtered" : "page"} title={filtered ? "No results" : "No changes yet"}>
      {#snippet action()}{#if filtered}<Button size="sm" onclick={clear}>Clear filters</Button>{/if}{/snippet}
    </Empty>
  </div>
{:else}
  <div aria-busy={!entries} class="log inset">
  <More more={!!next} roll={false} busy={more} label="Show older changes" onmore={older} onpointerenter={readOlder} onfocus={readOlder}>
  <Table flush>
    <TableHeader class="sr-only">
      <TableRow>
        <TableHead>Time</TableHead>
        <TableHead>What happened</TableHead>
        {#if anyDetail}<TableHead>Details</TableHead>{/if}
      </TableRow>
    </TableHeader>
    <TableBody>
      {#each entries ?? [] as e (e.id)}
        {@const expandable = hasDetail(e)}
        {@const expanded = open.has(e.id)}
        {@const note = extra(e)}
        {@const place = placeOf(e)}
        {@const account = accountOf(e)}
        <TableRow
          data-focused={e.id === focused || undefined}
          data-state={e.id === focused ? "selected" : undefined}
          class="{expandable ? 'cursor-pointer' : 'hover:bg-transparent!'}"
          onclick={expandable ? (ev) => ev.target.closest("dl, a") || toggle(e.id) : undefined}
        >
          <TableCell class="h-auto! py-2.5! whitespace-nowrap text-muted-foreground tabular-nums">
            <time datetime={new Date(e.at).toISOString()} title={fullFmt.format(new Date(e.at))}>{dateFmt.format(e.at)}, {minuteFmt.format(e.at)}</time>
          </TableCell>
          <TableCell class="w-full max-w-0 h-auto! py-2.5! whitespace-normal">
            <span class="me-2 text-pretty [overflow-wrap:anywhere]">{@render said(e)}</span>
            {#if note && !expanded}<span class="me-2 text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{note}</span>{/if}
            {#if account}<a href={pageHref(`/keys/${e.siteKey}/users/${account}`)} class="rounded-sm text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" {@attach entityHover("user", account, { siteKey: e.siteKey })}>Open user</a>{/if}
            <span class="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <ActorIcon actor={e.actor} />
              <span class="truncate" title={actorDetail(e.actor)}>{[actorName(e.actor), showWhere && place, e.actor?.device].filter(Boolean).join(", ")}</span>
            </span>
            {#if expandable}
              <Unfold open={expanded} id="audit-detail-{e.id}" class="cursor-auto pt-2 pb-1">
                <Detail detail={e.detail ?? {}} from={e.from} actor={e.actor} />
              </Unfold>
            {/if}
          </TableCell>
          {#if anyDetail}
            <TableCell class="h-auto! py-2.5!">
              {#if expandable}
                <button
                  type="button"
                  class="relative -my-[3px] -me-1.5 flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
                  aria-expanded={expanded}
                  aria-controls="audit-detail-{e.id}"
                  aria-label="{expanded ? 'Hide' : 'Show'} details"
                  onclick={(ev) => {
                    ev.stopPropagation();
                    toggle(e.id);
                  }}
                >
                  <Icon name="down" size={14} class="chevron {expanded ? 'rotate-180' : ''}" />
                </button>
              {/if}
            </TableCell>
          {/if}
        </TableRow>
      {/each}
    </TableBody>
  </Table>
  </More>
  {#if error}<LoadError what="older changes" class="px-4 md:px-5" message={error} onretry={() => load(next)} />{/if}
  </div>
{/if}

<style>
  .log {
    --edge: 1rem;
    --end: 1rem;
  }
  @media (min-width: 48rem) {
    .log {
      --edge: 1.25rem;
      --end: 1.25rem;
    }
  }
  .inset {
    --edge: 0.25rem;
    --end: 0.5rem;
  }
  .log :global(td) {
    vertical-align: top;
  }
  .log :global(:is(td, th):first-child) {
    padding-inline-start: var(--edge);
  }
  .log :global(td:last-child) {
    padding-inline-end: var(--end);
  }
  .inset :global(thead) {
    background: transparent;
  }
  .inset :global(th) {
    font-size: 0.75rem;
    color: var(--muted-foreground);
  }
</style>
